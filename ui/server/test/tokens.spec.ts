// The tokens an Idea's runs use, as the flyout's footer reads them: input and
// output per stage from what the harness reports, cache reads apart, kept
// with each turn and summed over the Idea's chain of runs.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { projectFiles } from './fixture.ts'
import { fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, ON, result, runOf, server, settled, start, tell } from './run-driver.ts'
import { SKILLS } from '../skills.ts'
import type { RunRead, StageTokens, StartProblem } from '../types.ts'

const ROUND = {
  info: 'Idea #42.',
  isFinished: false,
  questions: [{ id: 'Q1', title: 'Offline first', text: 'Offline first?', recommended: 'Yes', choices: ['No'] }],
}
const NONE = { input: 0, output: 0, cacheRead: 0 }
const ZERO: StageTokens = { rounds: NONE, prototype: NONE, spec: NONE, tickets: NONE, build: NONE, uat: NONE }

// An assistant message as Claude's stream-json prints it, one line per block.
const said = (id: string, usage: Record<string, number>) => ({
  type: 'assistant',
  session_id: 'talk-1',
  parent_tool_use_id: null,
  message: { id, content: [{ type: 'text', text: 'Reading.' }], usage },
})
const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: cacheRead,
  cache_creation_input_tokens: cacheWrite,
})
// The whole turn as the result line totals it, sub-agents included.
const modelUsage = (models: Record<string, [number, number, number, number]>) =>
  Object.fromEntries(
    Object.entries(models).map(([model, [inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens]]) => [
      model,
      { inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens, webSearchRequests: 0, costUSD: 0.01, contextWindow: 200000 },
    ]),
  )

const readRun = async (on: Fake) => (await (await on.get('/_/api/projects/app/ideas/42/run')).json()) as RunRead & { tokens: StageTokens }

test('a groom turn counts its tokens under Rounds, from the result line’s total of every model, cache reads apart', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  assert.deepEqual((await readRun(on)).tokens, ZERO)
  on.programs.at(-1)?.print(
    { type: 'system', subtype: 'init', session_id: 'talk-1' },
    said('msg-1', usage(10, 20, 300, 5)),
    result(ROUND, { usage: usage(10, 20, 300, 5), modelUsage: modelUsage({ 'claude-opus-5-5': [100, 200, 3000, 50], 'claude-haiku-5-5': [7, 8, 90, 0] }) }),
  )
  on.programs.at(-1)?.end()
  await settled(on)

  // Cache writes are input; cache reads are told apart.
  assert.deepEqual((await readRun(on)).tokens, { ...ZERO, rounds: { input: 157, output: 208, cacheRead: 3090 } })
})

test('while a turn works its tokens so far show, each message counted once however many lines it took', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  on.programs.at(-1)?.print(said('msg-1', usage(10, 20, 300, 5)), said('msg-1', usage(10, 20, 300, 5)), said('msg-2', usage(1, 2, 30)))

  for (let tries = 0; tries < 100 && (await readRun(on)).tokens.rounds.output === 0; tries += 1) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }

  assert.deepEqual((await readRun(on)).tokens.rounds, { input: 16, output: 22, cacheRead: 330 })

  // A turn stopped before its result keeps what it used.
  await tell(on, 'stop', { id: (await readRun(on)).run?.id })
  assert.deepEqual((await readRun(on)).tokens.rounds, { input: 16, output: 22, cacheRead: 330 })
})

test('the tokens of every turn add up, and are saved with the run', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))

  on.programs.at(-1)?.print(result(ROUND, { usage: usage(100, 10, 1000) }))
  on.programs.at(-1)?.end()
  await settled(on)
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'accepted' }] }))
  on.programs.at(-1)?.print(result({ ...ROUND, isFinished: true, questions: [] }, { usage: usage(50, 5, 500) }))
  on.programs.at(-1)?.end()
  await settled(on)

  assert.deepEqual((await readRun(on)).tokens.rounds, { input: 150, output: 15, cacheRead: 1500 })
  const saved = [...on.files.entries()].find(([path]) => path.endsWith('/idea-42.json'))?.[1] ?? ''

  assert.deepEqual(
    (JSON.parse(saved) as { run: { turns: { tokens: unknown }[] } }).run.turns.map(turn => turn.tokens),
    [
      { input: 100, output: 10, cacheRead: 1000 },
      { input: 50, output: 5, cacheRead: 500 },
    ],
  )
})

test('a run saved before tokens were kept still reads, with none counted', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  on.programs.at(-1)?.print(result(ROUND))
  on.programs.at(-1)?.end()
  await settled(on)
  const [path, text = ''] = [...on.files.entries()].find(([one]) => one.endsWith('/idea-42.json')) ?? []
  const saved = JSON.parse(text) as { run: { turns: Record<string, unknown>[] } }

  saved.run.turns.forEach(turn => delete turn.tokens)
  on.files.set(path ?? '', JSON.stringify(saved))
  await on.close()

  const again = await server({ files: Object.fromEntries(on.files) })
  const read = await readRun(again)

  assert.equal(read.run?.state, 'waiting')
  assert.deepEqual(read.tokens, ZERO)
})

test('a Check run’s tokens are no stage of the flyout', async () => {
  const on = await server()

  await runOf(await start(on, { skill: 'check', idea: 42 }))
  on.programs.at(-1)?.print(result({ message: 'Right.', evidence: [], isFinished: true, questions: [] }, { usage: usage(100, 10, 1000) }))
  on.programs.at(-1)?.end()
  await settled(on)

  assert.deepEqual((await readRun(on)).tokens, ZERO)
})

test('a groom run that would be billed to an API key asks first, as Check does', async () => {
  const on = await server({ answers: [when(['claude', '--setting-sources', '', 'auth', 'status'], JSON.stringify({ loggedIn: true, authMethod: 'api_key' }))] })
  const refused = await start(on, { skill: 'groom', idea: 42 })

  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as StartProblem).reason, 'billing')
  assert.equal(on.programs.length, 0)

  const run = await runOf(await start(on, { skill: 'groom', idea: 42, isBillingAccepted: true }))

  assert.equal(run.isBillingAccepted, true)
  assert.equal(on.programs.length, 1)
})

test('the tokens of the runs earlier in the Idea’s chain count too, each for its own stage', async () => {
  // A Build that goes on from grooming, as the Build ticket's will.
  const skills = { ...SKILLS, build: { ...SKILLS.check, skill: 'implement-idea' as const, follows: ['groom'], stage: 'build' as const } }
  const on = await fake({ files: projectFiles(ON), answers: answers(), skills })

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  on.programs.at(-1)?.print(result(ROUND, { usage: usage(100, 10, 1000) }))
  on.programs.at(-1)?.end()
  await settled(on)
  await runOf(await start(on, { skill: 'build', idea: 42 }))
  on.programs.at(-1)?.print(result({ message: 'Built.', evidence: [], isFinished: true, questions: [] }, { usage: usage(7, 3, 70) }))
  on.programs.at(-1)?.end()
  await settled(on)

  const read = await readRun(on)

  assert.equal(read.run?.skill, 'build')
  assert.deepEqual(read.tokens, { ...ZERO, rounds: { input: 100, output: 10, cacheRead: 1000 }, build: { input: 7, output: 3, cacheRead: 70 } })
})
