// The diagram a visual spec or tickets turn gives: the view's JSON, as the
// architecture-visuals skill's MODEL.md shapes it, in the reply's diagram
// field. The server escapes `</`, splices it into that skill's own
// template.html, and writes the page under .scratch/diagrams/idea-<n>/ in
// the groom worktree, one per view, never committed; the page is served
// read-only, as a prototype page is. A revision rewrites it. When the
// template's own checks (the red banner) find a problem in the data, the
// run is told to fix the JSON, once.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { when } from './harness.ts'
import { PLUGIN } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_SUMMARY } from './grilling-rounds.ts'
import { idea, result, runOf, server, settled, start, tell } from './run-driver.ts'
import { MODEL, MODEL_FILE } from './architecture-model.ts'

const TEMPLATE = readFileSync(new URL('../../../skills/engineering/architecture-visuals/template.html', import.meta.url), 'utf8')
const TEMPLATE_FILE = `${PLUGIN}/skills/engineering/architecture-visuals/template.html`
const FOLDER = '.scratch/diagrams/idea-42'
const YES = { kind: 'accepted' }
const SPEC = { title: 'Offline mode', body: '## Problem Statement\n\nWork offline.' }
const OVERLAY = {
  view: 'overlay',
  title: 'Offline mode',
  subtitle: 'Change overlay',
  generatedAt: '2026-12-23',
  warnings: [],
  model: MODEL,
  delta: { components: [{ id: 'api', state: 'modified', note: 'Caches </script> replies' }] },
}
const BOARD = { ...OVERLAY, view: 'board', subtitle: 'Issue board', issues: [{ id: 'T1', title: 'Cache replies', blockedBy: [], touches: ['api', 'web'] }] }
const DRAFT = { info: 'The spec.', isFinished: false, summary: null, questions: [], tickets: null, spec: SPEC, diagram: JSON.stringify(OVERLAY) }
const TICKETS = { info: 'The tickets.', isFinished: false, summary: null, questions: [], spec: null, tickets: [{ key: 'T1', title: 'Cache replies', body: 'Cache them.', blockedBy: [] }], diagram: JSON.stringify(BOARD) }
const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }], body: 'Score: 3\nLinked: none\n\nWork offline.' })

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

// Ends a turn and waits for the program the server starts by itself after it.
const endThenNext = async (on: Fake, reply: unknown) => {
  const before = on.programs.length

  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  for (let tries = 0; tries < 200 && on.programs.length === before; tries += 1) {
    await wait(5)
  }

  assert.equal(on.programs.length, before + 1, 'no turn started by itself')
}

