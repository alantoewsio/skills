// Merge PR (Idea #8, ticket #86): from the UAT stage the Build's pull
// request is merged only when its checks pass, only at the commit they ran
// on, by the first merge method the repo allows; then its branch and worktree go and the Idea moves to `done`.
// Failing checks are shown, and can go back to Build. Nothing real is
// merged: `gh` and `git` are the fake runner.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { when } from './harness.ts'
import type { Answer, Fake } from './harness.ts'
import { idea, read, result, runOf, server, settled, start } from './run-driver.ts'
import type { PrCheck, SkillRun } from '../types.ts'

const PR_URL = 'https://github.com/acme/app/pull/90'
const DONE = { message: 'Built, and pull request #90 is open.', evidence: [], isFinished: true, questions: [] }
const UAT = idea({ labels: [{ name: 'idea' }, { name: 'idea:uat' }] })

const check = (name: string, bucket: string): PrCheck & { state: string } => ({ name, bucket, state: bucket === 'pass' ? 'SUCCESS' : bucket === 'fail' ? 'FAILURE' : 'PENDING', link: `https://github.com/acme/app/actions/runs/${name}` })
const PASSING = JSON.stringify([check('test', 'pass'), check('lint', 'pass'), check('docs', 'skipping')])
const FAILING = JSON.stringify([check('test', 'fail'), check('lint', 'pass')])
const PENDING = JSON.stringify([check('test', 'pending'), check('lint', 'pass')])
const REPO = JSON.stringify({ viewerDefaultMergeMethod: 'SQUASH', mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false })

const HEAD = '5f3c2a9e0d1b4c6a8e7f9d2b1a3c5e7f9b0d2c4a'
const checksAre = (stdout: string, code = 0): Answer => when(['gh', 'pr', 'checks', '90'], { code, stdout, stderr: '' })

// A finished Build whose pull request #90 is open, with the Idea in `uat`.
const built = async (answers: Answer[] = []) => {
  const on = await server({
    answers: [
      ...answers,
      when(['gh', 'issue', 'view', '42'], UAT),
      when(['git', 'branch', '--show-current'], 'build/idea-42\n'),
      when(['gh', 'pr', 'list', '--head', 'build/idea-42'], JSON.stringify([{ number: 90, url: PR_URL }])),
      when(['gh', 'repo', 'view'], REPO),
      when(['gh', 'pr', 'view', '90'], JSON.stringify({ headRefOid: HEAD })),
    ],
  })
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  on.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(DONE))
  on.programs.at(-1)?.end()
  const done = await settled(on)

  assert.deepEqual(done.pr, { number: 90, url: PR_URL })

  return { on, run: done, worktree: run.worktree?.path ?? '' }
}

const merge = (on: Fake, run: SkillRun) => on.post('/_/api/projects/app/ideas/42/run/merge', { id: run.id })
const sendChecks = (on: Fake, run: SkillRun) => on.post('/_/api/projects/app/ideas/42/run/send-checks', { id: run.id, isBillingAccepted: false })
const ranAt = (on: Fake, words: string[]) => on.ran.findIndex(({ argv }) => String(argv.slice(0, words.length)) === String(words))

test('with passing checks, Merge PR merges at the commit they ran on, by the first method the repo allows, then deletes the branch and worktree and moves the Idea to done', async () => {
  const { on, run, worktree } = await built([checksAre(PASSING)])
  const res = await merge(on, run)

  assert.equal(res.status, 200)
  const merged = ((await res.json()) as { run: SkillRun }).run

  const merging = ranAt(on, ['gh', 'pr', 'merge', '90'])

  assert.ok(merging > ranAt(on, ['gh', 'pr', 'checks', '90']))
  // The head is read before the checks, so a push after them merges nothing.
  assert.ok(ranAt(on, ['gh', 'pr', 'view', '90']) < ranAt(on, ['gh', 'pr', 'checks', '90']))
  // The repo allows a merge commit: what the viewer used last (squash) does not count.
  assert.deepEqual(on.ran[merging]?.argv, ['gh', 'pr', 'merge', '90', '--repo', 'acme/app', '--merge', '--match-head-commit', HEAD])
  // Never past a required check, and never left to merge later.
  assert.ok(!on.ran.some(({ argv }) => argv.includes('--admin') || argv.includes('--auto')))

  const removing = on.ran.findIndex(({ argv }) => String(argv.slice(0, 3)) === 'git,worktree,remove')

  assert.ok(removing > merging)
  assert.equal(on.ran[removing]?.argv.at(-1)?.replaceAll('\\', '/'), worktree)
  assert.equal(on.ran[removing]?.cwd, '/repo/app')
  assert.ok(ranAt(on, ['git', 'branch', '-D', 'build/idea-42']) > removing)
  assert.ok(ranAt(on, ['git', 'push', 'origin', '--delete', 'build/idea-42']) > merging)
  assert.ok(on.ran.some(({ argv }) => String(argv) === String(['gh', 'issue', 'edit', '42', '--remove-label', 'idea:uat', '--add-label', 'idea:done'])))
  assert.ok(on.ran.some(({ argv }) => String(argv) === String(['gh', 'issue', 'close', '42', '--reason', 'completed'])))
  assert.equal(merged.pr?.mergedAt, '2026-12-17T12:00:00.000Z')
  assert.deepEqual((await read(on))?.pr, merged.pr)
  // Its worktree is gone, so there is nothing left to launch.
  assert.equal((await (await on.get('/_/api/projects/app/ideas/42/launch')).json() as { config: unknown }).config, null)
  assert.equal((await on.post('/_/api/projects/app/ideas/42/launch', { id: run.id })).status, 409)
})

