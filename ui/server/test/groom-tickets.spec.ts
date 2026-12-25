// The Tickets stage of a groom run: Break into tickets runs /to-tickets-idea
// as the next turn of the grooming conversation, its reply is a board of
// proposed tickets by dependency wave, revised through the Side chat, and
// Approve gives one turn the exact commands that publish those tickets, move
// the Idea to has-tickets and link them as the tracker doc says.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAllowed } from '../commands.ts'
import { DATA, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { TICKETS_ROUND_1, TICKETS_SUMMARY } from './grilling-rounds.ts'
import { MODEL, MODEL_FILE } from './architecture-model.ts'
import { answers, idea, read, result, runOf, server, settled, start, tell, unlocked } from './run-driver.ts'
import type { SkillRun } from '../types.ts'

const YES = { kind: 'accepted' }

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

const ticket = (key: string, title: string, blockedBy: string[] = []) => ({ key, title, body: `## What to build\n\n${title}, end to end.\n\n- [ ] It works <for now>`, blockedBy })
const BOARD = {
  info: 'Four tickets: the store first, then the ones that use it.',
  isFinished: false,
  summary: null,
  questions: [],
  tickets: [ticket('T1', 'Local store'), ticket('T2', 'Sync <queue>', ['T1']), ticket('T3', 'Offline banner', ['T1']), ticket('T4', 'Conflict view', ['T2', 'T3'])],
}

// The Idea, groomed, with a body that links nothing.
const GROOMING = idea({ labels: [{ name: 'idea' }, { name: 'idea:grooming' }], body: 'Score: 3\nLinked: none\n\nWork <offline>.' })

const verb = (on: Fake, name: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${name}`, body)

// Groomed to its shared understanding.
const understood = async (ideaJson = GROOMING) => {
  const on = await server({ answers: [when(['gh', 'issue', 'view', '42'], ideaJson)] })

  await runOf(await start(on, { skill: 'groom', idea: 42 }))
  const first = await endTurn(on, TICKETS_ROUND_1)

  await runOf(await tell(on, 'answer', { id: first.id, round: first.turns.length, answers: [YES, YES, YES] }))

  return { on, summed: await endTurn(on, TICKETS_SUMMARY) }
}

const boarded = async (ideaJson = GROOMING) => {
  const { on, summed } = await understood(ideaJson)

  await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length }))

  return { on, board: await endTurn(on, BOARD) }
}

// Where Approve put the bodies of the board's tickets.
const folderOf = (on: Fake) => [...on.files.keys()].find(path => path.endsWith('/idea-42.json'))?.replace(/\.json$/, '-tickets') ?? ''

test('Break into tickets runs /to-tickets-idea in the grooming conversation, and can write nothing', async () => {
  const { on, summed } = await understood()
  const working = await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length }))
  const program = on.programs.at(-1)
  const argv = program?.argv ?? []

  assert.equal(working.id, summed.id)
  assert.equal(working.state, 'working')
  assert.equal(program?.input, '/dev-skills:to-tickets-idea 42')
  // Its tokens count for the Tickets stage.
  assert.equal(working.turns.at(-1)?.stage, 'tickets')
  assert.equal(argv[argv.indexOf('--resume') + 1], 'talk-1')
  assert.deepEqual(unlocked(argv).commands, [])
  assert.match(argv[argv.indexOf('--append-system-prompt') + 1] ?? '', /tickets/)
})

test('with no spec, Break into tickets follows the switch: on runs /to-tickets-idea-visual', async () => {
  const { on, summed } = await understood()

  // A current Architecture Model: nothing to map first (groom-map.spec.ts).
  on.files.set(`${on.programs[0]?.cwd ?? ''}/${MODEL_FILE}`, JSON.stringify(MODEL))
  const working = await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length, isVisual: true }))

  assert.equal(on.programs.at(-1)?.input, '/dev-skills:to-tickets-idea-visual 42')
  assert.equal(working.turns.at(-1)?.isVisual, true)
})

test('the proposed tickets arrive as a board by dependency wave, the run waiting', async () => {
  const { board } = await boarded()
  const reply = board.turns.at(-1)?.reply

  assert.equal(board.state, 'waiting')
  assert.deepEqual(
    reply?.tickets?.map(({ key, wave, blockedBy }) => ({ key, wave, blockedBy })),
    [
      { key: 'T1', wave: 1, blockedBy: [] },
      { key: 'T2', wave: 2, blockedBy: ['T1'] },
      { key: 'T3', wave: 2, blockedBy: ['T1'] },
      { key: 'T4', wave: 3, blockedBy: ['T2', 'T3'] },
    ],
  )
  assert.equal(reply?.tickets?.[0]?.body, BOARD.tickets[0]?.body)
})

test('a board with a blocker it does not hold, a cycle, a key twice or a ticket without a title fails', async () => {
  const boards = [
    [ticket('T1', 'A', ['T9'])],
    [ticket('T1', 'A', ['T2']), ticket('T2', 'B', ['T1'])],
    [ticket('T1', 'A'), ticket('T1', 'B')],
    [ticket('T1', '')],
  ]

  for (const tickets of boards) {
    const { on, summed } = await understood()

    await runOf(await verb(on, 'tickets', { id: summed.id, round: summed.turns.length }))
    const failed = await endTurn(on, { ...BOARD, tickets })

    assert.equal(failed.state, 'failed', JSON.stringify(tickets))
    assert.equal(failed.turns.at(-1)?.error?.source, 'reply')
  }
})

test('Break into tickets needs the run waiting at the Round named', async () => {
  const { on, summed } = await understood()

  assert.equal((await verb(on, 'tickets', { id: summed.id, round: summed.turns.length - 1 })).status, 409)
  assert.equal((await verb(on, 'tickets', { id: 'other', round: summed.turns.length })).status, 404)
})

test('the board is revised through the Side chat', async () => {
  const { on, board } = await boarded()

  await runOf(await tell(on, 'reply', { id: board.id, round: board.turns.length, text: 'Merge T2 into T1.', answers: [] }))
  const revised = await endTurn(on, { ...BOARD, tickets: [ticket('T1', 'Local store and sync'), ticket('T2', 'Offline banner', ['T1'])] })

  assert.equal(revised.state, 'waiting')
  assert.deepEqual(revised.turns.at(-1)?.reply?.tickets?.map(one => one.title), ['Local store and sync', 'Offline banner'])
})

test('Approve gives one turn the exact commands that publish the board, move the Idea to has-tickets and link the tickets', async () => {
  const { on, board } = await boarded()
  const working = await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  const program = on.programs.at(-1)
  const { commands, allowed } = unlocked(program?.argv)
  const file = (key: string) => `${folderOf(on)}/${key}.md`
  const create = (key: string, title: string, blocked: string[] = []) => [
    ['gh', 'issue', 'create', '--title', title, '--body-file', file(key), '--label', 'ready-for-agent', ...blocked],
    ['gh', 'issue', 'create', '--title', title, '--body-file', file(key), ...blocked],
  ]
  // A literal "<" is written "<lt>" in a listed command, and shown as "<".
  const shown = (command: string[]) => command.map(word => word.replaceAll('<lt>', '<'))

  assert.equal(working.turns.at(-1)?.change?.to, 'has-tickets')
  assert.ok(folderOf(on).startsWith(DATA))
  // Each body file holds the body the user saw on the board.
  assert.equal(on.files.get(file('T2')), BOARD.tickets[1]?.body)
  assert.deepEqual(commands.map(shown), [
    ...create('T1', 'Local store'),
    ...create('T2', 'Sync <queue>', ['--blocked-by', '<n>']),
    ...create('T3', 'Offline banner', ['--blocked-by', '<n>']),
    ...create('T4', 'Conflict view', ['--blocked-by', '<n>,<n>']),
    ['gh', 'label', 'list', '--search', 'idea'],
    ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:grooming', '--add-label', 'idea:has-tickets'],
    ['gh', 'issue', 'edit', '42', '--title', 'Offline mode', '--body', 'Score: 3\nLinked: #<n>, #<n>, #<n>, #<n>\n\nWork <offline>.'],
  ])
  assert.match(allowed ?? '', /Skill\(dev-skills:set-idea-status\)/)
  assert.match(program?.input ?? '', /approves the tickets/)
  assert.match(program?.input ?? '', /"Sync <queue>"/)
})

test('the commands Approve unlocks take the numbers the tickets get, and nothing else', async () => {
  const { on, board } = await boarded()

  await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  const { commands } = unlocked(on.programs.at(-1)?.argv)
  const file = `${folderOf(on)}/T2.md`

  assert.ok(isAllowed(commands, ['gh', 'issue', 'create', '--title', 'Sync <queue>', '--body-file', file, '--blocked-by', '101']))
  assert.ok(isAllowed(commands, ['gh', 'issue', 'edit', '42', '--title', 'Offline mode', '--body', 'Score: 3\nLinked: #101, #102, #103, #104\n\nWork <offline>.']))
  assert.ok(!isAllowed(commands, ['gh', 'issue', 'create', '--title', 'Sync <queue>', '--body-file', '/etc/passwd', '--blocked-by', '101']))
  assert.ok(!isAllowed(commands, ['gh', 'issue', 'create', '--title', 'Sync x', '--body-file', file, '--blocked-by', '101']))
  assert.ok(!isAllowed(commands, ['gh', 'issue', 'edit', '42', '--title', 'Offline mode', '--body', 'Score: 3\nLinked: #101\n\nWork <offline>.']))
})

test('an Idea that links a spec gets its tickets as the spec’s sub-issues, and no link of its own', async () => {
  const { on, board } = await boarded(idea({ labels: [{ name: 'idea' }, { name: 'idea:has-spec' }], body: 'Score: 3\nLinked: #50\n\nWork offline.' }))

  await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  const { commands } = unlocked(on.programs.at(-1)?.argv)
  const creates = commands.filter(command => command[2] === 'create')

  assert.equal(creates.length, 8)
  assert.ok(creates.every(command => command[command.indexOf('--parent') + 1] === '50'))
  assert.ok(!commands.some(command => command.includes('--body')))
  assert.ok(commands.some(command => command.join(' ') === 'gh issue edit 42 --remove-label idea:has-spec --add-label idea:has-tickets'))
})

test('once the tickets are published the run ends, and the page is told what GitHub says', async () => {
  const { on, board } = await boarded()

  await runOf(await verb(on, 'create-tickets', { id: board.id, round: board.turns.length }))
  const done = await endTurn(on, { info: 'Published #101 to #104.', isFinished: true, summary: null, questions: [], tickets: null })

  assert.equal(done.state, 'finished')
  assert.equal(done.turns.at(-1)?.written?.error, null)
  // The fake GitHub still says grooming: the page shows that, not what the agent says.
  assert.equal(done.turns.at(-1)?.written?.isAsAccepted, false)
})

test('Approve needs a board, at the Round named', async () => {
  const { on, summed } = await understood()

  assert.equal((await verb(on, 'create-tickets', { id: summed.id, round: summed.turns.length })).status, 409)
})

test('a restarted server shows the same board', async () => {
  const { on } = await boarded()
  const next = await fake({ files: Object.fromEntries(on.files), answers: answers() })
  const resumed = (await read(next)) as SkillRun

  assert.equal(resumed.state, 'waiting')
  assert.deepEqual(resumed.turns.at(-1)?.reply?.tickets?.map(one => one.key), ['T1', 'T2', 'T3', 'T4'])
})
