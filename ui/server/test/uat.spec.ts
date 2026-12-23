// UAT (Idea #8, ticket #85): with the Idea in `uat`, Generate test plan runs
// /to-uat-plan-idea in the Build conversation, the plan is read from the one
// pull request comment it publishes, each Pass or Fail edits that comment,
// and Send failures to Build sends the failed steps back as a revise.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { when } from './harness.ts'
import type { Fake } from './harness.ts'
import { idea, read, result, runOf, server, settled, start } from './run-driver.ts'
import type { UatRead } from '../types.ts'

const PR_URL = 'https://github.com/acme/app/pull/90'
const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const PLANNED = { message: 'The UAT plan is on pull request #90: 3 steps.', evidence: [], isFinished: true, questions: [] }
const COMMENTS = 'repos/acme/app/issues/90/comments'
const COMMENT = 'repos/acme/app/issues/comments/777'

const PLAN = [
  '## UAT plan',
  '',
  '`build/idea-42` against `main` at `a1b2c3d`. Requirements: #65.',
  '',
  '### Setup',
  '',
  '- Run `npm run dev`',
  '',
  '### Offline banner',
  '',
  '- [x] **1. Turn the network off**',
  '  Expected: a banner says you are offline',
  '  Checks: #65 story 3',
  '  Result:',
  '- [ ] **2. Edit a note offline**',
  '  Expected: the edit is kept',
  '  Checks: #65 story 4',
  '  Result: the edit was lost on reload',
  '',
  '### Sync',
  '',
  '- [ ] **3. Turn the network on**',
  '  Expected: the edit syncs within a minute',
  '  Checks: #65 story 5',
  '  Result:',
  '',
  '### Covered by automated tests',
  '',
  '- Queueing edits while offline: `src/queue.test.ts`',
  '',
].join('\n')

// The comments of pull request #90, as `gh api --jq` prints them: one per
// line, the last with id 777.
const comments = (...bodies: string[]) =>
  bodies.map((body, at) => JSON.stringify({ id: 777 - (bodies.length - 1 - at), html_url: `${PR_URL}#issuecomment-${777 - (bodies.length - 1 - at)}`, body })).join('\n')

const IN_UAT = idea({ labels: [{ name: 'idea' }, { name: 'idea:uat' }] })

const endTurn = async (on: Fake, reply: unknown) => {
  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-build' }, result(reply))
  on.programs.at(-1)?.end()

  return settled(on)
}

// A finished Build with pull request #90 open, and the Idea in uat.
const built = async (more: Parameters<typeof when>[] = []) => {
  const on = await server({
    answers: [
      ...more.map(([prefix, output]) => when(prefix, output)),
      when(['gh', 'issue', 'view', '42'], IN_UAT),
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
    ],
  })

  await runOf(await start(on, { skill: 'build', idea: 42 }))
  const run = await endTurn(on, DONE)

  return { on, run }
}

const uat = async (on: Fake) => (await (await on.get('/_/api/projects/app/ideas/42/run/uat')).json()) as UatRead
const step = (on: Fake, verb: string, body: unknown) => on.post(`/_/api/projects/app/ideas/42/run/${verb}`, body)
const messageOf = (input: string) => (JSON.parse(input.trim()) as { message: { content: string } }).message.content

// GitHub's copy of the comment, edited by PATCH from the --input file.
const github = (first: string) => {
  const kept = { body: first, on: null as Fake | null }
  const answers: Parameters<typeof when>[] = [
    [['gh', 'api', COMMENTS], () => comments(kept.body)],
    [
      ['gh', 'api', COMMENT],
      argv => {
        if (argv.includes('PATCH')) {
          kept.body = (JSON.parse(kept.on?.files.get(argv[argv.indexOf('--input') + 1] ?? '') ?? '{}') as { body: string }).body
        }

        return JSON.stringify({ id: 777, html_url: `${PR_URL}#issuecomment-777`, body: kept.body })
      },
    ],
  ]

  return { kept, answers }
}

