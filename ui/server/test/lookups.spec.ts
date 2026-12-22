// Lookups: the fact-finding branches of a groom run. On Claude each one is a
// turn of its own on a fork of the conversation, started once the Round has
// arrived; its reply adds, revises or withdraws questions of the open Round.
// Submit waits for them. On Codex they run in the foreground instead.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { fake, PLUGIN, when } from './harness.ts'
import type { Fake, Program } from './harness.ts'
import { answers, read, result, runOf, server, SETTINGS, settled, start, tell } from './run-driver.ts'
import type { SkillRun, StartProblem } from '../types.ts'

const ask = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  text: `**${title}?** See [the ADR](https://example.com/adr).`,
  recommended: 'Yes',
  choices: ['No', 'Later'],
  ...over,
})
const LOOKUPS = [
  { label: 'Read the ADRs', task: 'Read every ADR about storage and check Q1.' },
  { label: 'Search past Ideas', task: 'Look for an earlier Idea about offline mode.' },
]
const ROUND_1 = {
  info: 'Idea #42 **Offline mode**.',
  isFinished: false,
  questions: [ask('Q1', 'Offline first'), ask('Q2', 'Which store', { recommended: 'SQLite', choices: ['Files'] }), ask('Q3', 'Sync how')],
  lookups: LOOKUPS,
}
const YES = { kind: 'accepted' }
const typed = (text: string) => ({ kind: 'text', text })

const value = (argv: readonly string[], name: string) => argv[argv.indexOf(name) + 1] ?? ''

// Ends a turn's program with `reply`, as Claude would in session `session`.
const end = (program: Program | undefined, reply: unknown, session = 'talk-1') => {
  program?.print({ type: 'system', subtype: 'init', session_id: session }, result(reply))
  program?.end()
}

// Waits until the run's open Round has no Lookup running.
const looked = async (on: Fake): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const run = await read(on)

    if (run !== null && (run.turns.at(-1)?.lookups ?? []).every(one => one.endedAt !== null)) {
      return run
    }

    await wait(5)
  }

  throw new Error('the Lookups never ended')
}

const programsAtLeast = async (on: Fake, count: number) => {
  for (let tries = 0; tries < 200 && on.programs.length < count; tries += 1) {
    await wait(5)
  }

  assert.equal(on.programs.length, count)
}

const groomed = async (reply: unknown = ROUND_1) => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  end(on.programs[0], reply)
  const waiting = await settled(on)

  return { on, run, waiting }
}

test('on Claude, each Lookup the Round names is a turn of its own on a fork of the conversation', async () => {
  const { on, waiting } = await groomed()

  await programsAtLeast(on, 3)
  assert.equal(waiting.state, 'waiting')
  assert.deepEqual(
    waiting.turns[0]?.lookups?.map(({ label, endedAt }) => ({ label, endedAt })),
    LOOKUPS.map(({ label }) => ({ label, endedAt: null })),
  )

  const forks = on.programs.slice(1)

  forks.forEach((program, at) => {
    assert.equal(value(program.argv, '--resume'), 'talk-1')
    assert.ok(program.argv.includes('--fork-session'))
    assert.ok(program.input.includes(LOOKUPS[at]?.task ?? '?'))
    const schema = JSON.parse(value(program.argv, '--json-schema')) as { properties: Record<string, { items?: { properties: Record<string, unknown> } }> }

    assert.ok('withdrawn' in schema.properties)
    assert.ok('replaces' in (schema.properties.questions?.items?.properties ?? {}))
    // A Lookup starts no Lookups of its own.
    assert.ok(!('lookups' in schema.properties))
  })

  // The main turn was told it may name Lookups.
  const main = JSON.parse(value(on.programs[0]?.argv ?? [], '--json-schema')) as { properties: Record<string, unknown> }

  assert.ok('lookups' in main.properties)
})