const verb = (on: Fake, name: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${name}`, body)
const page = (on: Fake, view: string) => on.get(`/_/api/projects/app/ideas/42/run/diagrams/${view}`)
const committed = (on: Fake) => on.ran.some(({ argv }) => argv[0] === 'git' && ['add', 'commit', 'commit-tree', 'push'].includes(argv[1] ?? ''))

// The JSON a page embeds, as the template reads it.
const embedded = (html: string): unknown => JSON.parse(/<script type="application\/json" id="architecture-data">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? 'null')

// Groomed to its shared understanding, with a current Architecture Model,
// so a visual step runs at once.
const understood = async () => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], GROOMING), when(['git', 'diff', '--name-only'], '')], files: { [TEMPLATE_FILE]: TEMPLATE } })
  const run = await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const worktree = on.programs[0]?.cwd ?? ''

  on.files.set(`${worktree}/${MODEL_FILE}`, JSON.stringify(MODEL))
  await endTurn(on, { info: '', isFinished: false, summary: null, questions: [{ id: 'Q1', title: 'Rank', text: 'Ranked?', recommended: 'Yes', choices: [], change: null }] })
  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [YES] }))

  return { on, worktree, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const visualSpec = async () => {
  const { on, worktree, summed } = await understood()

  await runOf(await verb(on, 'spec', { id: summed.id, round: summed.turns.length, isVisual: true }))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea-visual 42')

  return { on, worktree }
}

test('a diagram reply is spliced into the template, its </ escaped, and written per Idea and view', async () => {
  const { on, worktree } = await visualSpec()
  const done = await endTurn(on, DRAFT)
  const html = on.files.get(`${worktree}/${FOLDER}/overlay.html`) ?? ''

  assert.equal(done.state, 'waiting')
  assert.deepEqual(done.turns.at(-1)?.diagram, { view: 'overlay', problems: [], error: null })
  assert.deepEqual(embedded(html), OVERLAY)
  assert.ok(html.includes('Caches <\\/script> replies'))
  assert.ok(!html.includes('Caches </script>'))
  // Everything else is the template's own.
  const [head] = TEMPLATE.split('<script type="application/json" id="architecture-data">')

  assert.ok(html.startsWith(head ?? 'missing'))
  assert.ok(html.includes('<script id="arch-core">') && html.includes('<script id="arch-render">'))
  // The saved reply keeps none of its text, and nothing is committed.
  assert.equal(done.turns.at(-1)?.reply?.diagram, undefined)
  assert.equal(JSON.stringify(done).includes('Caches'), false)
  assert.equal(committed(on), false)
  assert.deepEqual(done.turns.at(-1)?.reply?.spec, SPEC)
})

test('the page is served read-only, as a prototype page is, and only for a view the run wrote', async () => {
  const { on } = await visualSpec()

  await endTurn(on, DRAFT)
  const answer = await page(on, 'overlay')

  assert.equal(answer.status, 200)
  assert.match(answer.headers.get('content-type') ?? '', /text\/html/)
  assert.match(answer.headers.get('content-security-policy') ?? '', /sandbox allow-scripts/)
  assert.match(await answer.text(), /Caches <\\\/script> replies/)

  for (const view of ['board', 'map', '..%2Foverlay', 'overlay.html']) {
    assert.equal((await page(on, view)).status, 404, view)
  }

  assert.equal((await on.post('/_/api/projects/app/ideas/42/run/diagrams/overlay', {})).status, 405)
  assert.equal((await fetch(`${on.url}/_/api/projects/app/ideas/42/run/diagrams/overlay`)).status, 401)
})

test('a revised spec carries a revised diagram, which rewrites the page, and nothing is committed', async () => {
  const { on, worktree } = await visualSpec()
  const done = await endTurn(on, DRAFT)
  const revised = { ...OVERLAY, subtitle: 'Revised overlay' }

  await runOf(await tell(on, 'reply', { id: done.id, round: done.turns.length, text: 'Mark the web page too.', answers: [] }))
  const after = await endTurn(on, { ...DRAFT, info: 'Revised.', diagram: JSON.stringify(revised) })

  assert.deepEqual(embedded(on.files.get(`${worktree}/${FOLDER}/overlay.html`) ?? ''), revised)
  assert.deepEqual(after.turns.at(-1)?.diagram, { view: 'overlay', problems: [], error: null })
  assert.equal(committed(on), false)
})

test('visual tickets write the board, beside the overlay', async () => {
  const { on, worktree } = await visualSpec()
  const draft = await endTurn(on, DRAFT)

  await runOf(await verb(on, 'tickets', { id: draft.id, round: draft.turns.length, isVisual: true }))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-tickets-idea-visual 42')
  const board = await endTurn(on, TICKETS)

  assert.deepEqual(board.turns.at(-1)?.diagram, { view: 'board', problems: [], error: null })
  assert.deepEqual(embedded(on.files.get(`${worktree}/${FOLDER}/board.html`) ?? ''), BOARD)
  assert.deepEqual(embedded(on.files.get(`${worktree}/${FOLDER}/overlay.html`) ?? ''), OVERLAY)
  assert.equal((await page(on, 'board')).status, 200)
})

test('a plain re-run of the spec or tickets leaves the diagram of the earlier visual turn unshown', async () => {
  const { on } = await visualSpec()
  const draft = await endTurn(on, DRAFT)

  await runOf(await verb(on, 'tickets', { id: draft.id, round: draft.turns.length, isVisual: true }))
  const board = await endTurn(on, TICKETS)

  assert.equal((await page(on, 'overlay')).status, 200)
  assert.equal((await page(on, 'board')).status, 200)
  await runOf(await verb(on, 'spec', { id: board.id, round: board.turns.length, isVisual: false }))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-spec-idea 42')
  const plainSpec = await endTurn(on, { ...DRAFT, diagram: null })

  assert.equal((await page(on, 'overlay')).status, 404)
  // The board is still the visual one: it still shows.
  assert.equal((await page(on, 'board')).status, 200)

  // After a plain spec, tickets run plain too.
  await runOf(await verb(on, 'tickets', { id: plainSpec.id, round: plainSpec.turns.length, isVisual: true }))
  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-tickets-idea 42')
  await endTurn(on, { ...TICKETS, diagram: null })

  assert.equal((await page(on, 'board')).status, 404)
})

test('data the red banner would report sends the run back to fix the JSON, once', async () => {
  const { on, worktree } = await visualSpec()
  const broken = { ...OVERLAY, delta: { components: [{ id: 'ghost', state: 'modified', note: 'Not there' }] } }

  await endThenNext(on, { ...DRAFT, diagram: JSON.stringify(broken) })
  // The page is written all the same: its banner says what is wrong.
  assert.deepEqual(embedded(on.files.get(`${worktree}/${FOLDER}/overlay.html`) ?? ''), broken)
  const working = await runOf(await on.get('/_/api/projects/app/ideas/42/run'))
  const spec = working.turns.at(-2)
  const fix = working.turns.at(-1)

  assert.deepEqual(spec?.diagram, { view: 'overlay', problems: ['Delta modifies unknown "ghost"'], error: null })
  assert.equal(fix?.step, 'fix-diagram')
  assert.equal(fix?.fixes, 'spec')
  assert.equal(fix?.stage, 'spec')
  assert.match(on.programs.at(-1)?.input ?? '', /Delta modifies unknown "ghost"/)
  assert.match(on.programs.at(-1)?.input ?? '', /diagram/)

  // Still broken: no second fix is sent; the page shows the banner.
  const still = await endTurn(on, { info: 'Tried.', isFinished: false, summary: null, questions: [], tickets: null, spec: null, diagram: JSON.stringify(broken) })

  assert.equal(still.state, 'waiting')
  assert.equal(still.turns.at(-1)?.step, 'fix-diagram')
  assert.deepEqual(still.turns.at(-1)?.diagram?.problems, ['Delta modifies unknown "ghost"'])
  // The draft stands: the fix gave no spec.
  assert.deepEqual(still.turns.findLast(turn => turn.reply?.spec != null)?.reply?.spec, SPEC)
})

test('a fix of the board cut off and retried still fixes the board, for the Tickets stage', async () => {
  const { on, summed } = await understood()
  const broken = { ...BOARD, issues: [{ id: 'T1', title: 'Cache replies', blockedBy: [], touches: ['ghost'] }] }

  await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length, isVisual: true }))
  await endThenNext(on, { ...TICKETS, diagram: JSON.stringify(broken) })
  on.programs.at(-1)?.end()
  const failed = await settled(on)

  assert.equal(failed.turns.at(-1)?.step, 'fix-diagram')
  assert.equal(failed.turns.at(-1)?.fixes, 'tickets')
  assert.ok(failed.state === 'failed' || failed.state === 'interrupted', failed.state)

  const retried = await runOf(await tell(on, 'retry', { id: failed.id, round: failed.turns.length }))
  const again = retried.turns.at(-1)

  assert.equal(again?.step, 'fix-diagram')
  assert.equal(again?.fixes, 'tickets')
  assert.equal(again?.stage, 'tickets')
  const fixed = await endTurn(on, { info: 'Fixed.', isFinished: false, summary: null, questions: [], tickets: null, spec: null, diagram: '{ "view": "nowhere" }' })

  // A view it can't be falls back to the board, as the fix is of the board.
  assert.equal(fixed.turns.at(-1)?.diagram?.view, 'board')
})

test('a fix that gives sound JSON rewrites the page, and the run waits on the draft', async () => {
  const { on, worktree } = await visualSpec()

  await endThenNext(on, { ...DRAFT, diagram: '{ "view": "overlay", ' })
  assert.match(on.programs.at(-1)?.input ?? '', /does not parse/)
  const fixed = await endTurn(on, { info: 'Fixed.', isFinished: false, summary: null, questions: [], tickets: null, spec: null, diagram: JSON.stringify(OVERLAY) })

  assert.equal(fixed.state, 'waiting')
  assert.deepEqual(fixed.turns.at(-1)?.diagram, { view: 'overlay', problems: [], error: null })
  assert.deepEqual(embedded(on.files.get(`${worktree}/${FOLDER}/overlay.html`) ?? ''), OVERLAY)
})

test('the reply schema carries the diagram field, null when unused, and other replies give none', async () => {
  const { on, summed } = await understood()
  const argv = on.programs.at(-1)?.argv ?? []
  const schema = JSON.parse(argv[argv.indexOf('--json-schema') + 1] ?? '{}') as { properties: Record<string, { type?: unknown }>; required: string[] }

  assert.deepEqual(schema.properties.diagram?.type, ['string', 'null'])
  assert.ok(schema.required.includes('diagram'))
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /diagram/)
  assert.equal(summed.turns.some(turn => turn.diagram !== undefined), false)
})
