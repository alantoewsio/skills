// Permission mode (Idea #100, ticket #104): how much a Build run's harness
// may do without asking the user. Each harness lists its choices; the
// project keeps one per harness; every Claude Build turn starts in it.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { when } from './harness.ts'
import type { Answer, Fake } from './harness.ts'
import { idea, read, result, runOf, server, settled, start } from './run-driver.ts'
import type { HarnessStatus, SkillRun, SkillRunSettings } from '../types.ts'

const PR_URL = 'https://github.com/acme/app/pull/90'
const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const IN_UAT = idea({ labels: [{ name: 'idea' }, { name: 'idea:uat' }] })
const COMMENTS = 'repos/acme/app/issues/90/comments'
const PLAN = ['## UAT plan', '', '### Offline', '', '- [ ] **1. Edit a note offline**', '  Expected: the edit is kept', '  Checks: #65 story 4', '  Result: the edit was lost', ''].join('\n')
const FAILING = JSON.stringify([{ name: 'test', bucket: 'fail', state: 'FAILURE', link: 'https://github.com/acme/app/actions/runs/test' }])

const argument = (argv: readonly string[], name: string) => (argv.includes(name) ? (argv[argv.indexOf(name) + 1] ?? '') : null)
const modeOf = (on: Fake, at = -1) => argument(on.programs.at(at)?.argv ?? [], '--permission-mode')

const settingsOf = async (on: Fake, slug = 'app') => (await (await on.get(`/_/api/projects/${slug}/settings`)).json()) as SkillRunSettings
const save = (on: Fake, body: unknown, slug = 'app') => on.post(`/_/api/projects/${slug}/settings`, body)

// A Build whose first turn has ended, with pull request #90 open.
const built = async (answers: Answer[] = []) => {
  const on = await server({
    answers: [
      ...answers,
      when(['gh', 'issue', 'view', '42'], IN_UAT),
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
      when(['gh', 'api', COMMENTS], JSON.stringify({ id: 777, html_url: `${PR_URL}#issuecomment-777`, body: PLAN })),
    ],
  })

  return on
}

const firstTurn = async (on: Fake): Promise<SkillRun> => {
  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(DONE))
  on.programs.at(-1)?.end()

  return settled(on)
}

test('each harness lists its Permission mode choices and its default', async () => {
  const on = await server()
  const all = (await (await on.get('/_/api/harnesses')).json()) as HarnessStatus[]
  const claude = all.find(one => one.id === 'claude')?.permissionModes
  const codex = all.find(one => one.id === 'codex')?.permissionModes

  assert.deepEqual(
    claude?.choices.map(({ id, label, isDangerous }) => ({ id, label, isDangerous })),
    [
      { id: 'default', label: 'Ask permissions', isDangerous: false },
      { id: 'acceptEdits', label: 'Accept edits', isDangerous: false },
      { id: 'auto', label: 'Auto', isDangerous: false },
      { id: 'bypassPermissions', label: 'Bypass permissions', isDangerous: true },
    ],
  )
  assert.equal(claude?.default, 'auto')
  assert.deepEqual(
    codex?.choices.map(({ label, isDangerous }) => ({ label, isDangerous })),
    [
      { label: 'Ask for approval', isDangerous: false },
      { label: 'Approve for me', isDangerous: false },
      { label: 'Full access', isDangerous: true },
    ],
  )
  assert.equal(codex?.choices.find(one => one.id === codex.default)?.label, 'Approve for me')
  assert.ok([...(claude?.choices ?? []), ...(codex?.choices ?? [])].every(one => one.description.length > 0))
})

test('a Build turn starts in Auto when nothing is saved', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  assert.equal(modeOf(on), 'auto')
  assert.equal(argument(on.programs.at(-1)?.argv ?? [], '--permission-prompt-tool'), 'stdio')
})

test('a Build turn starts in the mode saved for the project', async () => {
  const on = await server()

  assert.equal((await save(on, { scope: 'project', permissionModes: { claude: 'acceptEdits' } })).status, 200)
  await runOf(await start(on, { skill: 'build', idea: 42 }))
  assert.equal(modeOf(on), 'acceptEdits')
})