test('Generate test plan runs to-uat-plan-idea in the Build conversation, and its tokens count under UAT', async () => {
  const { on, run } = await built()
  const going = await runOf(await step(on, 'uat-plan', { id: run.id, round: run.turns.length }))
  const program = on.programs.at(-1)

  assert.equal(going.state, 'working')
  assert.equal(going.turns.at(-1)?.step, 'uat-plan')
  assert.equal(going.turns.at(-1)?.stage, 'uat')
  assert.equal(messageOf(program?.input ?? ''), '/dev-skills:to-uat-plan-idea 42')
  // The Build's own conversation, in its worktree.
  assert.equal(program?.argv[program.argv.indexOf('--resume') + 1], 'talk-build')
  assert.equal(program?.cwd, run.worktree?.path)

  const done = await endTurn(on, PLANNED)

  assert.equal(done.state, 'finished')
  assert.equal(done.turns.at(-1)?.reply?.message, PLANNED.message)
})

test('a test plan is asked only of a Build with its pull request open, at the turn on screen', async () => {
  const { on, run } = await built()

  assert.equal((await step(on, 'uat-plan', { id: run.id, round: run.turns.length + 1 })).status, 409)
  assert.equal((await step(on, 'uat-plan', { id: run.id, round: run.turns.length, skill: 'rm' })).status, 400)

  const bare = await server()
  const unbuilt = await runOf(await start(bare, { skill: 'build', idea: 42 }))
  const ended = await endTurn(bare, DONE)

  assert.equal(ended.pr ?? null, null)
  assert.equal((await step(bare, 'uat-plan', { id: unbuilt.id, round: ended.turns.length })).status, 409)
})

test('the plan is read from the pull request comment that opens with ## UAT plan', async () => {
  const { on } = await built([[['gh', 'api', COMMENTS], comments('Looks good to me', PLAN)]])
  const { plan, error } = await uat(on)

  assert.equal(error, null)
  assert.equal(plan?.comment, 777)
  assert.equal(plan?.url, `${PR_URL}#issuecomment-777`)
  assert.deepEqual(
    plan?.steps.map(({ n, area, action, expected, checks, result, note }) => ({ n, area, action, expected, checks, result, note })),
    [
      { n: 1, area: 'Offline banner', action: 'Turn the network off', expected: 'a banner says you are offline', checks: '#65 story 3', result: 'pass', note: '' },
      { n: 2, area: 'Offline banner', action: 'Edit a note offline', expected: 'the edit is kept', checks: '#65 story 4', result: 'fail', note: 'the edit was lost on reload' },
      { n: 3, area: 'Sync', action: 'Turn the network on', expected: 'the edit syncs within a minute', checks: '#65 story 5', result: null, note: '' },
    ],
  )
  assert.deepEqual(plan?.covered, ['Queueing edits while offline: `src/queue.test.ts`'])
})

test('with no plan comment yet, there is no plan', async () => {
  const { on } = await built([[['gh', 'api', COMMENTS], comments('Looks good to me')]])

  assert.deepEqual(await uat(on), { plan: null, error: null })
})

test('a plan that cannot be read says why', async () => {
  const { on } = await built([[['gh', 'api', COMMENTS], { code: 1, stdout: '', stderr: 'HTTP 502' }]])
  const found = await uat(on)

  assert.equal(found.plan, null)
  assert.match(found.error ?? '', /HTTP 502/)
})

