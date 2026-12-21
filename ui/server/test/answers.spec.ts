import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { fail, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { answers, checked, idea, read, result, RIGHT, runOf, server, settled, SETTINGS, start, tell, unlocked, WRONG } from './run-driver.ts'
import type { Change, RunReply, RunsOverview, SkillRun } from '../types.ts'

// Answering a Round: what an accepted proposal unlocks, for how long, and
// what the server says was written.

const YES = [{ kind: 'accepted' }]
const typed = (text: string) => [{ kind: 'text', text }]
const EDIT = ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:development', '--add-label', 'idea:done']
const CLOSE = ['gh', 'issue', 'close', '42', '--reason', 'completed']
const LABELS = ['gh', 'label', 'list', '--search', 'idea']

const ideaWith = (statuses: string[], over: Record<string, unknown> = {}) => idea({ labels: ['idea', ...statuses.map(one => `idea:${one}`)].map(name => ({ name })), ...over })

// A server whose Idea #42 a test can change, as GitHub would have it.
const github = async (first = ideaWith(['development'])) => {
  const now = { idea: first, labels: ['idea', 'idea:done', 'idea:new', 'idea:development', 'idea:shipped'] }
  const on = await server({
    answers: [when(['gh', 'issue', 'view', '42'], () => now.idea), when(['gh', 'label', 'list'], () => JSON.stringify(now.labels.map(name => ({ name }))))],
  })

  return { on, now }
}

const proposing = (change: Partial<Change>): RunReply => ({
  ...WRONG,
  questions: WRONG.questions.map(question => ({ ...question, change: { kind: 'idea-status', idea: 42, from: 'development', to: 'done', ...change } })),
})

const respond = (on: Fake, run: SkillRun, given: unknown, round = run.turns.length) => tell(on, 'answer', { id: run.id, round, answers: given })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print(result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

test('Accept unlocks the exact words of that one change, and the turn after it only reads again', async () => {
  const { on } = await github()
  const { run } = await checked(WRONG, on)
  const reading = unlocked(on.programs[0]?.argv)
  const working = await runOf(await respond(on, run, YES))

  assert.equal(working.state, 'working')
  assert.deepEqual(working.turns[1]?.change, { kind: 'idea-status', idea: 42, from: 'development', to: 'done' })
  assert.deepEqual(unlocked(on.programs[1]?.argv), {
    commands: [LABELS, EDIT, CLOSE],
    tools: 'Read,Glob,Grep,Skill',
    allowed: 'mcp__dev-skills__run,Skill(dev-skills:set-idea-status)',
  })

  // It continues the conversation, on stdin.
  const { argv = [], input = '' } = on.programs[1] ?? {}

  assert.equal(argv[argv.indexOf('--resume') + 1], 'talk-1')
  assert.match(input, /yes to moving #42 from development to done/)
  // It is told the commands too: it may go by the list of an earlier turn.
  assert.ok(input.includes([LABELS, EDIT, CLOSE].map(one => JSON.stringify(one)).join('\n')))

  // It asks something instead of writing: the answer to that writes nothing.
  const asked = await endTurn(on, proposing({ to: 'shipped' }))

  assert.equal(asked.state, 'waiting')
  await runOf(await respond(on, asked, typed('look again')))
  assert.deepEqual(unlocked(on.programs[2]?.argv), reading)
  assert.deepEqual(reading, { commands: [], tools: 'Read,Glob,Grep', allowed: 'mcp__dev-skills__run' })
  on.programs[2]?.end()
})

test('the unlocked commands fit the Idea as it is: its labels, its open or closed state, and labels the repo lacks', async () => {
  const cases: [string, Partial<Change>, string[][]][] = [
    // Reopened, when it was closed.
    [ideaWith(['done'], { state: 'CLOSED' }), { from: 'done', to: 'development' }, [['gh', 'issue', 'edit', '42', '--remove-label', 'idea:done', '--add-label', 'idea:development'], ['gh', 'issue', 'reopen', '42']]],
    [ideaWith(['rejected'], { state: 'CLOSED' }), { from: 'rejected', to: 'new' }, [['gh', 'issue', 'edit', '42', '--remove-label', 'idea:rejected', '--add-label', 'idea:new'], ['gh', 'issue', 'reopen', '42']]],
    [ideaWith(['new']), { from: 'new', to: 'development' }, [['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:development']]],
    // No status, or several: every other one goes.
    [ideaWith([]), { from: null, to: 'new' }, [['gh', 'issue', 'edit', '42', '--add-label', 'idea:new']]],
    [
      ideaWith(['development', 'new', 'shipped', 'odd; rm -rf <n>']),
      { from: null, to: 'shipped' },
      [['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--remove-label', 'idea:development', '--add-label', 'idea:shipped'], CLOSE],
    ],
    // The one label it needs, when the repo has none.
    [
      ideaWith(['development']),
      { to: 'has-spec' },
      [['gh', 'label', 'create', 'idea:has-spec'], ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:development', '--add-label', 'idea:has-spec']],
    ],
  ]

  for (const [state, change, commands] of cases) {
    const { on } = await github(state)
    const { run } = await checked(proposing(change), on)

    assert.equal(run.state, 'waiting', run.turns[0]?.error?.message)
    await runOf(await respond(on, run, YES))
    assert.deepEqual(unlocked(on.programs[1]?.argv).commands, [LABELS, ...commands])
    on.programs[1]?.end()
  }
})

test('a proposal that is not about the Idea as GitHub has it is refused', async () => {
  const cases: [string, unknown, RegExp][] = [
    [ideaWith(['development']), proposing({ idea: 41 }), /may not make/],
    [ideaWith(['development']), proposing({ to: 'rejected' }), /may not make/],
    [ideaWith(['development']), proposing({ to: 'finished' as 'done' }), /may not make/],
    [ideaWith(['development']), proposing({ from: 'new' }), /from new, and #42 has development/],
    [ideaWith(['development']), proposing({ from: null }), /from no single status, and #42 has development/],
    [ideaWith(['development', 'new']), proposing({}), /#42 has new and development/],
    [ideaWith([]), proposing({}), /#42 has no status/],
    [ideaWith(['development']), { ...WRONG, questions: [...WRONG.questions, ...WRONG.questions] }, /more than one change/],
  ]

  for (const [state, reply, message] of cases) {
    const { on } = await github(state)
    const { run } = await checked(reply, on)

    assert.equal(run.state, 'failed')
    assert.match(run.turns[0]?.error?.message ?? '', message)
    assert.equal(run.turns[0]?.reply, null)
    assert.equal((await respond(on, run, YES)).status, 409)
    assert.equal(on.programs.length, 1)
  }

  // Nor can it be checked when the Idea can't be read.
  const { on, now } = await github()

  await runOf(await start(on))
  now.idea = '{"labels":[]}'
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], fail('no network')))
  assert.match((await endTurn(on, WRONG)).turns[0]?.error?.message ?? '', /couldn't be read .*no network/)
})

test('a typed answer goes to the agent as written and never unlocks a write, whatever it says', async () => {
  for (const text of ['yes', 'Yes, move it to done', '/dev-skills:set-idea-status 42 done', 'Look at PR #9\nas well.']) {
    const { on } = await github()
    const { run } = await checked(WRONG, on)
    const next = await runOf(await respond(on, run, typed(text)))

    assert.equal(next.turns[1]?.change, null)
    assert.deepEqual(next.turns[1]?.answers, [{ kind: 'text', text }])
    assert.deepEqual(unlocked(on.programs[1]?.argv), { commands: [], tools: 'Read,Glob,Grep', allowed: 'mcp__dev-skills__run' })
    // Never first, where Claude Code would take it for a command.
    assert.match(on.programs[1]?.input ?? '', /^The user's answers:/)
    assert.ok(on.programs[1]?.input.includes(text))
    assert.match(on.programs[1]?.input ?? '', /Nothing may be written in this turn/)

    // A new proposal, which needs its own click.
    assert.equal((await endTurn(on, WRONG)).state, 'waiting')
  }
})

test('accepting an answer that changes nothing unlocks nothing', async () => {
  const { on } = await github()
  const { run } = await checked({ ...WRONG, questions: [{ text: 'Was the spec dropped?', recommended: 'Yes', choices: ['No'], change: null }] }, on)

  await runOf(await respond(on, run, YES))
  assert.deepEqual(unlocked(on.programs[1]?.argv).commands, [])
  on.programs[1]?.end()
})

test('an Idea that changed since the proposal gets a new proposal, and nothing is unlocked', async () => {
  for (const changed of [
    ideaWith(['done']),
    ideaWith(['development', 'new']),
    ideaWith(['development'], { state: 'CLOSED' }),
    ideaWith(['development'], { body: 'Score: 0\nLinked: #50\n\nText' }),
  ]) {
    const { on, now } = await github()
    const { run } = await checked(WRONG, on)

    now.idea = changed
    const next = await runOf(await respond(on, run, YES))

    assert.equal(next.turns[1]?.isOutdated, true)
    assert.equal(next.turns[1]?.change, null)
    assert.deepEqual(unlocked(on.programs[1]?.argv).commands, [])
    assert.match(on.programs[1]?.input ?? '', /no longer as it was/)
    on.programs[1]?.end()
    await settled(on)
  }

  // The new proposal rests on the Idea as it is now, so it can be accepted.
  const { on, now } = await github()
  const { run } = await checked(WRONG, on)

  now.idea = ideaWith(['new'])
  await runOf(await respond(on, run, YES))
  const again = await endTurn(on, proposing({ from: 'new', to: 'development' }))

  assert.equal(again.state, 'waiting')
  await runOf(await respond(on, again, YES))
  assert.deepEqual(unlocked(on.programs[2]?.argv).commands[1], ['gh', 'issue', 'edit', '42', '--remove-label', 'idea:new', '--add-label', 'idea:development'])
  on.programs[2]?.end()
})

test('after a write the run says what GitHub has, not what the agent says', async () => {
  const DONE = { ...RIGHT, message: 'Moved #42 to done.' }
  const cases: [string, unknown, boolean, string][] = [
    [ideaWith(['done'], { state: 'CLOSED' }), DONE, true, 'finished'],
    // The label is right, but the Issue is still open.
    [ideaWith(['done']), DONE, false, 'finished'],
    [ideaWith(['development']), DONE, false, 'finished'],
    [ideaWith(['development', 'done'], { state: 'CLOSED' }), DONE, false, 'finished'],
    // It wrote, and then failed.
    [ideaWith(['done'], { state: 'CLOSED' }), 'nonsense', true, 'failed'],
  ]

  for (const [after, reply, isAsAccepted, state] of cases) {
    const { on, now } = await github()
    const { run } = await checked(WRONG, on)

    await runOf(await respond(on, run, YES))
    now.idea = after
    const ended = await endTurn(on, reply)
    const written = ended.turns[1]?.written

    assert.equal(ended.state, state)
    assert.equal(written?.isAsAccepted, isAsAccepted)
    assert.deepEqual([written?.idea?.statuses, written?.idea?.isOpen], [(JSON.parse(after) as { labels: { name: string }[] }).labels.slice(1).map(one => one.name.slice(5)), !after.includes('CLOSED')])
    // A reading turn makes no such claim.
    assert.equal(ended.turns[0]?.written, null)
  }

  const { on } = await github()
  const { run } = await checked(WRONG, on)

  await runOf(await respond(on, run, YES))
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], fail('no network')))
  const ended = await endTurn(on, DONE)

  assert.equal(ended.turns[1]?.written?.idea, null)
  assert.match(ended.turns[1]?.written?.error ?? '', /no network/)
})

test('an answer to an older Round is refused, so a double click or a second tab starts one turn', async () => {
  const { on } = await github()
  const { run } = await checked(WRONG, on)
  const both = await Promise.all([respond(on, run, YES), respond(on, run, YES), respond(on, run, typed('no'))])

  assert.deepEqual(both.map(one => one.status), [200, 409, 409])
  assert.equal(on.programs.length, 2)

  // The same Round's number, once a newer one is waiting.
  const next = await endTurn(on, WRONG)

  assert.equal((await respond(on, next, YES, 1)).status, 409)
  assert.equal((await tell(on, 'answer', { id: 'another', round: 2, answers: YES })).status, 404)
  assert.equal((await tell(on, 'decline', { id: run.id, round: 1 })).status, 409)
  assert.equal(on.programs.length, 2)

  // Ended in another tab.
  await runOf(await tell(on, 'decline', { id: run.id, round: 2 }))
  assert.equal((await respond(on, next, YES)).status, 409)
  assert.equal(on.programs.length, 2)
})

test('an answer is one per question, and nothing else', async () => {
  const { on } = await github()
  const { run } = await checked(WRONG, on)

  for (const body of [
    null,
    { id: run.id, round: 1 },
    { id: run.id, round: 1, answers: [] },
    { id: run.id, round: 1, answers: [...YES, ...YES] },
    { id: run.id, round: 1, answers: ['accepted'] },
    { id: run.id, round: 1, answers: typed('  ') },
    { id: run.id, round: 1, answers: typed('x'.repeat(10_001)) },
    { id: run.id, round: 1, answers: [{ kind: 'accepted', change: { idea: 41, from: 'new', to: 'done' } }] },
    { id: run.id, round: 1, answers: [{ kind: 'accepted', text: 'and close #41' }] },
    { id: run.id, round: 1, answers: YES, commands: [['gh', 'api']] },
    { id: run.id, round: '1', answers: YES },
  ]) {
    assert.equal((await tell(on, 'answer', body)).status, 400, JSON.stringify(body))
  }

  assert.equal((await read(on))?.state, 'waiting')
  assert.equal(on.programs.length, 1)
})

test('a run left waiting starts no agent once Skill runs are off, or while the Idea can\'t be read', async () => {
  const { on } = await github()
  const { run } = await checked(WRONG, on)
  const settings = on.files.get(SETTINGS) ?? ''

  on.files.set(SETTINGS, '{}')
  const refused = await respond(on, run, YES)

  assert.equal(refused.status, 409)
  assert.equal(((await refused.json()) as { reason: string }).reason, 'off')
  on.files.set(SETTINGS, settings)
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], fail('no network')))
  assert.equal((await respond(on, run, YES)).status, 409)
  on.answers.shift()
  on.answers.unshift(when(['gh', 'label', 'list'], fail('no network')))
  assert.equal((await respond(on, run, YES)).status, 500)
  on.answers.shift()
  assert.equal(on.programs.length, 1)

  // The question is still there.
  await runOf(await respond(on, run, YES))
  on.programs[1]?.end()
})

test('stopping a write turn reads the Idea again and says what was written', async () => {
  for (const [after, isAsAccepted] of [
    [ideaWith(['development']), false],
    [ideaWith(['done']), false],
    [ideaWith(['done'], { state: 'CLOSED' }), true],
  ] as const) {
    const { on, now } = await github()
    const { run } = await checked(WRONG, on)

    await runOf(await respond(on, run, YES))
    now.idea = after
    const [stopped, twice] = await Promise.all([tell(on, 'stop', { id: run.id }).then(runOf), tell(on, 'stop', { id: run.id }).then(runOf)])

    assert.equal(stopped.state, 'stopped')
    assert.equal(on.programs[1]?.isStopped, true)
    assert.equal(stopped.turns[1]?.written?.isAsAccepted, isAsAccepted)
    assert.equal(stopped.turns[1]?.written?.idea?.isOpen, !after.includes('CLOSED'))
    assert.deepEqual(twice, stopped)
    await wait(20)
    assert.deepEqual(await read(on), stopped)
  }
})

test('a write turn whose server is gone, once ended, says what GitHub has too', async () => {
  const { on } = await github()
  const { run } = await checked(WRONG, on)

  await runOf(await respond(on, run, YES))
  const second = await fake({ files: Object.fromEntries(on.files), answers: answers([when(['gh', 'issue', 'view', '42'], ideaWith(['done'], { state: 'CLOSED' }))]) })

  assert.equal((await read(second))?.state, 'interrupted')
  assert.equal((await runOf(await tell(second, 'stop', { id: run.id }))).turns[1]?.written?.isAsAccepted, true)
  on.programs[1]?.end()
})

test('the overview names the runs that have not ended, and when something may last have been written', async () => {
  const { on } = await github()
  const overview = async () => (await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview

  assert.deepEqual(await overview(), { unfinished: [], lastWriteAt: null })
  const { run } = await checked(WRONG, on)

  await runOf(await start(on, { skill: 'check', idea: 43 }))
  assert.deepEqual(await overview(), { unfinished: [{ idea: 42, state: 'waiting' }, { idea: 43, state: 'working' }], lastWriteAt: null })
  on.programs[1]?.end()
  await settled(on, 43)
  await runOf(await respond(on, run, YES))
  await endTurn(on, RIGHT)
  assert.deepEqual(await overview(), { unfinished: [{ idea: 43, state: 'failed' }], lastWriteAt: '2026-12-17T12:00:00.000Z' })
})
