// The Setup run (#96): the shipped /setup-dev-skills, run for the project
// from its Status page, Round by Round, on Claude or Codex. Until Approve its
// turns only read: findings come back as Side chat info and questions as
// Rounds. The draft and its writes are in setup-draft.spec.ts, the end of
// the run in setup-end.spec.ts.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { fake, PLUGIN, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, readable, result, runOf, SETTINGS, start } from './run-driver.ts'
import { projectFiles } from './fixture.ts'
import { isAllowed } from '../commands.ts'
import type { Command } from '../commands.ts'
import type { SkillRun, Tokens } from '../types.ts'

const SETUP_RUN = '/_/api/projects/app/project/setup/run'
const SKILL_FILE = `${PLUGIN}/skills/engineering/setup-dev-skills/SKILL.md`
type SetupRead = { run: SkillRun | null; problem: string | null; tokens?: Tokens }

const server = (files: Record<string, string> = {}, extra: Parameters<typeof answers>[0] = []) =>
  fake({ files: projectFiles({ ...ON, [SKILL_FILE]: '# setup-dev-skills', ...files }), answers: answers(extra) })
const restart = async (on: Fake) => {
  await on.close()

  return fake({ files: Object.fromEntries(on.files), answers: answers() })
}
const open = async (on: Fake) => (await (await on.get(SETUP_RUN)).json()) as SetupRead
const tellSetup = (on: Fake, verb: string, body: unknown) => on.post(`${SETUP_RUN}/${verb}`, body)
const begin = (on: Fake) => start(on, { skill: 'setup' })

const settledSetup = async (on: Fake): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const { run } = await open(on)

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settledSetup(on)
}

// The commands the turn's run tool was given.
const commandsOf = (argv: string[] = []): Command[] => JSON.parse(readable(argv).tool?.args[4] ?? '') as Command[]

// A setup reply with the skill's findings and its first section's question.
const FINDINGS = '- `origin` is github.com/acme/app\n- No `docs/agents/` yet'
const ROUND_1 = {
  info: FINDINGS,
  isFinished: false,
  questions: [
    { id: 'Q1', title: 'Issue tracker', text: 'Where are issues tracked?', recommended: 'GitHub (acme/app)', choices: ['GitLab', 'Local markdown', 'Other'], change: null },
    { id: 'Q2', title: 'Releases repo', text: 'Do releases go to another repo?', recommended: 'No, acme/app itself', choices: [], change: null },
  ],
}

test('Setup starts /setup-dev-skills on Claude, as the user’s own slash command, in the project’s own folder', async () => {
  const on = await server()
  const run = await runOf(await begin(on))

  assert.equal(run.skill, 'setup')
  assert.equal(run.idea, null)
  assert.equal(run.harness, 'claude')
  const program = on.programs[0]

  assert.equal(program?.cwd, '/repo/app')
  // A typed slash command: disable-model-invocation only keeps the model's
  // Skill tool from calling it.
  assert.equal(program?.input, '/dev-skills:setup-dev-skills')
  assert.equal((await open(on)).run?.id, run.id)
})

