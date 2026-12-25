// Mapping the architecture before a visual skill: when Write the spec or
// Break into tickets runs the visual variant and the groom worktree has no
// Architecture Model, or one that is stale (a file under a component's paths
// changed since its mappedAt), a map-architecture step runs first, and the
// visual skill starts by itself when it ends. Its reply gives the whole
// model, which the server checks against MODEL.md's shape: a valid one is
// written to the worktree and lands with the grooming's glossary and ADR
// edits; an invalid one is dropped, its problems told, and the visual skill
// runs anyway.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fail, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_SUMMARY } from './grilling-rounds.ts'
import { idea, result, runOf, server, settled, start, tell } from './run-driver.ts'
import { MODEL, MODEL_FILE } from './architecture-model.ts'

const YES = { kind: 'accepted' }
const MAPPED = { info: 'Mapped two layers.', isFinished: false, summary: null, questions: [], tickets: null, spec: null, model: JSON.stringify(MODEL) }
const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nWork offline.' }
const DRAFT = { info: 'The spec.', isFinished: false, summary: null, questions: [], tickets: null, spec: SPEC }
const PUBLISHED = { info: 'Published #90.', isFinished: false, summary: null, questions: [], tickets: null, spec: null }
const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }], body: 'Score: 3\nLinked: none\n\nWork offline.' })
const HAS_SPEC = idea({ labels: [{ name: 'idea' }, { name: 'idea:has-spec' }], body: 'Score: 3\nLinked: #90\n\nWork offline.' })
const PR_URL = 'https://github.com/acme/app/pull/77'

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

// Ends the mapping turn and waits for the program the visual skill starts.
const endMapping = async (on: Fake, reply: unknown = MAPPED) => {
  const before = on.programs.length

  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  for (let tries = 0; tries < 200 && on.programs.length === before; tries += 1) {
    await wait(5)
  }

  assert.equal(on.programs.length, before + 1, 'the visual skill never started')
}

