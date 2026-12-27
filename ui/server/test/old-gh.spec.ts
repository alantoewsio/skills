// A gh from before `closingIssuesReferences` was a field of `gh pr list`
// (2.54 is one). It refuses the whole read, so the project never loaded and
// its page had no sections; GraphQL still knows what each PR closes.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake } from './harness.ts'
import type { Answer } from './harness.ts'
import { issue, pr, projectFiles, repo } from './fixture.ts'
import type { Project } from '../types.ts'

const FIELD = 'closingIssuesReferences'

const refuses: Answer = argv =>
  argv[1] === 'pr' && argv[2] === 'list' && argv.at(-1)?.includes(FIELD)
    ? { code: 1, stdout: '', stderr: `Unknown JSON field: "${FIELD}"\nAvailable fields:\n  additions\n` }
    : undefined

// GraphQL's pages, in order: which Issues each PR closes.
const closing = (...pages: Record<number, number[]>[]): Answer => argv => {
  if (argv[1] !== 'api' || argv[2] !== 'graphql') {
    return undefined
  }

  const at = Number(argv.find(arg => arg.startsWith('after='))?.slice('after='.length) ?? 0)
  const nodes = Object.entries(pages[at] ?? {}).map(([number, closes]) => ({ number: Number(number), [FIELD]: { nodes: closes.map(n => ({ number: n })) } }))

  return JSON.stringify({ data: { repository: { pullRequests: { nodes, pageInfo: { hasNextPage: true, endCursor: String(at + 1) } } } } })
}

const state = {
  issues: [issue({ number: 11 }), issue({ number: 12 }), issue({ number: 13 })],
  prs: [pr({ number: 1, [FIELD]: undefined }), pr({ number: 2, [FIELD]: undefined }), pr({ number: 3, [FIELD]: undefined, body: 'Fixes #13' })],
}

const load = async (...answers: Answer[]) => {
  const server = await fake({ files: projectFiles(), answers: [refuses, ...answers, ...repo(state)] })
  const response = await server.get('/_/api/projects/app')

  assert.equal(response.status, 200)

  return { server, project: (await response.json()) as Project }
}

const closes = (project: Project) => project.prs.map(one => one.closes)

test('a gh that lacks the field still loads the project, with what each PR closes from GraphQL', async () => {
  const { server, project } = await load(closing({ 1: [11] }, { 2: [12] }))

  assert.deepEqual(closes(project), [[11], [12], [13]])
  assert.equal(project.issues.find(one => one.number === 11)?.pr, 1)
  // The list holds 200 PRs, so two pages of 100 cover it, whatever is left.
  assert.equal(server.ran.filter(({ argv }) => argv[2] === 'graphql').length, 2)
})

test('and when GraphQL fails too, "Fixes #n" in the text still counts', async () => {
  const { project } = await load(argv => (argv[2] === 'graphql' ? { code: 1, stdout: '', stderr: 'HTTP 502' } : undefined))

  assert.deepEqual(closes(project), [[], [], [13]])
})

test('any other gh failure is still reported', async () => {
  const server = await fake({
    files: projectFiles(),
    answers: [argv => (argv[1] === 'pr' ? { code: 1, stdout: '', stderr: 'HTTP 401: Bad credentials' } : undefined), ...repo(state)],
  })
  const response = await server.get('/_/api/projects/app')

  assert.notEqual(response.status, 200)
  assert.match(await response.text(), /gh pr list: HTTP 401: Bad credentials/)
})
