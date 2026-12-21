import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fail, fake } from './harness.ts'
import type { Answer } from './harness.ts'
import { projectFiles, repo } from './fixture.ts'
import type { Waiting } from '../types.ts'

// Answers the sync-shipped script, however the server finds it.
const script =
  (output: ReturnType<Answer>): Answer =>
  argv =>
    argv.some(word => word.replaceAll('\\', '/').endsWith('sync-shipped/scripts/sync-shipped.mjs')) ? output : undefined

const waiting = async (output: ReturnType<Answer>) => {
  const server = await fake({ files: projectFiles(), answers: [script(output), ...repo()] })
  const answer = await server.get('/_/api/projects/app/waiting')

  assert.equal(answer.status, 200)

  return { server, body: (await answer.json()) as Waiting }
}

const report = (count: number) =>
  JSON.stringify({ preview: true, changes: Array.from({ length: count }, (_, index) => ({ number: index + 1 })), untraced: [{ number: 9 }], contradictions: [], failed: [] })

test('how many are waiting to be marked: the changes the sync script would make, read in preview from the project folder', async () => {
  const { server, body } = await waiting(report(3))

  assert.deepEqual(body, { count: 3, problem: null })
  assert.equal(server.ran.length, 1)
  assert.equal(server.ran[0]?.cwd, '/repo/app')
  assert.deepEqual(server.ran[0]?.argv.slice(2), ['--preview', '--json'])
})

test('nothing waiting is a count of zero', async () => {
  assert.deepEqual((await waiting(report(0))).body, { count: 0, problem: null })
})

test('a preview that fails gives no count, and says why; the project itself still loads without it', async () => {
  const { server, body } = await waiting(fail('sync-shipped: this clone is shallow, so nothing was judged\nmore'))

  assert.deepEqual(body, { count: null, problem: 'this clone is shallow, so nothing was judged' })
  assert.deepEqual((await waiting('not json')).body, { count: null, problem: "the check's answer couldn't be read" })

  server.ran.length = 0
  assert.equal((await server.get('/_/api/projects/app')).status, 200)
  assert.equal(server.ran.some(({ argv }) => argv.join(' ').includes('sync-shipped')), false)
})