test('a Lookup revises, adds and withdraws questions of the open Round, and keeps the typed answers', async () => {
  const { on, run } = await groomed()

  await programsAtLeast(on, 3)
  assert.equal((await tell(on, 'draft', { id: run.id, round: 1, answers: [{ kind: 'accepted', hidden: 'Maybe not.' }, typed('Files'), YES] })).status, 200)

  end(on.programs[1], { info: 'ADR 0003 says SQLite.', questions: [ask('Q1', 'Offline first, on every page', { replaces: 'Q1' }), ask('Q4', 'Migrate old data', { replaces: null })], withdrawn: ['Q3'] }, 'fork-1')
  end(on.programs[2], { info: '', questions: [], withdrawn: [] }, 'fork-2')
  const revised = await looked(on)
  const turn = revised.turns[0]
  const [q1, q2, q4] = turn?.reply?.questions ?? []

  assert.equal(revised.state, 'waiting')
  // The branches' conversations are not the run's.
  assert.equal(revised.conversation, 'talk-1')
  assert.deepEqual(turn?.reply?.questions.map(question => question.id), ['Q1', 'Q2', 'Q4'])
  assert.equal(q1?.title, 'Offline first, on every page')
  assert.equal(q1?.mark, 'updated')
  assert.deepEqual(q1?.earlier?.map(one => one.title), ['Offline first'])
  assert.equal(q2?.mark, undefined)
  assert.equal(q4?.mark, 'new')
  assert.deepEqual(turn?.withdrawn?.map(question => question.id), ['Q3'])
  // The accept tick is cleared and the text typed before it comes back; a
  // new question has no answer yet.
  assert.deepEqual(turn?.drafts, [typed('Maybe not.'), typed('Files'), null])
  assert.match(turn?.reply?.info ?? '', /ADR 0003 says SQLite\./)
  assert.ok(turn?.lookups?.every(one => one.endedAt !== null && one.error === null))
})

test('the server refuses Submit while a Lookup of the open Round runs', async () => {
  const { on, run } = await groomed()

  await programsAtLeast(on, 3)
  end(on.programs[1], { info: '', questions: [], withdrawn: [] }, 'fork-1')
  await wait(20)
  const refused = await tell(on, 'answer', { id: run.id, round: 1, answers: [YES, YES, YES] })
  const problem = (await refused.json()) as StartProblem

  assert.equal(refused.status, 409)
  assert.equal(problem.reason, 'lookups')
  assert.match(problem.error, /1 Lookup is still running/)
  assert.equal(on.programs.length, 3)

  end(on.programs[2], { info: '', questions: [ask('Q4', 'Migrate old data', { replaces: null })], withdrawn: ['Q3'] }, 'fork-2')
  await looked(on)
  // Answers go to the Round as it now is: the withdrawn question is never sent.
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [YES, typed('Files'), YES] }))
  const input = on.programs[3]?.input ?? ''

  assert.equal(value(on.programs[3]?.argv ?? [], '--resume'), 'talk-1')
  assert.ok(!on.programs[3]?.argv.includes('--fork-session'))
  const answered = input.slice(input.indexOf("The user's answers:"))

  assert.match(answered, /To Q2, in their own words/)
  assert.match(answered, /accept the rest/)
  assert.ok(!answered.includes('Q3'))
  // The main conversation is told what its Lookups changed, before the answers.
  assert.match(input, /Lookups changed the Round/)
  assert.match(input, /Migrate old data/)
  assert.match(input, /withdrew Q3/)
})

test('a Lookup whose reply is unusable changes nothing, and Submit goes on', async () => {
  const { on, run } = await groomed()

  await programsAtLeast(on, 3)
  end(on.programs[1], { info: '', questions: [{ id: 'Q9' }], withdrawn: [] }, 'fork-1')
  on.programs[2]?.end({ code: 1, stderr: 'Claude crashed.' })
  const after = await looked(on)

  assert.deepEqual(after.turns[0]?.reply?.questions.map(question => question.id), ['Q1', 'Q2', 'Q3'])
  assert.ok(after.turns[0]?.lookups?.every(one => one.error !== null))
  assert.equal((await tell(on, 'answer', { id: run.id, round: 1, answers: [YES, YES, YES] })).status, 200)
})

test('a restarted server runs again the Lookups the last one left running, and holds Submit until they end (story 9)', async () => {
  const { on, run } = await groomed()

  await programsAtLeast(on, 3)
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = await read(next)

  assert.ok(resumed?.turns[0]?.lookups?.every(one => one.endedAt === null))
  await programsAtLeast(next, 2)
  next.programs.forEach((program, at) => {
    assert.equal(value(program.argv, '--resume'), 'talk-1')
    assert.ok(program.argv.includes('--fork-session'))
    assert.ok(program.input.includes(LOOKUPS[at]?.task ?? '?'))
  })

  // Reading again starts no second copy.
  await read(next)
  assert.equal(next.programs.length, 2)

  const refused = await tell(next, 'answer', { id: run.id, round: 1, answers: [YES, YES, YES] })

  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as StartProblem).reason, 'lookups')

  end(next.programs[0], { info: '', questions: [ask('Q4', 'Migrate old data', { replaces: null })], withdrawn: [] }, 'fork-1')
  end(next.programs[1], { info: '', questions: [], withdrawn: [] }, 'fork-2')
  const after = await looked(next)

  assert.deepEqual(after.turns[0]?.reply?.questions.map(question => question.id), ['Q1', 'Q2', 'Q3', 'Q4'])
  assert.ok(after.turns[0]?.lookups?.every(one => one.error === null))
  assert.equal((await tell(next, 'answer', { id: run.id, round: 1, answers: [YES, YES, YES, YES] })).status, 200)

  await runOf(await tell(on, 'stop', { id: run.id }))
})