const verb = (on: Fake, name: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${name}`, body)

// Groomed to its shared understanding, with `changed` as the files git says
// changed since the model's mappedAt.
const understood = async ({ changed = '', more = [] }: { changed?: string | ReturnType<typeof fail>; more?: ReturnType<typeof when>[] } = {}) => {
  const on = await server({
    answers: [
      when(['gh', 'issue', 'view', '42'], GROOMING),
      when(['git', 'diff', '--name-only'], changed),
      when(['git', 'status', '--porcelain'], ` M ${MODEL_FILE}\n`),
      when(['gh', 'pr', 'create'], `${PR_URL}\n`),
      when(['gh', 'pr', 'view', '77'], JSON.stringify({ state: 'OPEN', mergeable: 'MERGEABLE', statusCheckRollup: [] })),
      ...more,
    ],
  })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const worktree = on.programs[0]?.cwd ?? ''

  await endTurn(on, { info: '', isFinished: false, summary: null, questions: [{ id: 'Q1', title: 'Rank', text: 'Ranked?', recommended: 'Yes', choices: [], change: null }] })
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [YES] }))

  return { on, worktree, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const writeSpec = (on: Fake, summed: { id: string; turns: unknown[] }, isVisual: boolean) => verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual })

test('with no model, a visual spec maps the architecture first, then runs the spec by itself', async () => {
  const { on, worktree, summed } = await understood()
  const working = await runOf(await writeSpec(on, summed, true))
  const mapping = working.turns.at(-1)

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:map-architecture')
  assert.equal(mapping?.step, 'map-architecture')
  assert.equal(mapping?.mapsFor, 'spec')
  // Its tokens count for the Spec stage.
  assert.equal(mapping?.stage, 'spec')
  assert.equal(working.state, 'working')

  await endMapping(on)
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea-visual 42')
  assert.deepEqual(JSON.parse(on.files.get(`${worktree}/${MODEL_FILE}`) ?? 'null'), MODEL)

  const draft = await endTurn(on, DRAFT)
  const mapped = draft.turns.find(turn => turn.step === 'map-architecture')

  assert.deepEqual(mapped?.mapped, { path: MODEL_FILE, problems: [] })
  // The saved reply keeps none of the model's text.
  assert.equal(mapped?.reply?.model, undefined)
  assert.equal(draft.turns.at(-1)?.step, 'spec')
  assert.equal(draft.turns.at(-1)?.isVisual, true)
  assert.deepEqual(draft.turns.at(-1)?.reply?.spec, SPEC)
  assert.equal(draft.state, 'waiting')
})

test('with a stale model, mapping runs; with a current one, the visual spec runs at once', async () => {
  const cases = [
    ['ui/server/runs.ts\nREADME.md\n', true],
    ['README.md\ndocs/notes.md\n', false],
    ['', false],
    // A mappedAt git doesn't know can't be shown current.
    [fail('fatal: bad revision abc1234'), true],
  ] as const

  for (const [changed, isMapped] of cases) {
    const { on, worktree, summed } = await understood({ changed })

    on.files.set(`${worktree}/${MODEL_FILE}`, JSON.stringify(MODEL))
    await runOf(await writeSpec(on, summed, true))

    assert.equal(on.programs.at(-1)?.input, isMapped ? '/dev-skills:map-architecture' : '/dev-skills:to-spec-idea-visual 42', JSON.stringify(changed))
    const diff = on.ran.find(({ argv }) => argv[0] === 'git' && argv[1] === 'diff')

    assert.deepEqual(diff?.argv, ['git', 'diff', '--name-only', 'abc1234', 'HEAD'])
    assert.equal(diff?.cwd, worktree)
  }
})

test('a model that is not a valid model in the worktree counts as none, and mapping runs', async () => {
  const { on, worktree, summed } = await understood()

  on.files.set(`${worktree}/${MODEL_FILE}`, '{ not json')
  await runOf(await writeSpec(on, summed, true))

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:map-architecture')
})

test('a plain spec or tickets step never maps', async () => {
  const { on, summed } = await understood()

  await runOf(await writeSpec(on, summed, false))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea 42')
  const draft = await endTurn(on, DRAFT)

  await runOf(await verb(on, 'tickets', { id: draft.id, round: draft.turns.length, isVisual: true }))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-tickets-idea 42')
  assert.ok(!on.ran.some(({ argv }) => argv[0] === 'git' && argv[1] === 'diff'))
  assert.ok(!on.programs.some(program => program.input.includes('map-architecture')))
})

test('visual tickets with no spec and no model map first, for the Tickets stage', async () => {
  const { on, summed } = await understood()
  const working = await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length, isVisual: true }))

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:map-architecture')
  assert.equal(working.turns.at(-1)?.mapsFor, 'tickets')
  assert.equal(working.turns.at(-1)?.stage, 'tickets')

  await endMapping(on)
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-tickets-idea-visual 42')
})

test('a valid model is committed with the grooming pull request when the spec is published', async () => {
  const { on, worktree, summed } = await understood({ more: [when(['gh', 'pr', 'merge', '77'], '')] })

  await runOf(await writeSpec(on, summed, true))
  await endMapping(on)
  const draft = await endTurn(on, DRAFT)

  await runOf(await verb(on, 'create-spec', { id: draft.id, round: draft.turns.length }))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], HAS_SPEC))
  const done = await endTurn(on, PUBLISHED)
  const added = on.ran.filter(({ argv, cwd }) => cwd === worktree && argv[0] === 'git' && argv[1] === 'add').map(one => one.argv)

  assert.deepEqual(added, [['git', 'add', '--', MODEL_FILE]])
  assert.equal(on.ran.filter(({ argv, cwd }) => cwd === worktree && argv[0] === 'git' && argv[1] === 'commit').length, 1)
  assert.deepEqual(done.turns.at(-1)?.docs, { files: [MODEL_FILE], pr: { number: 77, url: PR_URL }, isMerged: true, error: null })
})

test('an invalid model is not written, its problems are told, and the visual skill still runs', async () => {
  const bad = {
    ...MODEL,
    mappedAt: undefined,
    components: [...MODEL.components, { id: 'Store!', name: 'Store', layer: 'data', paths: [] }],
    edges: [...MODEL.edges, { from: 'api', to: 'nowhere', kind: 'call' }],
  }
  const { on, worktree, summed } = await understood()

  await runOf(await writeSpec(on, summed, true))
  await endMapping(on, { ...MAPPED, model: JSON.stringify(bad) })
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea-visual 42')
  assert.equal(on.files.get(`${worktree}/${MODEL_FILE}`), undefined)

  const draft = await endTurn(on, DRAFT)
  const problems = draft.turns.find(turn => turn.step === 'map-architecture')?.mapped?.problems ?? []

  assert.ok(problems.some(one => /mappedAt/.test(one)), problems.join('; '))
  assert.ok(problems.some(one => /Store!/.test(one)), problems.join('; '))
  assert.ok(problems.some(one => /layer data/.test(one)), problems.join('; '))
  assert.ok(problems.some(one => /paths/.test(one)), problems.join('; '))
  assert.ok(problems.some(one => /nowhere/.test(one)), problems.join('; '))
  assert.equal(draft.state, 'waiting')
})

test('a mapping reply that is not JSON, or gives no model, is dropped the same way', async () => {
  for (const [model, said] of [
    ['{ not json', /not JSON/],
    [null, /no model/],
  ] as const) {
    const { on, worktree, summed } = await understood()

    await runOf(await writeSpec(on, summed, true))
    await endMapping(on, { ...MAPPED, model })
    assert.equal(on.files.get(`${worktree}/${MODEL_FILE}`), undefined)
    const draft = await endTurn(on, DRAFT)

    assert.match(draft.turns.find(turn => turn.step === 'map-architecture')?.mapped?.problems.join('; ') ?? '', said)
  }
})

test('the reply schema carries the model field, null when unused, and a model in any other reply is dropped', async () => {
  const { on, summed } = await understood()
  const argv = on.programs.at(-1)?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '{}') as { properties: Record<string, { type?: unknown }>; required: string[] }

  assert.deepEqual(schema.properties.model?.type, ['string', 'null'])
  assert.ok(schema.required.includes('model'))
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /map-architecture/)

  await runOf(await writeSpec(on, summed, false))
  const draft = await endTurn(on, { ...DRAFT, model: JSON.stringify(MODEL) })

  assert.equal(draft.state, 'waiting')
  assert.equal(draft.turns.at(-1)?.reply?.model, undefined)
  assert.equal(draft.turns.at(-1)?.mapped, undefined)
})

const BOARD = { info: 'One ticket.', isFinished: false, summary: null, questions: [], spec: null, tickets: [{ key: 'T1', title: 'Local store', body: 'Store it.', blockedBy: [] }] }
const TICKETED = { info: 'Published #101.', isFinished: true, summary: null, questions: [], tickets: null, spec: null }
const HAS_TICKETS = idea({ labels: [{ name: 'idea' }, { name: 'idea:has-tickets' }], body: 'Score: 3\nLinked: #101\n\nWork offline.' })
const commits = (on: Fake, worktree: string) => on.ran.filter(({ argv, cwd }) => cwd === worktree && argv[0] === 'git' && argv[1] === 'commit').length

test('with no spec, a valid model is committed with the grooming pull request when the tickets are published', async () => {
  const { on, worktree, summed } = await understood({ more: [when(['gh', 'pr', 'merge', '77'], '')] })

  await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length, isVisual: true }))
  await endMapping(on)
  const board = await endTurn(on, BOARD)

  await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], HAS_TICKETS))
  const done = await endTurn(on, TICKETED)
  const added = on.ran.filter(({ argv, cwd }) => cwd === worktree && argv[0] === 'git' && argv[1] === 'add').map(one => one.argv)

  assert.deepEqual(added, [['git', 'add', '--', MODEL_FILE]])
  assert.equal(commits(on, worktree), 1)
  assert.deepEqual(done.turns.at(-1)?.docs, { files: [MODEL_FILE], pr: { number: 77, url: PR_URL }, isMerged: true, error: null })
})

test('tickets published after a spec that landed the model commit nothing more', async () => {
  const { on, worktree, summed } = await understood({ more: [when(['gh', 'pr', 'merge', '77'], '')] })

  await runOf(await writeSpec(on, summed, true))
  await endMapping(on)
  const draft = await endTurn(on, DRAFT)

  await runOf(await verb(on, 'create-spec', { id: draft.id, round: draft.turns.length }))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], HAS_SPEC))
  const published = await endTurn(on, PUBLISHED)

  await runOf(await verb(on, 'tickets', { id: published.id, round: published.turns.length }))
  const board = await endTurn(on, BOARD)

  await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], HAS_TICKETS))
  const done = await endTurn(on, TICKETED)

  assert.equal(commits(on, worktree), 1)
  assert.equal(on.ran.filter(({ argv }) => argv[0] === 'gh' && argv[1] === 'pr' && argv[2] === 'create').length, 1)
  assert.equal(done.turns.at(-1)?.docs, undefined)
})
