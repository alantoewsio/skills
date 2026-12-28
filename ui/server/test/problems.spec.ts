// A project that can't be read answers with what went wrong and what to do.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake, fail, notFound, when } from './harness.ts'
import type { Answer } from './harness.ts'
import { projectFiles, repo } from './fixture.ts'
import type { Problem } from '../types.ts'

const open = async (failing: Answer, options: { isOutdated?: boolean } = {}) => {
  const server = await fake({ files: projectFiles(), answers: [failing, ...repo()], ...options })
  const answer = await server.get('/_/api/projects/app')

  return { status: answer.status, ...((await answer.json()) as { error: string; problem: Problem }) }
}

const BRANCHES = ['git', 'for-each-ref']
const PRS = ['gh', 'pr', 'list']

// What git and gh print, and the command that fixes it.
const CASES: [string, string[], string, RegExp, string | null][] = [
  ['a repo with no commits', BRANCHES, "fatal: ambiguous argument 'HEAD': unknown revision or path not in the working tree.", /no commits yet/, 'git commit --allow-empty -m "First commit"'],
  ['a folder that is no repo', BRANCHES, 'fatal: not a git repository (or any of the parent directories): .git', /isn't a git repository/, 'git init'],
  ['a folder owned by someone else', BRANCHES, "fatal: detected dubious ownership in repository at '/repo/app'", /doesn't trust/, 'git config --global --add safe.directory "/repo/app"'],
  ['gh signed out', PRS, 'To get started with GitHub CLI, please run:  gh auth login', /isn't signed in/, 'gh auth login'],
  ['no remote', PRS, 'no git remotes found', /isn't connected/, 'gh repo create --source=. --private --remote=origin'],
  ['a repo that is gone', PRS, "GraphQL: Could not resolve to a Repository with the name 'acme/app'. (repository)", /can't find/, 'gh auth status'],
  ['Issues turned off', ['gh', 'issue', 'list'], "the 'acme/app' repository has disabled issues", /Issues are turned off/, 'gh repo edit --enable-issues'],
  ['the rate limit', PRS, 'GraphQL: API rate limit exceeded for user ID 1.', /rate limit/, 'gh api rate_limit'],
  ['no network', PRS, 'error connecting to api.github.com\ncheck your internet connection', /can't be reached/, null],
]

for (const [name, command, stderr, title, fix] of CASES) {
  test(`${name}: the answer says so, with the fix, and offers no restart`, async () => {
    const { status, error, problem } = await open(when(command, fail(stderr)))

    assert.equal(status, 500)
    assert.match(problem.title, title)
    assert.equal(problem.detail, error)
    assert.equal(problem.folder, '/repo/app')
    assert.ok(fix === null || problem.steps.some(step => step.command === fix), JSON.stringify(problem.steps))
    assert.equal(problem.restart, null)
  })
}

test('a missing program takes a server from a new session, so the page offers Stop and says how to start again', async () => {
  const { problem } = await open(when(PRS, notFound))

  assert.match(problem.title, /can't find the gh program/)
  assert.equal(problem.restart, 'stop')
  assert.equal(problem.steps.at(-1)?.command, '/dev-skills-ui')
})

test('an error it does not know keeps the raw words, offers a restart and names the command to run', async () => {
  const { problem } = await open(when(BRANCHES, fail('fatal: something new')))

  assert.match(problem.detail ?? '', /something new/)
  assert.equal(problem.restart, 'button')
  assert.match(problem.steps.at(-1)?.command ?? '', /^git for-each-ref refs\/heads/)
})

test('a server older than its files offers a restart first, whatever the error', async () => {
  const { problem } = await open(when(PRS, fail('no git remotes found')), { isOutdated: true })

  assert.match(problem.steps[0]?.text ?? '', /updated after its server started/)
  assert.equal(problem.restart, 'button')
})

test('a project it does not know, and a browser not signed in, are told what to run', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })
  const unknown = (await (await server.get('/_/api/projects/nope')).json()) as { problem: Problem }
  const stranger = (await (await fetch(`${server.url}/_/api/projects`)).json()) as { problem: Problem }

  for (const { problem } of [unknown, stranger]) {
    assert.equal(problem.steps[0]?.command, '/dev-skills-ui')
    assert.equal(problem.restart, null)
  }
})

test('restart asks the server to restart, and says why when it cannot', async () => {
  const server = await fake()

  assert.deepEqual(await (await server.post('/_/api/restart', {})).json(), { restarting: true })
  assert.equal(server.restarts(), 1)

  const stuck = await fake({ restartProblem: "The new server can't start." })
  const refused = await stuck.post('/_/api/restart', {})

  assert.equal(refused.status, 409)
  assert.deepEqual(await refused.json(), { error: "The new server can't start." })
})
