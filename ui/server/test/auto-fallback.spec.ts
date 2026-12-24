// Auto unavailable (Idea #100, ticket #107): when Claude can't use Auto (an
// older `claude`, or a plan, model or setup without it), a Build turn still
// runs, in `default`, carries a note saying why, and the harness's status
// greys Auto out with the reason. The saved choice stays Auto.

import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { realStreamer } from '../stream-program.ts'
import { projectFiles } from './fixture.ts'
import { fake, registryWith, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { install } from './real-programs.ts'
import { answers, idea, read, result, runOf, server, settled, start } from './run-driver.ts'
import type { HarnessStatus, SkillRun, SkillRunSettings } from '../types.ts'

const DONE = { message: 'Built.', evidence: [], isFinished: true, questions: [] }

const argument = (argv: readonly string[], name: string) => (argv.includes(name) ? (argv[argv.indexOf(name) + 1] ?? '') : null)
const auto = async (on: Fake) =>
  ((await (await on.get('/_/api/harnesses')).json()) as HarnessStatus[]).find(one => one.id === 'claude')?.permissionModes.choices.find(one => one.id === 'auto')
const saved = async (on: Fake) => ((await (await on.get('/_/api/projects/app/settings')).json()) as SkillRunSettings).effective.permissionModes.claude

const until = async (on: Fake, isDone: (run: SkillRun) => boolean): Promise<SkillRun> => {
  for (let tries = 0; tries < 400; tries += 1) {
    const run = await read(on)

    if (run !== null && isDone(run)) {
      return run
    }

    await new Promise(resolve => setTimeout(resolve, 25))
  }

  throw new Error('it never got there')
}

test('with the stand-in, an older claude that refuses Auto runs the turn in default, with the note, the reason in the status, and Auto still saved', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dev-skills-ui-auto-')))
  const bin = join(root, 'bin')
  const planFile = join(root, 'plan.json')
  const data = join(root, 'data').replaceAll('\\', '/')

  after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await mkdir(bin)
  await copyFile(fileURLToPath(new URL('./stand-in-claude.cjs', import.meta.url)), join(bin, 'stand-in-claude.cjs'))
  await install(bin, 'claude', join(bin, 'stand-in-claude.cjs'))
  await writeFile(planFile, JSON.stringify({ autoUnavailable: 'version', reply: DONE }))
  const on = await fake({
    stream: realStreamer,
    dataDir: data,
    env: { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot ?? '', STAND_IN: planFile },
    files: { ...projectFiles({ [`${data}/skill-run-settings.json`]: JSON.stringify({ machine: { enabled: true, harness: 'claude' } }) }), [`${data}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }) },
    answers: answers([
      when(['git', 'worktree', 'add'], argv => {
        mkdirSync(argv.find(word => word.includes('worktrees')) ?? '', { recursive: true })

        return ''
      }),
    ]),
  })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  const done = await until(on, one => one.state !== 'working')
  const seen = JSON.parse(await readFile(`${planFile}.seen`, 'utf8')) as { args: string[] }

  assert.equal(done.state, 'finished', JSON.stringify(done.turns[0]?.error))
  assert.equal(argument(seen.args, '--permission-mode'), 'default')
  assert.equal(done.turns[0]?.fallback?.mode, 'auto')
  assert.equal(done.turns[0]?.fallback?.used, 'default')
  assert.match(done.turns[0]?.fallback?.reason ?? '', /update/i)
  assert.match((await auto(on))?.unavailable ?? '', /update/i)
  assert.equal(await saved(on), 'auto')
})

test('a Claude whose plan has no Auto starts in default: the turn goes on in it, with the note, and Auto shows unavailable', async () => {
  const on = await server()

  assert.equal((await auto(on))?.unavailable, undefined)
  await runOf(await start(on, { skill: 'build', idea: 42 }))
  assert.equal(argument(on.programs[0]?.argv ?? [], '--permission-mode'), 'auto')
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'default' })
  const noted = await until(on, one => one.turns[0]?.fallback !== undefined)

  assert.equal(noted.state, 'working')
  assert.deepEqual({ mode: noted.turns[0]?.fallback?.mode, used: noted.turns[0]?.fallback?.used }, { mode: 'auto', used: 'default' })
  assert.ok((await auto(on))?.unavailable)

  on.programs[0]?.print(result(DONE))
  on.programs[0]?.end({ stderr: 'Auto mode is not available on your current plan.' })
  const done = await settled(on)

  // One program: it already ran in default.
  assert.equal(on.programs.length, 1)
  assert.equal(done.state, 'finished')
  assert.match(done.turns[0]?.fallback?.reason ?? '', /plan/)
  assert.match((await auto(on))?.unavailable ?? '', /plan/)
  assert.equal(await saved(on), 'auto')
})

test('an error naming Auto starts the turn again in default, giving the reason it names', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.end({ code: 1, stderr: 'Auto mode is not available for the model claude-haiku-5-5.' })
  await until(on, () => on.programs.length === 2)

  assert.equal(argument(on.programs[1]?.argv ?? [], '--permission-mode'), 'default')
  on.programs[1]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'default' }, result(DONE))
  on.programs[1]?.end()
  const done = await settled(on)

  assert.equal(done.state, 'finished')
  assert.match(done.turns[0]?.fallback?.reason ?? '', /model/)
  assert.match((await auto(on))?.unavailable ?? '', /model/)
})

test('an error that does not name Auto is the turn\'s error, with no fallback', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.end({ code: 1, stderr: 'Something else broke.' })
  const done = await settled(on)

  assert.equal(on.programs.length, 1)
  assert.equal(done.state, 'failed')
  assert.equal(done.turns[0]?.fallback, undefined)
})

const PR_URL = 'https://github.com/acme/app/pull/90'
const PLAN = ['## UAT plan', '', '### Offline', '', '- [ ] **1. Edit a note offline**', '  Expected: the edit is kept', '  Checks: #65 story 4', '  Result: the edit was lost', ''].join('\n')

test('once a turn starts in Auto again, Auto is available again', async () => {
  // A Build with pull request #90 open, so its UAT failures go back to it.
  const on = await server({
    answers: [
      when(['gh', 'issue', 'view', '42'], idea({ labels: [{ name: 'idea' }, { name: 'idea:uat' }] })),
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
      when(['gh', 'api', 'repos/acme/app/issues/90/comments'], JSON.stringify({ id: 777, html_url: `${PR_URL}#issuecomment-777`, body: PLAN })),
    ],
  })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'default' }, result(DONE))
  on.programs[0]?.end()
  const run = await settled(on)

  assert.ok((await auto(on))?.unavailable)
  assert.equal((await on.post('/_/api/projects/app/ideas/42/run/uat-failures', { id: run.id, round: run.turns.length })).status, 200)
  await until(on, () => on.programs.length === 2)
  assert.equal(argument(on.programs[1]?.argv ?? [], '--permission-mode'), 'auto')
  on.programs[1]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'auto' }, result(DONE))
  on.programs[1]?.end()
  const done = await settled(on)

  assert.equal(done.turns.at(-1)?.fallback, undefined)
  assert.equal((await auto(on))?.unavailable, undefined)
})