test('the merge method is the first the repo allows, merge commit, then squash, then rebase', async () => {
  for (const [allowed, flag] of [
    [{ mergeCommitAllowed: false, squashMergeAllowed: false, rebaseMergeAllowed: true }, '--rebase'],
    [{ mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true }, '--squash'],
  ] as const) {
    const { on, run } = await built([checksAre(PASSING), when(['gh', 'repo', 'view'], JSON.stringify({ viewerDefaultMergeMethod: 'MERGE', ...allowed }))])

    assert.equal((await merge(on, run)).status, 200)
    assert.deepEqual(on.ran[ranAt(on, ['gh', 'pr', 'merge', '90'])]?.argv, ['gh', 'pr', 'merge', '90', '--repo', 'acme/app', flag, '--match-head-commit', HEAD])
  }
})

test("when the pull request's head commit can't be read, Merge PR merges nothing", async () => {
  const { on, run } = await built([checksAre(PASSING), when(['gh', 'pr', 'view', '90'], { code: 1, stdout: '', stderr: 'HTTP 502' })])
  const res = await merge(on, run)

  assert.equal(res.status, 409)
  assert.equal(((await res.json()) as { reason: string }).reason, 'merge')
  assert.equal(ranAt(on, ['gh', 'pr', 'merge']), -1)
})

test('with failing checks, Merge PR merges nothing and shows the checks', async () => {
  const { on, run } = await built([checksAre(FAILING, 1)])
  const res = await merge(on, run)

  assert.equal(res.status, 409)
  const body = (await res.json()) as { reason: string; checks: PrCheck[] }

  assert.equal(body.reason, 'checks')
  assert.deepEqual(body.checks, [
    { name: 'test', bucket: 'fail', link: 'https://github.com/acme/app/actions/runs/test' },
    { name: 'lint', bucket: 'pass', link: 'https://github.com/acme/app/actions/runs/lint' },
  ])
  assert.equal(ranAt(on, ['gh', 'pr', 'merge']), -1)
  assert.equal(ranAt(on, ['git', 'worktree', 'remove']), -1)
  assert.equal((await read(on))?.pr?.mergedAt, undefined)
})

test('with checks still running, Merge PR waits for them', async () => {
  const { on, run } = await built([checksAre(PENDING, 8)])
  const res = await merge(on, run)

  assert.equal(res.status, 409)
  assert.equal(((await res.json()) as { reason: string }).reason, 'pending')
  assert.equal(ranAt(on, ['gh', 'pr', 'merge']), -1)
})

test('a merge GitHub refuses leaves the branch, the worktree and the status as they are', async () => {
  const { on, run } = await built([checksAre(PASSING), when(['gh', 'pr', 'merge'], { code: 1, stdout: '', stderr: 'Pull request is not mergeable: the base branch policy prohibits the merge.' })])
  const res = await merge(on, run)

  assert.equal(res.status, 409)
  const body = (await res.json()) as { reason: string; error: string }

  assert.equal(body.reason, 'merge')
  assert.match(body.error, /base branch policy/)
  assert.equal(ranAt(on, ['git', 'worktree', 'remove']), -1)
  assert.equal(ranAt(on, ['git', 'push']), -1)
  assert.ok(!on.ran.some(({ argv }) => argv[1] === 'issue' && argv.includes('idea:done')))
})

test('a Build with no open pull request, or one merged already, has nothing to merge', async () => {
  const on = await server()
  const run = await runOf(await start(on, { skill: 'build', idea: 42 }))

  // Still working, and no pull request.
  assert.equal((await merge(on, run)).status, 409)

  const { on: other, run: built_ } = await built([checksAre(PASSING)])

  assert.equal((await merge(other, built_)).status, 200)
  const count = other.ran.length

  assert.equal((await merge(other, built_)).status, 409)
  assert.equal(other.ran.slice(count).filter(({ argv }) => argv[2] === 'merge').length, 0)
})

test('Send checks to Build goes on in the Build conversation with the failing checks, in its worktree', async () => {
  const { on, run, worktree } = await built([checksAre(FAILING, 1)])
  const count = on.programs.length
  const res = await sendChecks(on, run)

  assert.equal(res.status, 200)
  const sent = ((await res.json()) as { run: SkillRun }).run
  const program = on.programs[count]

  assert.equal(sent.state, 'working')
  assert.equal(sent.id, run.id)
  assert.equal(program?.cwd, worktree)
  assert.equal(program?.argv[program.argv.indexOf('--resume') + 1], 'talk-1')
  const text = (JSON.parse(program?.input.trim() ?? '{}') as { message: { content: string } }).message.content

  assert.match(text, /#90/)
  assert.match(text, /test/)
  assert.match(text, /actions\/runs\/test/)
  assert.doesNotMatch(text, /lint/)
  // The turn counts under Build.
  assert.equal(sent.turns.at(-1)?.step, 'fix-checks')
})

test('with no failing check, there is nothing to send to Build', async () => {
  const { on, run } = await built([checksAre(PASSING)])
  const count = on.programs.length

  assert.equal((await sendChecks(on, run)).status, 409)
  assert.equal(on.programs.length, count)
})
