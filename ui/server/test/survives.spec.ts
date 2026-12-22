import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test } from 'node:test'

import { DATA, fail, fake, when } from './harness.ts'
import type { Answer, Fake } from './harness.ts'
import { answers, checked, idea, IDEA_LABELS, result, RIGHT, runOf, server, settled, SETTINGS, start, tell, unlocked, WRONG } from './run-driver.ts'
import type { Question, RunRead, RunReply, RunsOverview, SkillRun } from '../types.ts'

// A Skill run after the server stopped, and a turn that is tried again. What
// becomes of the processes is in restart.spec.ts.

const YES = [{ kind: 'accepted' }]
const ideaWith = (status: string, over: Record<string, unknown> = {}) => idea({ labels: [{ name: 'idea' }, { name: `idea:${status}` }], ...over })
const MOVED = ideaWith('done', { state: 'CLOSED' })

// The server that is started next, with the files the last one left. GitHub
// has `now` for #42 by then.
const restart = async (on: Fake, now = ideaWith('development'), over: Answer[] = []) => {
  await on.close()

  return fake({ files: Object.fromEntries(on.files), answers: answers([...over, when(['gh', 'issue', 'view', '42'], now), when(['gh', 'label', 'list'], IDEA_LABELS)]) })
}

const open = async (on: Fake, id = 42) => (await (await on.get(`/_/api/projects/app/ideas/${id}/run`)).json()) as RunRead
const shown = async (on: Fake) => (await open(on)).run as SkillRun
const overview = async (on: Fake) => (await (await on.get('/_/api/projects/app/runs')).json()) as RunsOverview
const retry = async (on: Fake, run: SkillRun) => tell(on, 'retry', { id: run.id, round: run.turns.length })
const accept = async (on: Fake, run: SkillRun) => runOf(await tell(on, 'answer', { id: run.id, round: run.turns.length, answers: YES }))
const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print(result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}
const resumed = (on: Fake) => {
  const { argv = [] } = on.programs.at(-1) ?? {}

  return argv.includes('--resume') ? argv[argv.indexOf('--resume') + 1] : null
}

// A run whose server stops while an accepted change is being written.
const cutWhileWriting = async (now: string, over: Answer[] = []) => {
  const { on, run } = await checked(WRONG)

  await accept(on, run)

  return restart(on, now, over)
}

test('a run that waits for an answer comes back at the same Round, and its answer goes on with the conversation', async () => {
  const { on, run } = await checked(WRONG)
  const next = await restart(on)

  assert.deepEqual(await shown(next), run)
  assert.deepEqual((await overview(next)).unfinished, [{ idea: 42, state: 'waiting', skill: 'check', round: 1, unanswered: 1 }])
  await accept(next, run)
  assert.equal(resumed(next), 'talk-1')
  assert.equal((await endTurn(next, RIGHT)).state, 'finished')
})

test('a stopping server ends the harness, starts nothing more, and saves what was going on', async () => {
  const on = await server()

  await runOf(await start(on))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' })
  await on.close()
  assert.equal(on.programs[0]?.isStopped, true)
  assert.equal((await start(on, { skill: 'check', idea: 43 })).status, 500)
  assert.equal(on.programs.length, 1)
})

test('a turn that was working comes back as interrupted, and Retry runs it again in the same conversation', async () => {
  const on = await server()

  await runOf(await start(on))
  on.programs[0]?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' })
  const next = await restart(on)
  const cut = await shown(next)

  assert.equal(cut.state, 'interrupted')
  assert.equal(next.programs.length, 0)
  const again = await runOf(await retry(next, cut))

  assert.equal(again.id, cut.id)
  assert.equal(again.state, 'working')
  assert.equal(resumed(next), 'talk-1')
  assert.equal(next.programs[0]?.input, '/dev-skills:check-idea 42')
  assert.equal((await endTurn(next, WRONG)).state, 'waiting')
})

test('a turn that was cut off before the conversation had begun starts it on Retry', async () => {
  const on = await server()

  await runOf(await start(on))
  const next = await restart(on)

  await runOf(await retry(next, await shown(next)))
  assert.equal(resumed(next), null)
  next.programs[0]?.end()
})

