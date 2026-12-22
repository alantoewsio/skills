// The groom run: /groom-idea through the UI, its Rounds in the structured
// reply (stable ids, a title, Markdown `info` for the Side chat, a list of
// choices), answered question by question, with drafts that survive a restart.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, read, readable, result, runOf, server, settled, start, tell } from './run-driver.ts'
import type { RunsOverview, SkillRun } from '../types.ts'

const ask = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  text: `**${title}?** See [the ADR](https://example.com/adr).`,
  recommended: 'Yes',
  choices: ['No', 'Later'],
  ...over,
})
const ROUND_1 = {
  info: 'Idea #42 **Offline mode**: let the app work without a network.',
  isFinished: false,
  questions: [ask('Q1', 'Offline first'), ask('Q2', 'Which store', { recommended: 'SQLite', choices: ['Files'] }), ask('Q3', 'Sync how')],
}
const ROUND_2 = { info: 'Settled: SQLite.', isFinished: false, questions: [ask('Q4', 'Ship when'), ask('Q5', 'Who tests')] }

const YES = { kind: 'accepted' }
const typed = (text: string) => ({ kind: 'text', text })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const groomed = async (reply: unknown = ROUND_1) => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  return { on, run, waiting: await endTurn(on, reply) }
}

const send = (on: Fake, run: SkillRun, verb: 'answer' | 'draft', body: Record<string, unknown>) => tell(on, verb, { id: run.id, round: run.turns.length, ...body })
const overview = async (on: Fake) => (await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview

test('Groom runs /groom-idea with grilling and domain-modeling, and on an Idea past new it writes no status', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const { argv = [], input = '' } = on.programs[0] ?? {}
  const value = (name: string) => argv[argv.indexOf(name) + 1] ?? ''
  const schema = JSON.parse(value('--json-schema')) as { properties: Record<string, { items?: { required: string[] } }> }

  assert.equal(run.skill, 'groom')
  assert.equal(input, '/dev-skills:groom-idea 42')
  assert.deepEqual(schema.properties.questions?.items?.required, ['id', 'title', 'text', 'recommended', 'choices', 'change'])
  assert.ok('info' in schema.properties)
  assert.match(value('--append-system-prompt'), /info/)
  assert.equal(value('--tools'), 'Read,Glob,Grep,Skill')
  assert.equal(value('--allowedTools'), 'mcp__dev-skills__run,Skill(dev-skills:grilling),Skill(dev-skills:domain-modeling)')
  // Every command it is given reads.
  const commands = JSON.parse(readable(argv).tool?.args[4] ?? '') as string[][]

  assert.ok(commands.every(command => !command.includes('edit') && !command.includes('create') && !command.includes('close')))
})

test('a Round arrives with its ids, titles, Markdown info and choices', async () => {
  const { waiting } = await groomed()
  const reply = waiting.turns[0]?.reply

  assert.equal(waiting.state, 'waiting')
  assert.equal(reply?.info, ROUND_1.info)
  assert.deepEqual(
    reply?.questions.map(({ id, title, recommended, choices }) => ({ id, title, recommended, choices })),
    [
      { id: 'Q1', title: 'Offline first', recommended: 'Yes', choices: ['No', 'Later'] },
      { id: 'Q2', title: 'Which store', recommended: 'SQLite', choices: ['Files'] },
      { id: 'Q3', title: 'Sync how', recommended: 'Yes', choices: ['No', 'Later'] },
    ],
  )
  assert.deepEqual(waiting.turns[0]?.drafts, [null, null, null])
})

test('a groom reply without ids, with an id twice, or in Check’s format fails', async () => {
  const replies = [
    { ...ROUND_1, questions: [{ ...ask('Q1', 'A'), id: undefined }] },
    { ...ROUND_1, questions: [ask('Q1', 'A'), ask('Q1', 'B')] },
    { ...ROUND_1, questions: [ask('Q1', '')] },
    { message: 'Hi', evidence: [], isFinished: false, questions: [{ text: 'A?', recommended: 'Yes', choices: [], change: null }] },
  ]

  for (const reply of replies) {
    const { waiting } = await groomed(reply)

    assert.equal(waiting.state, 'failed', JSON.stringify(reply))
    assert.equal(waiting.turns[0]?.error?.source, 'reply')
  }
})