test('Pass and Fail edit the step in the pull request comment, and nothing else of it', async () => {
  const comment = github(PLAN)
  const { on, run } = await built(comment.answers)

  comment.kept.on = on
  const failed = await step(on, 'uat-step', { id: run.id, step: 3, result: 'fail', note: 'It synced\nafter five minutes' })

  assert.equal(failed.status, 200)
  assert.equal(((await failed.json()) as UatRead).plan?.steps[2]?.note, 'It synced after five minutes')
  assert.equal(comment.kept.body, PLAN.replace('  Checks: #65 story 5\n  Result:', '  Checks: #65 story 5\n  Result: It synced after five minutes'))

  assert.equal((await step(on, 'uat-step', { id: run.id, step: 2, result: 'pass', note: '' })).status, 200)
  assert.equal((await step(on, 'uat-step', { id: run.id, step: 1, result: null, note: '' })).status, 200)
  const { plan } = await uat(on)

  assert.deepEqual(plan?.steps.map(one => one.result), [null, 'pass', 'fail'])
  assert.match(comment.kept.body, /- \[ \] \*\*1\. Turn the network off\*\*/)
  assert.match(comment.kept.body, /- \[x\] \*\*2\. Edit a note offline\*\*\n {2}Expected: the edit is kept\n {2}Checks: #65 story 4\n {2}Result:\n/)
  assert.ok(comment.kept.body.endsWith('- Queueing edits while offline: `src/queue.test.ts`\n'))
})

test('a Fail with no note still reads as failed, and a step that is not in the plan is refused', async () => {
  const comment = github(PLAN)
  const { on, run } = await built(comment.answers)

  comment.kept.on = on
  assert.equal((await step(on, 'uat-step', { id: run.id, step: 3, result: 'fail', note: '  ' })).status, 200)
  assert.equal((await uat(on)).plan?.steps[2]?.result, 'fail')
  assert.equal((await step(on, 'uat-step', { id: run.id, step: 9, result: 'pass', note: '' })).status, 409)
  assert.equal((await step(on, 'uat-step', { id: run.id, step: 1, result: 'maybe', note: '' })).status, 400)
  assert.equal((await step(on, 'uat-step', { id: run.id, step: 1, result: 'pass', note: '', body: 'x' })).status, 400)
})

test('Send failures to Build sends the failed steps back as a revise and moves the Idea from uat to development', async () => {
  const { on, run } = await built([[['gh', 'api', COMMENTS], comments(PLAN)]])
  const sent = await runOf(await step(on, 'uat-failures', { id: run.id, round: run.turns.length }))
  const text = messageOf(on.programs.at(-1)?.input ?? '')

  assert.equal(sent.state, 'working')
  assert.equal(sent.turns.at(-1)?.step, 'uat-failures')
  assert.equal(sent.turns.at(-1)?.stage, 'build')
  assert.ok(on.ran.some(({ argv }) => String(argv) === String(['gh', 'issue', 'edit', '42', '--remove-label', 'idea:uat', '--add-label', 'idea:development'])))
  assert.match(text, /2\. Edit a note offline/)
  assert.match(text, /Expected: the edit is kept/)
  assert.match(text, /the edit was lost on reload/)
  assert.doesNotMatch(text, /Turn the network (off|on)/)
  assert.match(text, /pull request #90/)
})

test('with no failed step, nothing is sent back', async () => {
  const { on, run } = await built([[['gh', 'api', COMMENTS], comments(PLAN.replace('Result: the edit was lost on reload', 'Result:'))]])
  const answer = await step(on, 'uat-failures', { id: run.id, round: run.turns.length })

  assert.equal(answer.status, 409)
  assert.match(((await answer.json()) as { error: string }).error, /No step has failed/)
  assert.equal((await read(on))?.state, 'finished')
  assert.equal(on.programs.length, 1)
  assert.ok(!on.ran.some(({ argv }) => argv[1] === 'issue' && argv[2] === 'edit' && argv.includes('idea:development')))
})

test('a revise that failed goes on as the same revise when retried', async () => {
  const { on, run } = await built([[['gh', 'api', COMMENTS], comments(PLAN)]])

  await runOf(await step(on, 'uat-failures', { id: run.id, round: run.turns.length }))
  on.programs.at(-1)?.end({ code: 1, stderr: 'crashed' })
  const failed = await settled(on)

  assert.equal(failed.state, 'failed')
  await runOf(await step(on, 'retry', { id: run.id, round: failed.turns.length }))
  assert.match(messageOf(on.programs.at(-1)?.input ?? ''), /2\. Edit a note offline/)
})