test('Retry sends an answer again, and a turn that only read still only reads', async () => {
  const { on, run } = await checked(WRONG)

  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'text', text: 'Look at PR #9' }] }))
  const next = await restart(on)

  await runOf(await retry(next, await shown(next)))
  assert.match(next.programs[0]?.input ?? '', /Look at PR #9/)
  assert.match(next.programs[0]?.input ?? '', /Nothing may be written in this turn/)
  assert.deepEqual(unlocked(next.programs[0]?.argv).commands, [])
  next.programs[0]?.end()
})

test('a failed turn can be tried again too', async () => {
  const { on, run } = await checked('nonsense')

  assert.equal(run.state, 'failed')
  await runOf(await retry(on, run))
  assert.equal(resumed(on), 'talk-1')
  const ended = await endTurn(on, RIGHT)

  assert.equal(ended.state, 'finished')
  assert.equal(ended.id, run.id)
})

test('Retry is for the last turn, once: a double click, a second tab and any other state are refused', async () => {
  const { on, run } = await checked('nonsense')
  const both = await Promise.all([retry(on, run), retry(on, run)])

  assert.deepEqual(both.map(one => one.status), [200, 409])
  assert.equal(on.programs.length, 2)
  const waiting = await endTurn(on, WRONG)

  assert.equal((await retry(on, waiting)).status, 409)
  assert.equal((await tell(on, 'retry', { id: 'another', round: 2 })).status, 404)
  assert.equal((await tell(on, 'retry', null)).status, 404)
  assert.equal(on.programs.length, 2)
})

test('Retry starts nothing once Skill runs are off, or while the Idea can\'t be read', async () => {
  const { on, run } = await checked('nonsense')
  const settings = on.files.get(SETTINGS) ?? ''

  on.files.set(SETTINGS, '{}')
  assert.equal(((await (await retry(on, run)).json()) as { reason: string }).reason, 'off')
  on.files.set(SETTINGS, settings)
  on.answers.unshift(when(['gh', 'issue', 'view', '42'], fail('no network')))
  assert.match(((await (await retry(on, run)).json()) as { error: string }).error, /no network/)
  assert.equal(on.programs.length, 1)
  assert.equal((await shown(on)).state, 'failed')
})

// ------------------------------------------------------- an interrupted write

test('a write that was cut off comes back with what GitHub has, before anything is clicked', async () => {
  for (const [now, isAsAccepted] of [
    [ideaWith('development'), false],
    [ideaWith('done'), false],
    [MOVED, true],
  ] as const) {
    const next = await cutWhileWriting(now)
    const cut = await shown(next)

    assert.equal(cut.state, 'interrupted')
    assert.equal(cut.turns[1]?.written?.isAsAccepted, isAsAccepted)
    assert.equal(cut.turns[1]?.written?.idea?.isOpen, !now.includes('CLOSED'))
    assert.equal(next.programs.length, 0)
    // The project is read again for it.
    assert.notEqual((await overview(next)).lastWriteAt, null)
    assert.deepEqual(await shown(next), cut)
  }
})

test("while GitHub can't be read the page says so, and looks again the next time", async () => {
  const next = await cutWhileWriting(MOVED, [when(['gh', 'issue', 'view', '42'], fail('no network'))])

  assert.match((await shown(next)).turns[1]?.written?.error ?? '', /no network/)
  next.answers.shift()
  assert.equal((await shown(next)).turns[1]?.written?.isAsAccepted, true)
})

test('Retry of a write that was cut off asks the proposal again, and only a new click writes', async () => {
  const next = await cutWhileWriting(ideaWith('development'))
  const asked = await runOf(await retry(next, await shown(next)))

  assert.equal(asked.state, 'waiting')
  assert.equal(next.programs.length, 0)
  assert.deepEqual(asked.turns.at(-1)?.reply, WRONG)
  // The click before the restart can't be sent again.
  assert.equal((await tell(next, 'answer', { id: asked.id, round: 1, answers: YES })).status, 409)
  assert.equal(next.programs.length, 0)

  await accept(next, asked)
  assert.equal(resumed(next), 'talk-1')
  assert.equal(unlocked(next.programs[0]?.argv).commands.length, 3)

  // Cut off again, and declined.
  const third = await restart(next)
  const again = await runOf(await retry(third, await shown(third)))

  assert.deepEqual(again.turns.at(-1)?.reply, WRONG)
  assert.equal((await runOf(await tell(third, 'decline', { id: again.id, round: again.turns.length }))).state, 'declined')
  assert.equal(third.programs.length, 0)
})

