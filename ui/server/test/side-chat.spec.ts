// The Side chat of a groom run: what the user says goes to the grilling
// conversation itself. Said while a turn works, it waits in a queue and is
// sent, in order, when the turn ends. Said while a Round is open, it saves
// that Round's drafts first and never submits them.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Fake } from './harness.ts'
import { read, result, runOf, server, settled, start, tell } from './run-driver.ts'
import type { SkillRun } from '../types.ts'

const ask = (id: string, title: string) => ({ id, title, text: `**${title}?**`, recommended: 'Yes', choices: ['No'] })
const ROUND_1 = { info: 'Idea #42 **Offline mode**.', isFinished: false, questions: [ask('Q1', 'Offline first'), ask('Q2', 'Which store')] }
const KEPT = { info: 'SQLite, because it is one file.', isFinished: false, questions: [] }

const YES = { kind: 'accepted' }
const typed = (text: string) => ({ kind: 'text', text })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

// What is sent, as the page sends it: the Round on screen and its drafts.
const say = (on: Fake, run: SkillRun, text: string, answers: unknown[]) => tell(on, 'reply', { id: run.id, round: run.turns.length, text, answers })

// The run once its program count reaches `count`.
const programs = async (on: Fake, count: number) => {
  for (let tries = 0; tries < 200 && on.programs.length < count; tries += 1) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }

  assert.equal(on.programs.length, count)
}

test('said while a turn works, messages queue and are sent in order when it ends', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  const first = await say(on, run, ' Also consider offline. ', [])

  assert.equal(first.status, 200)
  assert.deepEqual(((await first.json()) as { run: SkillRun }).run.queued, [{ text: 'Also consider offline.', round: 1 }])
  await runOf(await say(on, run, 'And drop sync.', []))
  assert.deepEqual((await read(on))?.queued, [
    { text: 'Also consider offline.', round: 1 },
    { text: 'And drop sync.', round: 1 },
  ])
  // Nothing reaches the program while it works.
  assert.equal(on.programs.length, 1)

  // The turn ends: the first is sent, in the same conversation.
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(ROUND_1))
  on.programs[0]?.end()
  await programs(on, 2)
  const sending = await read(on)

  assert.equal(sending?.state, 'working')
  assert.deepEqual(sending?.queued, [{ text: 'And drop sync.', round: 1 }])
  assert.deepEqual(sending?.turns.at(-1)?.aside, { text: 'Also consider offline.', round: 1 })
  assert.match(on.programs[1]?.input ?? '', /Also consider offline\./)
  assert.doesNotMatch(on.programs[1]?.input ?? '', /drop sync/)
  assert.ok(on.programs[1]?.argv.includes('--resume'))

  // That one ends: the next is sent.
  on.programs[1]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(KEPT))
  on.programs[1]?.end()
  await programs(on, 3)
  assert.match(on.programs[2]?.input ?? '', /And drop sync\./)
  assert.deepEqual((await read(on))?.turns.at(-1)?.aside, { text: 'And drop sync.', round: 2 })

  const waiting = await endTurn(on, KEPT)

  assert.equal(waiting.state, 'waiting')
  assert.deepEqual(waiting.queued, [])
  // The Round stays open, asked once.
  assert.deepEqual(waiting.turns.at(-1)?.reply?.questions.map(question => question.id), ['Q1', 'Q2'])
})

test('said while a Round is open, it saves the drafts first and never submits them', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const waiting = await endTurn(on, ROUND_1)

  const working = await runOf(await say(on, waiting, 'Why SQLite?', [YES, typed('Files, for now')]))

  assert.equal(working.state, 'working')
  assert.deepEqual(working.turns[0]?.drafts, [YES, typed('Files, for now')])
  assert.equal(working.turns.at(-1)?.answers, null)
  assert.deepEqual(working.turns.at(-1)?.aside, { text: 'Why SQLite?', round: 1 })
  assert.doesNotMatch(on.programs[1]?.input ?? '', /Files, for now/)

  // The Round comes back with the drafts, still to be submitted.
  const back = await endTurn(on, KEPT)

  assert.equal(back.state, 'waiting', JSON.stringify(back.turns.at(-1)?.error))
  assert.deepEqual(back.turns.at(-1)?.drafts, [YES, typed('Files, for now')])
  assert.equal(run.id, back.id)
})

test('a message queued while the turn after a Round works belongs to the Round that turn asks', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const waiting = await endTurn(on, ROUND_1)
  const answering = await runOf(await tell(on, 'answer', { id: run.id, round: waiting.turns.length, answers: [YES, YES] }))

  const queued = await runOf(await say(on, answering, 'Ship it in March.', []))

  assert.deepEqual(queued.queued, [{ text: 'Ship it in March.', round: 2 }])
})

test('a message waiting in the queue goes before one said once the Round is open', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  await runOf(await say(on, run, 'First.', []))
  // The queue can't be sent: Skill runs were turned off meanwhile.
  const settings = on.files.get('/data/skill-run-settings.json') ?? ''

  on.files.set('/data/skill-run-settings.json', '{}')
  const waiting = await endTurn(on, ROUND_1)

  // Long enough for the server to have tried.
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(on.programs.length, 1)
  assert.deepEqual(waiting.queued, [{ text: 'First.', round: 1 }])
  on.files.set('/data/skill-run-settings.json', settings)

  const sent = await runOf(await say(on, waiting, 'Second.', [null, null]))

  assert.deepEqual(sent.turns.at(-1)?.aside, { text: 'First.', round: 1 })
  assert.deepEqual(sent.queued, [{ text: 'Second.', round: 1 }])
  assert.match(on.programs[1]?.input ?? '', /First\./)
})

test('a message for a turn that is no longer the one working, or with drafts while no Round is open, is refused', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  assert.equal((await tell(on, 'reply', { id: run.id, round: 2, text: 'Hi', answers: [] })).status, 409)
  assert.equal((await say(on, run, 'Hi', [null])).status, 400)
  assert.equal((await say(on, run, '   ', [])).status, 400)
  assert.deepEqual((await read(on))?.queued ?? [], [])
})
