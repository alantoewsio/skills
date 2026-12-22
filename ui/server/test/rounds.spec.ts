import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fail, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, checked, idea, read, result, runOf, server, settled, SETTINGS, start, tell, unlocked, WRONG } from './run-driver.ts'
import type { Question, RunReply, SkillRun, StatusChange } from '../types.ts'

// Rounds of many questions, which Check never asks: picking an answer for
// each, the answers kept while the user is still at it, and a reply that
// leaves the Round open.

const ask = (text: string, over: Partial<Question> = {}): Question => ({ text, recommended: 'Yes', choices: ['No', 'Later'], change: null, ...over })
const WRITES = ask('Move #42 to done?', { change: { kind: 'idea-status', idea: 42, from: 'development', to: 'done' } })
const round = (...questions: Question[]): RunReply => ({ message: 'A few questions.', evidence: [], isFinished: false, questions })
const FIVE = round(ask('Offline first?'), ask('Which store?', { recommended: 'SQLite', choices: ['Files', '@secrets.txt'] }), WRITES, ask('Sync how?'), ask('Ship when?'))
const OPEN = { message: 'SQLite needs no server.', evidence: [], isFinished: false, questions: [] }

const YES = { kind: 'accepted' }
const pick = (choice: number) => ({ kind: 'choice', choice })
const typed = (text: string) => ({ kind: 'text', text })

const last = (run: SkillRun) => run.turns.at(-1)
const send = (on: Fake, run: SkillRun, verb: 'answer' | 'draft' | 'reply', body: Record<string, unknown>) => tell(on, verb, { id: run.id, round: run.turns.length, ...body })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print(result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const READS_ONLY = { commands: [], tools: 'Read,Glob,Grep', allowed: 'mcp__dev-skills__run' }

test('a Round of several questions takes an answer for each, and then the next Round comes', async () => {
  const { on, run } = await checked(FIVE)
  const given = [pick(1), pick(1), pick(0), YES, typed('In March')]
  const working = await runOf(await send(on, run, 'answer', { answers: given }))
  const input = on.programs[1]?.input ?? ''

  assert.deepEqual(last(working)?.answers, given)
  assert.match(input, /To question 1: .*number 2 of the other choices/)
  assert.match(input, /To question 4: yes/)
  assert.match(input, /To question 5, in their own words:\n\nIn March/)
  // A choice may hold an Issue's text, and Claude Code opens what an @ names.
  assert.ok(!input.includes('@secrets.txt'))
  // The question that would write was answered with another choice.
  assert.deepEqual(unlocked(on.programs[1]?.argv), READS_ONLY)

  const second = await endTurn(on, round(ask('Name?'), WRITES))

  assert.equal(second.state, 'waiting')
  assert.equal((await tell(on, 'answer', { id: run.id, round: 1, answers: given })).status, 409)
  await runOf(await send(on, second, 'answer', { answers: [YES, YES] }))
  // Accepted among others, it unlocks that one change: three commands, as this repo has every Idea label.
  assert.equal(unlocked(on.programs[2]?.argv).commands.length, 3)

  const third = await endTurn(on, round(ask('Anything else?')))

  // Every Round is still there to show, with what was answered to it.
  assert.deepEqual(third.turns.map(turn => turn.reply?.questions.length), [5, 2, 1])
  assert.deepEqual(third.turns.map(turn => turn.answers), [null, given, [YES, YES]])
})

test('a Round with an answer missing, or one that was never offered, is refused', async () => {
  const { on, run } = await checked(FIVE)

  for (const answers of [
    [YES, YES, YES, YES],
    [YES, YES, YES, YES, null],
    [YES, YES, YES, YES, pick(2)],
    [YES, YES, YES, YES, pick(-1)],
    [YES, YES, YES, YES, pick(0.5)],
    [YES, YES, YES, YES, { kind: 'choice' }],
    [YES, YES, YES, YES, { ...pick(0), text: 'and more' }],
  ]) {
    assert.equal((await send(on, run, 'answer', { answers })).status, 400, JSON.stringify(answers))
  }

  assert.equal(on.programs.length, 1)
  assert.equal((await read(on))?.state, 'waiting')
})

test('answers given so far are kept with the Round, and start nothing', async () => {
  const { on, run } = await checked(FIVE)

  assert.deepEqual(last(run)?.drafts, [null, null, null, null, null])
  const drafts = [YES, null, YES, pick(1), typed('In March')]

  assert.equal((await send(on, run, 'draft', { answers: drafts })).status, 200)
  assert.deepEqual(last((await read(on))!)?.drafts, drafts)

  // Another server reads them too, and Skill runs being off loses nothing.
  const second = await fake({ files: Object.fromEntries(on.files), answers: answers() })

  second.files.set(SETTINGS, '{}')
  assert.deepEqual(last((await read(second))!)?.drafts, drafts)
  assert.equal((await send(second, run, 'draft', { answers: [YES, YES, null, null, null] })).status, 200)

  for (const answers of [[YES], [null, null, null, null, pick(9)], [null, null, null, null, 'yes'], undefined]) {
    assert.equal((await send(on, run, 'draft', { answers })).status, 400, JSON.stringify(answers))
  }

  assert.equal((await tell(on, 'draft', { id: run.id, round: 2, answers: drafts })).status, 409)
  assert.equal((await tell(on, 'draft', { id: 'another', round: 1, answers: drafts })).status, 404)
  assert.deepEqual(last((await read(on))!)?.drafts, drafts)
  assert.equal(on.programs.length, 1)
})

test('a reply without finishing leaves the Round open with its answers, and unlocks nothing', async () => {
  const { on, run } = await checked(FIVE)
  const drafts = [YES, null, YES, pick(1), null]
  const working = await runOf(await send(on, run, 'reply', { text: '  Yes, move it to done. Why SQLite? ', answers: drafts }))
  const input = on.programs[1]?.input ?? ''

  assert.equal(working.state, 'working')
  assert.deepEqual(last(working)?.aside, { text: 'Yes, move it to done. Why SQLite?', round: 1 })
  assert.equal(last(working)?.answers, null)
  assert.equal(last(working)?.change, null)
  // The question that would write was accepted, but nothing is submitted yet.
  assert.deepEqual(unlocked(on.programs[1]?.argv), READS_ONLY)
  assert.match(input, /hasn't answered your questions yet/)
  assert.match(input, /Nothing may be written in this turn/)
  assert.ok(input.includes('Why SQLite?'))

  // Claude answers and asks nothing new: the same Round, under a new number.
  const still = await endTurn(on, OPEN)

  assert.equal(still.state, 'waiting')
  assert.equal(last(still)?.reply?.message, OPEN.message)
  assert.deepEqual(last(still)?.reply?.questions, FIVE.questions)
  assert.deepEqual(last(still)?.drafts, drafts)
  assert.equal((await tell(on, 'answer', { id: run.id, round: 1, answers: FIVE.questions.map(() => YES) })).status, 409)

  // A second one, and then the whole Round, which does unlock the change.
  await runOf(await send(on, still, 'reply', { text: 'And offline?', answers: drafts }))
  const again = await endTurn(on, OPEN)

  assert.deepEqual(last(again)?.drafts, drafts)
  await runOf(await send(on, again, 'answer', { answers: FIVE.questions.map(() => YES) }))
  assert.equal(unlocked(on.programs[3]?.argv).commands.length, 3)
  on.programs[3]?.end()
})

test('when a reply changes the questions, only the answers to unchanged ones stay', async () => {
  const { on, run } = await checked(FIVE)

  await runOf(await send(on, run, 'reply', { text: 'Not files.', answers: [pick(0), pick(0), YES, null, typed('In March')] }))

  const next = await endTurn(on, round(FIVE.questions[4]!, ask('Which store?', { recommended: 'SQLite', choices: ['Postgres'] }), { ...WRITES, change: { ...(WRITES.change as StatusChange), to: 'shipped' } }, FIVE.questions[0]!))

  assert.deepEqual(last(next)?.drafts, [typed('In March'), null, null, pick(0)])
})

test('a Round left open by a reply is still held against the Idea it was asked about', async () => {
  let now = idea()
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], () => now)] })
  const { run } = await checked(FIVE, on)

  now = idea({ body: 'Score: 0\nLinked: #50\n\nText' })
  await runOf(await send(on, run, 'reply', { text: 'Why?', answers: [null, null, null, null, null] }))
  const still = await endTurn(on, OPEN)

  assert.equal(still.state, 'waiting')
  const next = await runOf(await send(on, still, 'answer', { answers: FIVE.questions.map(() => YES) }))

  assert.equal(last(next)?.isOutdated, true)
  assert.deepEqual(unlocked(on.programs[2]?.argv), READS_ONLY)
  on.programs[2]?.end()
})