test('Stop ends the running Lookups, and a restarted server runs none of them again', async () => {
  const { on, run } = await groomed()

  await programsAtLeast(on, 3)
  await runOf(await tell(on, 'stop', { id: run.id }))
  assert.ok(on.programs.slice(1).every(program => program.isStopped))

  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = await read(next)

  assert.ok(resumed?.turns[0]?.lookups?.every(one => one.endedAt !== null && one.error !== null))
  await wait(20)
  assert.equal(next.programs.length, 0)
})

// ---------------------------------------------------------------- Codex

const CODEX_IN = when(['codex', 'login', 'status'], { code: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' })
const ON_CODEX = { [SETTINGS]: JSON.stringify({ machine: { enabled: true, harness: 'codex' } }), [`${PLUGIN}/skills/planning/groom-idea/SKILL.md`]: '# groom-idea' }

// Answers what the server asks Codex's app-server, and ends the turn with
// `reply`. Returns what each request was sent with, by its method.
const codexTurn = async (on: Fake, reply: unknown) => {
  const seen: Record<string, Record<string, unknown>> = {}

  for (let tries = 0; tries < 400 && seen['turn/start'] === undefined; tries += 1) {
    for (const program of on.programs) {
      for (const line of program.written.splice(0)) {
        const message = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> }

        if (message.id === undefined || message.method === undefined) {
          continue
        }

        seen[message.method] = message.params ?? {}
        const answer =
          message.method === 'config/read' ? { config: {} } : message.method === 'thread/start' ? { thread: { id: 'thread-1' } } : message.method === 'turn/start' ? { turn: { id: 'turn-1' } } : {}

        program.print({ id: message.id, result: answer })

        if (message.method === 'turn/start') {
          program.print(
            { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm1', text: JSON.stringify(reply), phase: 'final_answer' } } },
            { method: 'turn/completed', params: { turn: { id: 'turn-1', status: 'completed' } } },
          )
        }
      }
    }

    await wait(5)
  }

  return seen
}

test('on Codex, Lookups run in the foreground and the Round arrives complete', async () => {
  const on = await server({ answers: [CODEX_IN], files: ON_CODEX })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  assert.equal(run.harness, 'codex')
  const seen = await codexTurn(on, ROUND_1)
  const waiting = await settled(on)
  const schema = seen['turn/start']?.outputSchema as { properties: Record<string, unknown> }

  assert.ok(!('lookups' in schema.properties))
  assert.match(String(seen['thread/start']?.developerInstructions), /before you reply/)
  assert.equal(waiting.state, 'waiting')
  // Nothing is branched off, even when a reply names Lookups.
  await wait(30)
  assert.deepEqual(waiting.turns[0]?.lookups ?? [], [])
  assert.equal(on.programs.filter(program => program.argv.includes('app-server')).length, 2)
})

test('a Lookup’s tokens count with the Round’s turn', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const usage = (input: number, output: number) => ({ modelUsage: { 'claude-x': { inputTokens: input, outputTokens: output, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } })

  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(ROUND_1, usage(100, 10)))
  on.programs[0]?.end()
  await settled(on)
  await programsAtLeast(on, 3)
  on.programs[1]?.print({ type: 'system', subtype: 'init', session_id: 'fork-1' }, result({ info: '', questions: [], withdrawn: [] }, usage(50, 5)))
  on.programs[1]?.end()
  on.programs[2]?.print({ type: 'system', subtype: 'init', session_id: 'fork-2' }, result({ info: '', questions: [], withdrawn: [] }, usage(20, 2)))
  on.programs[2]?.end()

  assert.deepEqual((await looked(on)).turns[0]?.tokens, { input: 170, output: 17, cacheRead: 0 })
})
