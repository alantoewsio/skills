// What a groom run's replies hold, and where: the content rules its added
// instructions give, Rounds from the grilling corpus arriving as they were
// asked, and grilling's end, the shared understanding, revised through the
// Side chat.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_ROUND_1, TICKETS_ROUND_2, TICKETS_SUMMARY, TICKETS_SUMMARY_REVISED } from './grilling-rounds.ts'
import { answers, read, result, runOf, server, settled, start, tell } from './run-driver.ts'
import type { RunsOverview, SkillRun } from '../types.ts'

const YES = { kind: 'accepted' }

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const send = (on: Fake, run: SkillRun, verb: 'answer' | 'reply', body: Record<string, unknown>) => tell(on, verb, { id: run.id, round: run.turns.length, ...body })

// Groomed through both Rounds of the corpus to its shared understanding.
const understood = async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const first = await endTurn(on, TICKETS_ROUND_1)

  await runOf(await send(on, first, 'answer', { answers: [YES, YES, YES] }))
  const second = await endTurn(on, TICKETS_ROUND_2)

  await runOf(await send(on, second, 'answer', { answers: [YES, YES] }))

  return { on, run, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const argument = (on: Fake, name: string, at = 0) => {
  const argv = on.programs[at]?.argv ?? []

  return argv[argv.indexOf(name) + 1] ?? ''
}

test("the groom run's instructions say what goes in info, and what never appears anywhere", async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const instructions = argument(on, '--append-system-prompt')

  assert.match(instructions, /info/)
  for (const never of [/tool narration/i, /sub-agent hand-backs/i, /ids/i, /harness notices/i, /permission retries/i, /filler/i]) {
    assert.match(instructions, never)
  }
  assert.match(instructions, /summary/)
  // The skill itself is run as the user would type it.
  assert.equal(on.programs[0]?.input, '/dev-skills:groom-idea 42')
})

test('the reply format offers a summary in place of a Round', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const schema = JSON.parse(argument(on, '--json-schema')) as { properties: Record<string, { type?: unknown }>; required: string[] }

  assert.deepEqual(schema.properties.summary?.type, ['string', 'null'])
  assert.ok(schema.required.includes('summary'))
  // With it, the layers of the Layer Stack the change touches.
  assert.deepEqual(schema.properties.layers?.type, ['array', 'null'])
  assert.ok(schema.required.includes('layers'))
  assert.match(argument(on, '--append-system-prompt'), /Layer Stack/)
})

test('a summary naming two or more layers records a Cross-layer change, and one naming a single layer does not', async () => {
  const cases = [
    [['Client', 'Server'], true],
    [['Server'], false],
    [['Server', ' server '], false],
    [[], false],
  ] as const

  for (const [layers, isCrossLayer] of cases) {
    const on = await server()

    await runOf(await start(on, { skill: 'groom', idea: 42 }))
    const summed = await endTurn(on, { ...TICKETS_SUMMARY, layers })
    const reply = summed.turns.at(-1)?.reply

    assert.equal(summed.state, 'waiting', JSON.stringify(layers))
    assert.equal(reply?.isCrossLayer, isCrossLayer, JSON.stringify(layers))
    assert.equal(reply?.layers?.length, new Set(layers.map(one => one.trim().toLowerCase())).size)
  }
})

test('a summary with no layers records no Cross-layer change, and layers without a summary are left out', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  assert.equal((await endTurn(on, TICKETS_SUMMARY)).turns.at(-1)?.reply?.isCrossLayer, false)

  const other = await server()

  await runOf(await start(other, { skill: 'groom', idea: 42 }))
  const round = await endTurn(other, { ...TICKETS_ROUND_1, layers: ['Client', 'Server'] })

  assert.equal(round.state, 'waiting')
  assert.equal(round.turns.at(-1)?.reply?.layers, undefined)
  assert.equal(round.turns.at(-1)?.reply?.isCrossLayer, undefined)
})

test("the corpus's Rounds arrive as asked: findings and recaps as info, questions by id", async () => {
  const { summed } = await understood()
  const [first, second] = summed.turns

  assert.equal(first?.reply?.info, TICKETS_ROUND_1.info)
  assert.deepEqual(first?.reply?.questions.map(question => question.id), ['Q1', 'Q2', 'Q3'])
  assert.equal(first?.reply?.questions[1]?.text, TICKETS_ROUND_1.questions[1]?.text)
  assert.equal(first?.reply?.summary, null)
  assert.equal(second?.reply?.info, TICKETS_ROUND_2.info)
  assert.deepEqual(second?.reply?.questions.map(question => question.id), ['Q4', 'Q5'])
})

test('a summary ends the Rounds and leaves the run open for the next stage', async () => {
  const { on, summed } = await understood()
  const last = summed.turns.at(-1)

  assert.equal(summed.state, 'waiting')
  assert.equal(last?.reply?.summary, TICKETS_SUMMARY.summary)
  assert.equal(last?.reply?.info, TICKETS_SUMMARY.info)
  assert.deepEqual(last?.reply?.questions, [])
  assert.deepEqual(((await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview).unfinished, [{ idea: 42, state: 'waiting', skill: 'groom', round: 3, unanswered: 0 }])
})

test('the shared understanding is revised through the Side chat', async () => {
  const { on, summed } = await understood()

  await runOf(await send(on, summed, 'reply', { text: "A cycle mustn't break the table.", answers: [] }))
  assert.match(on.programs.at(-1)?.input ?? '', /A cycle mustn't break the table\./)
  const revised = await endTurn(on, TICKETS_SUMMARY_REVISED)

  assert.equal(revised.state, 'waiting')
  assert.equal(revised.turns.at(-1)?.reply?.summary, TICKETS_SUMMARY_REVISED.summary)

  // A reply to the Side chat that only talks keeps the summary it had.
  await runOf(await send(on, revised, 'reply', { text: 'Thanks.', answers: [] }))
  const talked = await endTurn(on, { info: 'Glad it reads right.', isFinished: false, questions: [], summary: null })

  assert.equal(talked.state, 'waiting')
  assert.equal(talked.turns.at(-1)?.reply?.info, 'Glad it reads right.')
})

test('a summary that still asks something, or that is finished, fails', async () => {
  for (const reply of [{ ...TICKETS_SUMMARY, questions: TICKETS_ROUND_2.questions }, { ...TICKETS_SUMMARY, isFinished: true }, { ...TICKETS_SUMMARY, summary: '  ' }]) {
    const on = await server()

    await runOf(await start(on, { skill: 'groom', idea: 42 }))
    const failed = await endTurn(on, reply)

    assert.equal(failed.state, 'failed', JSON.stringify(reply))
    assert.equal(failed.turns[0]?.error?.source, 'reply')
  }
})

test('a restarted server shows the same shared understanding', async () => {
  const { on } = await understood()
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = await read(next)

  assert.equal(resumed?.state, 'waiting')
  assert.equal(resumed?.turns.at(-1)?.reply?.summary, TICKETS_SUMMARY.summary)
})