test('Setup starts on Codex too, which reads the skill’s SKILL.md', async () => {
  const codexIn = when(['codex', 'login', 'status'], { code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' })
  const on = await server({ [SETTINGS]: JSON.stringify({ machine: { enabled: true, harness: 'codex' } }) }, [codexIn])
  const run = await runOf(await begin(on))

  assert.equal(run.harness, 'codex')
  const seen: Record<string, Record<string, unknown>> = {}

  for (let tries = 0; tries < 400 && seen['turn/start'] === undefined; tries += 1) {
    for (const program of on.programs) {
      for (const line of program.written.splice(0)) {
        const message = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> }

        if (message.id === undefined || message.method === undefined) {
          continue
        }

        seen[message.method] = message.params ?? {}
        program.print({ id: message.id, result: message.method === 'config/read' ? { config: {} } : message.method === 'thread/start' ? { thread: { id: 'thread-1' } } : message.method === 'turn/start' ? { turn: { id: 'turn-1' } } : {} })

        if (message.method === 'turn/start') {
          program.print(
            { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm1', text: JSON.stringify(ROUND_1), phase: 'final_answer' } } },
            { method: 'turn/completed', params: { turn: { id: 'turn-1', status: 'completed' } } },
          )
        }
      }
    }

    await wait(5)
  }

  const said = JSON.stringify(seen['turn/start']?.input)

  assert.match(said, /Run the dev-skills skill setup-dev-skills with no arguments/)
  assert.match(said, /engineering[\\/]+setup-dev-skills[\\/]+SKILL\.md/)
  const waiting = await settledSetup(on)

  assert.equal(waiting.state, 'waiting')
  assert.deepEqual(waiting.turns[0]?.reply?.questions.map(one => one.id), ['Q1', 'Q2'])
})

test('a Setup turn may run the skill’s exploration commands, and none that write', async () => {
  const on = await server()

  await runOf(await begin(on))
  const commands = commandsOf(on.programs[0]?.argv)
  const may = (...argv: string[]) => isAllowed(commands, argv)

  for (const argv of [
    ['git', 'remote', '-v'],
    ['git', 'remote', 'get-url', 'origin'],
    ['gh', 'repo', 'view'],
    ['gh', 'repo', 'view', '--json', 'nameWithOwner,url'],
    ['gh', 'label', 'list', '--limit', '200', '--json', 'name'],
    ['glab', 'repo', 'view'],
    ['glab', 'label', 'list'],
    ['git', 'status', '--porcelain'],
  ]) {
    assert.ok(may(...argv), argv.join(' '))
  }

  for (const argv of [
    ['gh', 'label', 'create', 'needs-triage'],
    ['glab', 'label', 'create', 'needs-triage'],
    ['git', 'init'],
    ['git', 'remote', 'add', 'origin', 'https://github.com/acme/app'],
    ['git', 'mv', 'CONTEXT.md', 'GLOSSARY.md'],
    ['gh', 'api', 'repos/acme/app/labels', '-f', 'name=x'],
    ['git', 'commit', '-m', 'setup'],
  ]) {
    assert.ok(!may(...argv), argv.join(' '))
  }

  // Files are read with the harness's own read tools, and nothing writes them.
  const argv = on.programs[0]?.argv ?? []

  assert.equal(argv[argv.indexOf('--tools') + 1], 'Read,Glob,Grep')
})

test('the skill’s findings come back as Side chat info and its questions as a Round, with recommended answers', async () => {
  const on = await server()

  await runOf(await begin(on))
  const waiting = await endTurn(on, ROUND_1)

  assert.equal(waiting.state, 'waiting')
  assert.equal(waiting.turns[0]?.reply?.info, FINDINGS)
  assert.deepEqual(
    waiting.turns[0]?.reply?.questions.map(({ id, title, recommended }) => ({ id, title, recommended })),
    [
      { id: 'Q1', title: 'Issue tracker', recommended: 'GitHub (acme/app)' },
      { id: 'Q2', title: 'Releases repo', recommended: 'No, acme/app itself' },
    ],
  )
  const argv = on.programs[0]?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '') as { required: string[] }

  assert.deepEqual(schema.required, ['info', 'isFinished', 'questions', 'tracker', 'draft'])
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /Write nothing/)
})

test('a Setup reply that proposes a change, or neither asks nor finishes, can’t be used', async () => {
  const on = await server()

  await runOf(await begin(on))
  const changing = await endTurn(on, { ...ROUND_1, questions: [{ ...ROUND_1.questions[0], change: { kind: 'idea-status', idea: 42, from: 'new', to: 'grooming' } }] })

  assert.equal(changing.state, 'failed')
  assert.match(changing.turns[0]?.error?.message ?? '', /may not make/)

  const again = await server()

  await runOf(await begin(again))
  const idle = await endTurn(again, { info: '', isFinished: false, questions: [] })

  assert.equal(idle.state, 'failed')
  assert.match(idle.turns[0]?.error?.message ?? '', /neither finished nor asking/)
})

test('answers go back by recommendation or in the user’s own words, and the next turn still only reads', async () => {
  const on = await server()
  const run = await runOf(await begin(on))

  await endTurn(on, ROUND_1)
  const answered = await runOf(await tellSetup(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'accepted' }, { kind: 'text', text: 'Releases go to acme/releases.' }] }))

  assert.equal(answered.state, 'working')
  const said = on.programs[1]?.input ?? ''

  // Q1 is accepted as recommended, Q2 is in the user's own words.
  assert.match(said, /To Q2, in their own words:\s+Releases go to acme\/releases\./)
  assert.match(said, /accept the rest: the answer you recommended/)
  assert.deepEqual(commandsOf(on.programs[1]?.argv), commandsOf(on.programs[0]?.argv))
  assert.equal((await endTurn(on, { info: 'All set.', isFinished: true, questions: [] })).state, 'finished')
})

test('a second Setup start while one is unfinished is refused', async () => {
  const on = await server()

  await runOf(await begin(on))
  const again = await begin(on)

  assert.equal(again.status, 409)
  assert.equal(((await again.json()) as { reason: string }).reason, 'unfinished')
  assert.equal(on.programs.length, 1)
})

test('a waiting Setup run comes back after a server restart, at the same Round', async () => {
  const on = await server()

  await runOf(await begin(on))
  const waiting = await endTurn(on, ROUND_1)
  const next = await restart(on)

  assert.deepEqual((await open(next)).run, waiting)
})

test('Stop ends the Setup run, and a new one may start', async () => {
  const on = await server()
  const run = await runOf(await begin(on))
  const stopped = await runOf(await tellSetup(on, 'stop', { id: run.id }))

  assert.equal(stopped.state, 'stopped')
  assert.equal(on.programs[0]?.isStopped, true)
  assert.equal((await open(on)).run?.state, 'stopped')
  assert.equal((await begin(on)).status, 200)
})
