import assert from 'node:assert/strict'
import { test } from 'node:test'

import { notFound, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { read, result, runOf, server, settled, SETTINGS, start, tell, WRONG } from './run-driver.ts'
import type { HarnessStatus, SkillRunSettings, StartProblem } from '../types.ts'

// Which harness a run uses: the one the settings name, or the only one
// installed, and the same one for the rest of the run.

const CODEX_IN = when(['codex', 'login', 'status'], { code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' })
const CLAUDE_OUT = when(['claude'], notFound)

const settings = (machine: Record<string, unknown>, project?: Record<string, unknown>) => ({
  [SETTINGS]: JSON.stringify({ machine: { enabled: true, ...machine }, projects: project === undefined ? [] : [{ path: '/repo/app', ...project }] }),
})

const started = (on: Fake) => on.programs.map(program => program.argv[0])

test('with only Claude installed, a run uses Claude without asking', async () => {
  const on = await server()
  const run = await runOf(await start(on))

  assert.equal(run.harness, 'claude')
  assert.deepEqual(started(on), ['claude'])
})

test('with only Codex installed, a run uses Codex without asking', async () => {
  const on = await server({ answers: [CLAUDE_OUT, CODEX_IN] })
  const run = await runOf(await start(on))

  assert.equal(run.harness, 'codex')
  assert.deepEqual(started(on), ['codex'])
  // Its first process only reads Codex's settings, by its JSON lines.
  assert.deepEqual(on.programs[0]?.argv.slice(1, 2), ['app-server'])
})

test('with both installed, the user picks one in Settings first', async () => {
  const on = await server({ answers: [CODEX_IN] })
  const answer = await start(on)
  const problem = (await answer.json()) as StartProblem

  assert.equal(answer.status, 409)
  assert.equal(problem.reason, 'not-ready')
  assert.match(problem.error, /Claude and Codex are both installed/)
  assert.equal(on.programs.length, 0)

  const picked = await server({ answers: [CODEX_IN], files: settings({ harness: 'codex' }) })

  assert.equal((await runOf(await start(picked))).harness, 'codex')
})

test('with neither installed, nothing starts', async () => {
  const on = await server({ answers: [CLAUDE_OUT] })
  const answer = await start(on)

  assert.equal(answer.status, 409)
  assert.match(((await answer.json()) as StartProblem).error, /Neither Claude nor Codex/)
  assert.equal(on.programs.length, 0)
})

test('a project can name another harness than the machine', async () => {
  const on = await server({ answers: [CODEX_IN], files: settings({ harness: 'claude' }, { harness: 'codex' }) })

  assert.equal((await runOf(await start(on))).harness, 'codex')
})

test('a run stays on the harness it started with, even if the setting changes', async () => {
  const on = await server({ answers: [CODEX_IN], files: settings({ harness: 'claude' }) })
  const run = await runOf(await start(on))

  on.programs[0]?.print(result(WRONG))
  on.programs[0]?.end()
  await settled(on)
  assert.equal((await on.post('/_/api/projects/app/settings', { scope: 'machine', harness: 'codex' })).status, 200)
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'text', text: 'Not yet.' }] }))

  assert.deepEqual(started(on), ['claude', 'claude'])
  assert.equal((await read(on))?.harness, 'claude')
})

test('the harness is a setting of the machine and of a project, and a project can go back to the machine', async () => {
  const on = await server({ answers: [CODEX_IN] })
  const save = async (body: unknown) => {
    const answer = await on.post('/_/api/projects/app/settings', body)

    assert.equal(answer.status, 200)

    return (await answer.json()) as SkillRunSettings
  }

  assert.equal((await save({ scope: 'machine', harness: 'claude' })).effective.harness, 'claude')
  assert.equal((await save({ scope: 'project', harness: 'codex' })).effective.harness, 'codex')
  assert.equal((await save({ scope: 'project', harness: null })).effective.harness, 'claude')
  assert.equal((await save({ scope: 'machine', harness: null })).effective.harness, null)

  for (const harness of ['gpt', 7, '']) {
    assert.equal((await on.post('/_/api/projects/app/settings', { scope: 'machine', harness })).status, 400)
  }
})

// ---------------------------------------------------------------- Codex's status

const codexStatus = async (answer: Parameters<typeof when>[1]) => {
  const on = await server({ answers: [when(['codex', 'login', 'status'], answer)] })
  const all = (await (await on.get('/_/api/harnesses')).json()) as HarnessStatus[]

  // Without its Permission modes, which permission-mode.spec.ts reads.
  const { permissionModes: _, ...status } = all.find(one => one.id === 'codex') ?? {}

  return { status, ran: on.ran.filter(({ argv }) => argv[0] === 'codex') }
}

const CODEX = {
  id: 'codex',
  name: 'Codex',
  loginCommand: 'codex login',
  planName: 'ChatGPT plan',
  apiKeyHelp: 'Codex was signed in with one: run codex logout, then codex login, to use your ChatGPT plan.',
}

test('Codex signed in with ChatGPT is billed to the subscription, as its own status command says', async () => {
  const { status, ran } = await codexStatus({ code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' })

  assert.deepEqual(status, { ...CODEX, state: 'signed-in', billing: 'subscription' })
  assert.deepEqual(ran.map(({ argv }) => argv), [['codex', 'login', 'status']])
})

test('Codex with an API key, signed out, missing, or saying something else', async () => {
  // The key's visible part never goes further.
  const key = await codexStatus({ code: 0, stdout: '', stderr: 'Logged in using an API key - sk-proj-***ABCD\n' })

  assert.deepEqual(key.status, { ...CODEX, state: 'signed-in', billing: 'api-key' })
  assert.deepEqual((await codexStatus({ code: 1, stdout: '', stderr: 'Not logged in\n' })).status, { ...CODEX, state: 'signed-out', billing: null })
  assert.deepEqual((await codexStatus(notFound)).status, { ...CODEX, state: 'not-installed', billing: null })
  assert.deepEqual((await codexStatus({ code: 0, stdout: '', stderr: 'Logged in using an access token\n' })).status, { ...CODEX, state: 'signed-in', billing: 'other' })
  assert.deepEqual((await codexStatus({ code: 2, stdout: '', stderr: 'error: unrecognized subcommand' })).status, { ...CODEX, state: 'unknown', billing: null })
})

test("Codex's status and runs leave out the session's variables and any API key in the environment", async () => {
  const on = await server({
    answers: [CODEX_IN],
    env: { PATH: '/bin', CODEX_HOME: '/home/someone/.codex', CLAUDECODE: '1', OPENAI_API_KEY: 'k', CODEX_API_KEY: 'k' },
  })

  await on.get('/_/api/harnesses')

  assert.deepEqual(on.ran.find(({ argv }) => argv[0] === 'codex')?.env, { PATH: '/bin', CODEX_HOME: '/home/someone/.codex' })
})