test('Submit sends the own-words answers by id, then accept the rest, and the next Round comes', async () => {
  const { on, run } = await groomed()
  const given = [YES, typed('Files, for now.'), YES]
  const working = await runOf(await send(on, run, 'answer', { answers: given }))
  const input = on.programs[1]?.input ?? ''

  assert.deepEqual(working.turns.at(-1)?.answers, given)
  assert.match(input, /To Q2, in their own words:\n\nFiles, for now\.\n[^]*accept the rest/)
  assert.ok(!input.includes('To Q1'))
  assert.ok(!input.includes('question 1'))

  const second = await endTurn(on, ROUND_2)

  assert.deepEqual(second.turns.at(-1)?.reply?.questions.map(question => question.id), ['Q4', 'Q5'])
  assert.equal(second.turns.at(-1)?.reply?.info, 'Settled: SQLite.')
})

test('a Round accepted whole is a yes to all, and one with no box ticked names no accepted ids', async () => {
  const all = await groomed()

  await runOf(await send(all.on, all.run, 'answer', { answers: [YES, YES, YES] }))
  const yes = all.on.programs[1]?.input ?? ''

  assert.match(yes, /yes to all/)
  assert.ok(!/Q\d/.test(yes))

  const none = await groomed()

  await runOf(await send(none.on, none.run, 'answer', { answers: [typed('No'), typed('Files'), typed('Later')] }))
  const own = none.on.programs[1]?.input ?? ''

  assert.match(own, /To Q1, in their own words:\n\nNo\n[^]*To Q2[^]*To Q3/)
  assert.ok(!/accept the rest|yes to all|recommended for/.test(own))
})

test('when another choice is among the answers, the accepted ones are named by id', async () => {
  const { on, run } = await groomed()

  await runOf(await send(on, run, 'answer', { answers: [typed('Online only'), { kind: 'choice', choice: 0 }, YES] }))
  const input = on.programs[1]?.input ?? ''

  assert.match(input, /To Q1, in their own words:\n\nOnline only\n[^]*To Q2: not the answer you recommended, but number 1[^]*the answer you recommended for Q3\./)
  assert.ok(!input.includes('accept the rest'))
})

test('text kept behind a ticked accept box is a draft, and is never sent', async () => {
  const { on, run } = await groomed()
  const drafts = [{ kind: 'accepted', hidden: 'Maybe not.' }, typed('Files'), null]

  assert.equal((await send(on, run, 'draft', { answers: drafts })).status, 200)
  assert.deepEqual((await read(on))?.turns[0]?.drafts, drafts)
  // An answer that still carries the hidden text is refused, not sent.
  assert.equal((await send(on, run, 'answer', { answers: [{ kind: 'accepted', hidden: 'Maybe not.' }, YES, YES] })).status, 400)
  assert.equal(on.programs.length, 1)
  await runOf(await send(on, run, 'answer', { answers: [YES, typed('Files'), YES] }))
  assert.ok(!(on.programs[1]?.input ?? '').includes('Maybe not'))
})

test('a restarted server resumes the groom run at the same Round with its drafts', async () => {
  const { on, run } = await groomed()
  const drafts = [{ kind: 'accepted', hidden: 'Maybe not.' }, typed('Files')]

  await runOf(await send(on, run, 'answer', { answers: [YES, YES, YES] }))
  const second = await endTurn(on, ROUND_2)

  assert.equal((await send(on, second, 'draft', { answers: drafts })).status, 200)
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = await read(next)

  assert.equal(resumed?.state, 'waiting')
  assert.equal(resumed?.turns.length, 2)
  assert.deepEqual(resumed?.turns[1]?.drafts, drafts)
  assert.deepEqual(resumed?.turns[1]?.reply?.questions.map(question => question.id), ['Q4', 'Q5'])
})

test('the runs overview tells the Idea row its skill, Round and unanswered count', async () => {
  const { on, run } = await groomed()

  assert.deepEqual((await overview(on)).unfinished, [{ idea: 42, state: 'waiting', skill: 'groom', round: 1, unanswered: 3 }])
  await send(on, run, 'draft', { answers: [YES, null, typed('Later')] })
  assert.deepEqual((await overview(on)).unfinished, [{ idea: 42, state: 'waiting', skill: 'groom', round: 1, unanswered: 1 }])
  await runOf(await send(on, run, 'answer', { answers: [YES, YES, YES] }))
  assert.deepEqual((await overview(on)).unfinished, [{ idea: 42, state: 'working', skill: 'groom', round: 2, unanswered: 0 }])
})

test('a finished grooming ends the run', async () => {
  const { on, run } = await groomed()

  await runOf(await send(on, run, 'answer', { answers: [YES, YES, YES] }))
  const done = await endTurn(on, { info: 'All settled.', isFinished: true, questions: [] })

  assert.equal(done.state, 'finished')
  assert.equal(done.turns.at(-1)?.reply?.info, 'All settled.')
  assert.deepEqual((await overview(on)).unfinished, [])
})