test('Auto stays greyed out while claude is the same version, and can be picked again once claude is updated, with no restart', async () => {
  const on = await server({ answers: [when(['claude', '--version'], '2.1.300 (Claude Code)\n')] })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'default' }, result(DONE))
  on.programs[0]?.end()
  await settled(on)
  assert.ok((await auto(on))?.unavailable)

  // The user moves off Auto, so no turn starts in it to clear the mark.
  assert.equal((await on.post('/_/api/projects/app/settings', { scope: 'project', permissionModes: { claude: 'default' } })).status, 200)
  assert.ok((await auto(on))?.unavailable)

  on.answers.unshift(when(['claude', '--version'], '2.1.400 (Claude Code)\n'))
  assert.equal((await auto(on))?.unavailable, undefined)
})

test('an error that mentions auto but not the Permission mode is the turn\'s error, with no fallback', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.end({ code: 1, stderr: 'Failed to auto-update claude: the network is down.' })
  const done = await settled(on)

  assert.equal(on.programs.length, 1)
  assert.equal(done.state, 'failed')
  assert.equal(done.turns[0]?.fallback, undefined)
  assert.equal((await auto(on))?.unavailable, undefined)
})

test('a switch to Auto mid-turn that Claude refuses puts the note on the turn, and what Claude says as it ends does not overwrite its reason', async () => {
  const on = await server()
  const save = (mode: string) => on.post('/_/api/projects/app/settings', { scope: 'project', permissionModes: { claude: mode } })

  await save('acceptEdits')
  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1', permissionMode: 'acceptEdits' })
  await save('auto')
  const [request] = (on.programs[0]?.written ?? []).map(text => JSON.parse(text) as { request_id: string; request: { mode: string } })

  assert.equal(request?.request.mode, 'auto')
  on.programs[0]?.print({ type: 'control_response', response: { subtype: 'error', request_id: request?.request_id, error: 'Auto mode has to be turned on first: opt in with /config.' } })
  const noted = await until(on, one => one.turns[0]?.fallback !== undefined)

  assert.deepEqual({ mode: noted.turns[0]?.fallback?.mode, used: noted.turns[0]?.fallback?.used }, { mode: 'auto', used: 'acceptEdits' })
  assert.match(noted.turns[0]?.fallback?.reason ?? '', /turned on/)
  assert.ok((await auto(on))?.unavailable)

  on.programs[0]?.print(result(DONE))
  on.programs[0]?.end({ stderr: 'Auto mode is not available on your current plan.' })
  const done = await settled(on)

  assert.match(done.turns[0]?.fallback?.reason ?? '', /turned on/)
  assert.equal(await saved(on), 'auto')
})