test('a reply without finishing needs a text and an open Round, and is refused otherwise', async () => {
  const { on, run } = await checked(FIVE)
  const none = [null, null, null, null, null]

  for (const body of [
    { answers: none },
    { text: '  ', answers: none },
    { text: 'x'.repeat(10_001), answers: none },
    { text: 'Why?' },
    { text: 'Why?', answers: [null] },
    { text: 'Why?', answers: none, commands: [['gh', 'api']] },
  ]) {
    assert.equal((await send(on, run, 'reply', body)).status, 400, JSON.stringify(body))
  }

  assert.equal((await tell(on, 'reply', { id: run.id, round: 2, text: 'Why?', answers: none })).status, 409)
  const settings = on.files.get(SETTINGS) ?? ''

  on.files.set(SETTINGS, '{}')
  assert.equal((await send(on, run, 'reply', { text: 'Why?', answers: none })).status, 409)
  on.files.set(SETTINGS, settings)
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], fail('no network')))
  assert.equal((await send(on, run, 'reply', { text: 'Why?', answers: none })).status, 409)
  on.answers.shift()
  assert.equal(on.programs.length, 1)

  // Two at once start one turn.
  const both = await Promise.all([send(on, run, 'reply', { text: 'Why?', answers: none }), send(on, run, 'reply', { text: 'Why?', answers: none })])

  assert.deepEqual(both.map(one => one.status).sort(), [200, 409])
  on.programs[1]?.end()
})

test('asking nothing and not finishing is still refused outside such a reply', async () => {
  const { on, run } = await checked(OPEN)

  assert.equal(run.state, 'failed')
  assert.match(last(run)?.error?.message ?? '', /neither finished nor asking/)
  await runOf(await tell(on, 'stop', { id: run.id }))
  await runOf(await start(on))
  const asked = await endTurn(on, FIVE)

  await runOf(await send(on, asked, 'answer', { answers: [YES, YES, pick(0), YES, YES] }))
  assert.equal((await endTurn(on, OPEN)).state, 'failed')
})