test('Send checks to Build starts in the mode saved when it starts', async () => {
  const on = await built([when(['gh', 'pr', 'checks', '90'], { code: 1, stdout: FAILING, stderr: '' })])
  const run = await firstTurn(on)

  assert.equal(modeOf(on), 'auto')
  await save(on, { scope: 'project', permissionModes: { claude: 'bypassPermissions' } })
  const count = on.programs.length

  assert.equal((await on.post('/_/api/projects/app/ideas/42/run/send-checks', { id: run.id, isBillingAccepted: false })).status, 200)
  assert.equal(on.programs.length, count + 1)
  assert.equal(modeOf(on), 'bypassPermissions')
})

test('the revise turn after UAT failures starts in the mode saved when it starts', async () => {
  const on = await built()
  const run = await firstTurn(on)

  await save(on, { scope: 'project', permissionModes: { claude: 'default' } })
  const count = on.programs.length

  assert.equal((await on.post('/_/api/projects/app/ideas/42/run/uat-failures', { id: run.id, round: run.turns.length })).status, 200)
  assert.equal(on.programs.length, count + 1)
  assert.equal(modeOf(on), 'default')
})

test('a read-only run still starts in dontAsk, whatever mode is saved', async () => {
  const on = await server()

  await save(on, { scope: 'project', permissionModes: { claude: 'bypassPermissions' } })
  await runOf(await start(on, { skill: 'check', idea: 42 }))
  const argv = on.programs.at(-1)?.argv ?? []

  assert.equal(modeOf(on), 'dontAsk')
  assert.equal(argv.filter(word => word === '--permission-mode').length, 1)
  assert.ok(!argv.includes('bypassPermissions'))
})

test('the settings keep a separate Permission mode per project and per harness, the default when none is saved', async () => {
  const on = await server({ files: { '/repo/notes/.keep': '' } })

  assert.deepEqual((await settingsOf(on)).effective.permissionModes, { claude: 'auto', codex: 'auto-review' })

  await save(on, { scope: 'project', permissionModes: { claude: 'acceptEdits' } })
  await save(on, { scope: 'project', permissionModes: { codex: 'full-access' } })
  const app = await settingsOf(on)

  assert.deepEqual(app.project.permissionModes, { claude: 'acceptEdits', codex: 'full-access' })
  assert.deepEqual(app.effective.permissionModes, { claude: 'acceptEdits', codex: 'full-access' })

  // Cleared, it is the harness's default again.
  const cleared = (await (await save(on, { scope: 'project', permissionModes: { claude: null } })).json()) as SkillRunSettings

  assert.deepEqual(cleared.effective.permissionModes, { claude: 'auto', codex: 'full-access' })
})

test('the settings refuse an unknown Permission mode, another harness\'s mode, and a machine-wide one', async () => {
  const on = await server()

  for (const body of [
    { scope: 'project', permissionModes: { claude: 'plan' } },
    { scope: 'project', permissionModes: { claude: 'full-access' } },
    { scope: 'project', permissionModes: { codex: 'auto' } },
    { scope: 'project', permissionModes: { gemini: 'auto' } },
    { scope: 'project', permissionModes: 'auto' },
    { scope: 'machine', permissionModes: { claude: 'auto' } },
  ]) {
    assert.equal((await save(on, body)).status, 400, JSON.stringify(body))
  }

  assert.deepEqual((await settingsOf(on)).project.permissionModes, { claude: null, codex: null })
})

// Ticket #106: a change made while a Build turn runs applies from its next
// tool call, by a control request on that turn's stdin.
const controlRequests = (on: Fake, at = -1) =>
  (on.programs.at(at)?.written ?? []).map(text => JSON.parse(text) as { type: string; request_id: string; request: { subtype: string; mode: string } }).filter(one => one.type === 'control_request')