test('Retry of a write that had been made already finishes the run', async () => {
  const next = await cutWhileWriting(MOVED)
  const run = await runOf(await retry(next, await shown(next)))

  assert.equal(run.state, 'finished')
  assert.notEqual(run.endedAt, null)
  assert.equal(next.programs.length, 0)
})

test('Retry of a write on an Idea that is no longer as it was only reads, for a new proposal', async () => {
  // Written in part, and changed by someone else.
  for (const now of [ideaWith('done'), ideaWith('new')]) {
    const next = await cutWhileWriting(now)
    const run = await runOf(await retry(next, await shown(next)))

    assert.equal(run.state, 'working')
    assert.equal(run.turns.at(-1)?.change, null)
    assert.equal(run.turns.at(-1)?.isOutdated, true)
    assert.deepEqual(unlocked(next.programs[0]?.argv).commands, [])
    assert.match(next.programs[0]?.input ?? '', /no longer as it was/)
    next.programs[0]?.end()
    await settled(next)
  }
})

test('a write turn that failed is never repeated by Retry either', async () => {
  const { on, run } = await checked(WRONG)

  await accept(on, run)
  on.programs[1]?.end({ code: 1, stderr: 'usage limit' })
  const failed = await settled(on)

  assert.equal(failed.state, 'failed')
  assert.equal((await runOf(await retry(on, failed))).state, 'waiting')
  assert.equal(on.programs.length, 2)
})

test('an interrupted write can be ended, and says what GitHub has', async () => {
  const next = await cutWhileWriting(MOVED)
  const { id } = await shown(next)
  const ended = await runOf(await tell(next, 'stop', { id }))

  assert.equal(ended.state, 'stopped')
  assert.equal(ended.turns[1]?.written?.isAsAccepted, true)
})

// ---------------------------------------------------------------- idle

test('the idle shutdown waits for a working run, and not for one that waits for an answer', async () => {
  const on = await server()

  await runOf(await start(on))
  on.pass(45)
  assert.equal(on.idleMinutes(), 0)
  // From when it ended, not from the last request.
  on.programs[0]?.print(result(WRONG))
  on.programs[0]?.end()
  await wait(20)
  on.pass(29)
  assert.equal(on.idleMinutes(), 29)
  on.pass(2)
  assert.equal(on.idleMinutes(), 31)
  assert.equal(await on.isIdleTooLong(), false)
  on.pass(24 * 60)
  assert.equal(await on.isIdleTooLong(), true)
  assert.equal((await shown(await restart(on))).state, 'waiting')
})

// ---------------------------------------------------------------- what is kept

const savedRuns = (on: Fake) => [...on.files.keys()].filter(path => path.startsWith(`${DATA}/skill-runs/`))

test('an Idea keeps its unfinished run, or else only its latest ended one', async () => {
  const { on } = await checked(RIGHT)
  const second = (await checked(RIGHT, on)).run
  const other = await runOf(await start(on, { skill: 'check', idea: 43 }))

  assert.equal(savedRuns(on).length, 2)
  const next = await restart(on)

  assert.equal((await shown(next)).id, second.id)
  assert.equal((await open(next, 43)).run?.id, other.id)
  assert.deepEqual((await overview(next)).unfinished, [{ idea: 43, state: 'interrupted', skill: 'check', round: 1, unanswered: 0 }])
})

test("a saved run that can't be read is reported, and the project and the other runs still load", async () => {
  const { on, run } = await checked(WRONG)
  const [path = ''] = savedRuns(on)
  const text = on.files.get(path) ?? ''
  const [turn] = run.turns
  const saved = (over: unknown) => JSON.stringify({ version: 1, run: Object.assign({}, run, over) })
  const withReply = (over: Partial<Record<keyof RunReply, unknown>>) => saved({ turns: [{ ...turn, reply: { ...WRONG, ...over } }] })

  await runOf(await start(on, { skill: 'check', idea: 43 }))
  const files = Object.fromEntries((await restart(on)).files)

  for (const damaged of [
    '',
    text.slice(0, text.length / 2),
    'null',
    '{}',
    JSON.stringify({ version: 2, run }),
    saved({ state: 'dreaming' }),
    saved({ idea: 41 }),
    saved({ skill: 'implement' }),
    saved({ harness: 'other' }),
    saved({ turns: null }),
    saved({ turns: [] }),
    saved({ turns: [{ ...turn, steps: null }] }),
    saved({ turns: [{ ...turn, before: null }] }),
    withReply({ questions: null }),
    withReply({ questions: [{ ...WRONG.questions[0], change: { kind: 'idea-status', idea: 41, from: 'new', to: 'done' } }] }),
    withReply({ questions: [{ ...WRONG.questions[0], change: { kind: 'idea-status', idea: 42, from: 'new', to: 'done --repo x/y' } }] }),
  ]) {
    const next = await fake({ files: { ...files, [path]: damaged }, answers: answers() })
    const found = await open(next)

    assert.equal(found.run, null, damaged)
    assert.match(found.problem ?? '', /#42 .*can't be read/)
    assert.deepEqual(await overview(next), { unfinished: [{ idea: 43, state: 'interrupted', skill: 'check', round: 1, unanswered: 0 }], damaged: [42], lastWriteAt: null })
    assert.equal((await next.get('/_/api/projects/app')).status, 200)
    // It is left alone until a new check replaces it.
    assert.equal(next.files.get(path), damaged)
    await runOf(await start(next))
    assert.deepEqual((await overview(next)).damaged, [])
    next.programs[0]?.end()
  }

  // No saved run is no problem.
  assert.deepEqual(await open(await server()), { run: null, problem: null })
})

// ------------------------------------------------- a Round of many questions

const ask = (text: string, change: Question['change'] = null): Question => ({ text, recommended: 'Yes', choices: ['No'], change })
const ROUND: RunReply = {
  message: 'Two questions.',
  evidence: [],
  isFinished: false,
  questions: [ask('Offline first?'), ask('Move #42 to done?', { kind: 'idea-status', idea: 42, from: 'development', to: 'done' })],
}
const DRAFTS = [{ kind: 'choice', choice: 0 }, null]

test('answers drafted on a Round survive a restart', async () => {
  const { on, run } = await checked(ROUND)

  assert.equal((await tell(on, 'draft', { id: run.id, round: 1, answers: DRAFTS })).status, 200)
  const next = await restart(on)

  assert.deepEqual((await shown(next)).turns[0]?.drafts, DRAFTS)
})

test('a reply without finishing that was cut off is sent again on Retry, and the Round it left open comes back with its drafts', async () => {
  const { on, run } = await checked(ROUND)

  await runOf(await tell(on, 'reply', { id: run.id, round: 1, text: 'Why offline?', answers: DRAFTS }))
  const next = await restart(on)
  const cut = await shown(next)

  assert.equal(cut.state, 'interrupted')
  const again = await runOf(await retry(next, cut))

  assert.deepEqual(again.turns.at(-1)?.aside, { text: 'Why offline?', round: 1 })
  assert.equal(resumed(next), 'talk-1')
  assert.match(next.programs[0]?.input ?? '', /Why offline\?/)
  assert.deepEqual(unlocked(next.programs[0]?.argv).commands, [])
  // It answers, and asks nothing new: the open Round is asked again.
  const waiting = await endTurn(next, { message: 'Because trains.', evidence: [], isFinished: false, questions: [] })

  assert.equal(waiting.state, 'waiting')
  assert.deepEqual(waiting.turns.at(-1)?.reply?.questions, ROUND.questions)
  assert.deepEqual(waiting.turns.at(-1)?.drafts, DRAFTS)
})

test('a Round whose write was cut off is asked again with its other answers kept, and the yes to the change left out', async () => {
  const { on, run } = await checked(ROUND)

  await runOf(await tell(on, 'answer', { id: run.id, round: 1, answers: [{ kind: 'text', text: 'Yes, offline' }, { kind: 'accepted' }] }))
  const next = await restart(on)
  const asked = await runOf(await retry(next, await shown(next)))

  assert.equal(asked.state, 'waiting')
  assert.deepEqual(asked.turns.at(-1)?.reply, ROUND)
  assert.deepEqual(asked.turns.at(-1)?.drafts, [{ kind: 'text', text: 'Yes, offline' }, null])
  assert.equal(next.programs.length, 0)
})