test('saving the Permission mode during a Build turn tells that turn\'s Claude on stdin, and the next turn starts in it', async () => {
  const on = await built()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' })
  assert.equal((await save(on, { scope: 'project', permissionModes: { claude: 'acceptEdits' } })).status, 200)

  const [sent, ...more] = controlRequests(on)

  assert.deepEqual(sent?.request, { subtype: 'set_permission_mode', mode: 'acceptEdits' })
  assert.equal(typeof sent?.request_id, 'string')
  assert.ok((sent?.request_id ?? '').length > 0)
  assert.deepEqual(more, [])
  assert.equal((await settingsOf(on)).project.permissionModes.claude, 'acceptEdits')

  // The turn goes on and ends; the revise turn starts the way the user left it.
  on.programs.at(-1)?.print(result(DONE))
  on.programs.at(-1)?.end()
  const run = await settled(on)
  const count = on.programs.length

  assert.equal((await on.post('/_/api/projects/app/ideas/42/run/uat-failures', { id: run.id, round: run.turns.length })).status, 200)
  assert.equal(on.programs.length, count + 1)
  assert.equal(modeOf(on), 'acceptEdits')
})

test('saving the Permission mode with no Build turn running writes nothing to any harness', async () => {
  // A Build whose turn has ended.
  const ended = await built()

  await firstTurn(ended)
  assert.equal((await save(ended, { scope: 'project', permissionModes: { claude: 'bypassPermissions' } })).status, 200)
  assert.deepEqual(ended.programs.flatMap(one => one.written), [])

  // A read-only run at work.
  const reading = await server()

  await runOf(await start(reading, { skill: 'check', idea: 42 }))
  assert.equal((await save(reading, { scope: 'project', permissionModes: { claude: 'bypassPermissions' } })).status, 200)
  assert.deepEqual(reading.programs.flatMap(one => one.written), [])
})

test('saving only a model during a Build turn sends no Permission mode', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  assert.equal((await save(on, { scope: 'project', models: { claude: 'opus' } })).status, 200)
  assert.deepEqual(controlRequests(on), [])
})

test('a save that leaves the mode as it was sends the turn nothing', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'auto' })

  // Auto is the default: saving it, or clearing back to it, changes nothing.
  for (const body of [{ claude: 'auto' }, { claude: null }, { codex: 'full-access' }]) {
    assert.equal((await save(on, { scope: 'project', permissionModes: body })).status, 200)
  }

  assert.deepEqual(controlRequests(on), [])
})

test('a turn whose Auto start was refused is never sent Auto', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'default' })
  await save(on, { scope: 'project', permissionModes: { claude: 'acceptEdits' } })
  await save(on, { scope: 'project', permissionModes: { claude: 'auto' } })

  assert.deepEqual(
    controlRequests(on).map(one => one.request.mode),
    ['acceptEdits'],
  )
})

test('a mode change Claude refuses mid-turn puts a note on the turn, naming what it runs in', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'auto' })
  await save(on, { scope: 'project', permissionModes: { claude: 'bypassPermissions' } })
  const [sent] = controlRequests(on)

  on.programs.at(-1)?.print({ type: 'control_response', response: { subtype: 'error', request_id: sent?.request_id, error: 'Cannot set permission mode to bypassPermissions: this session was not launched with --allow-dangerously-skip-permissions' } })

  let run = await read(on)

  for (let tries = 0; tries < 200 && run?.turns.at(-1)?.fallback === undefined; tries += 1) {
    await new Promise(resolve => setTimeout(resolve, 10))
    run = await read(on)
  }

  assert.deepEqual(run?.turns.at(-1)?.fallback, {
    mode: 'bypassPermissions',
    used: 'auto',
    reason: 'Cannot set permission mode to bypassPermissions: this session was not launched with --allow-dangerously-skip-permissions.',
  })
  // Only a refused Auto greys Auto out.
  const all = (await (await on.get('/_/api/harnesses')).json()) as HarnessStatus[]

  assert.equal(all.find(one => one.id === 'claude')?.permissionModes.choices.find(one => one.id === 'auto')?.unavailable, undefined)
})
