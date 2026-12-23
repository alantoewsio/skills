import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fake, when } from './harness.ts'
import { issue, pr, projectFiles, repo } from './fixture.ts'
import type { Repo } from './fixture.ts'
import type { Project, Track } from '../types.ts'

const load = async (state: Repo, extra: Parameters<typeof fake>[0] = {}) => {
  const server = await fake({ files: projectFiles(), ...extra, answers: [...(extra.answers ?? []), ...repo(state)] })

  return (await (await server.get('/_/api/projects/app')).json()) as Project
}

const states = (track: Track | undefined) => track?.steps.map(step => `${step.label}:${step.state}`).join(' ')

test("an Issue's PR: closing references or a mention in title, body or branch; merged beats open beats closed", async () => {
  const project = await load({
    issues: [issue({ number: 10 }), issue({ number: 11 }), issue({ number: 12 }), issue({ number: 13 })],
    prs: [
      pr({ number: 1, state: 'CLOSED', body: 'For #10.' }),
      pr({ number: 2, state: 'OPEN', title: 'Work on #10' }),
      pr({ number: 3, state: 'MERGED', mergedAt: '2026-12-12T00:00:00Z', headRefName: 'fix-10-login' }),
      pr({ number: 4, state: 'OPEN', closingIssuesReferences: [{ number: 11 }] }),
      pr({ number: 5, state: 'OPEN', body: 'See #120 and #1300' }),
    ],
  })
  const prOf = (n: number) => project.issues.find(one => one.number === n)?.pr

  assert.equal(prOf(10), 3)
  assert.equal(prOf(11), 4)
  assert.equal(prOf(12), null)
  assert.equal(prOf(13), null)
})

test("an Issue's track marks each step done, current, not yet or skipped", async () => {
  const project = await load({
    branches: ['main\torigin/main\t\t2026-12-10T00:00:00Z\tLast', 'try-21\t\t\t2026-12-10T00:00:00Z\tWIP'],
    issues: [
      issue({ number: 20 }),
      issue({ number: 21 }),
      issue({ number: 22 }),
      issue({ number: 23 }),
      issue({ number: 24, state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue({ number: 25, state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue({ number: 26, state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
    ],
    prs: [
      pr({ number: 2, body: 'Fixes #22', reviewDecision: 'REVIEW_REQUIRED' }),
      pr({ number: 3, body: 'Fixes #23', reviewDecision: 'APPROVED' }),
      pr({ number: 4, state: 'MERGED', mergedAt: '2026-12-12T00:00:00Z', body: 'Fixes #24', reviewDecision: 'APPROVED' }),
    ],
  })
  const track = (n: number) => project.issues.find(one => one.number === n)?.track

  assert.equal(states(track(20)), 'Filed:done Branch:current Pull request:todo Review:todo Merged:todo Closed:todo Shipped:todo')
  assert.equal(states(track(21)), 'Filed:done Branch:done Pull request:current Review:todo Merged:todo Closed:todo Shipped:todo')
  assert.equal(states(track(22)), 'Filed:done Branch:done Pull request:done Review:current Merged:todo Closed:todo Shipped:todo')
  assert.equal(states(track(23)), 'Filed:done Branch:done Pull request:done Review:done Merged:current Closed:todo Shipped:todo')
  assert.equal(states(track(24)), 'Filed:done Branch:done Pull request:done Review:done Merged:done Closed:done Shipped:todo')
  // Closed without a PR: the steps it never reached are skipped.
  assert.equal(states(track(25)), 'Filed:done Branch:skipped Pull request:skipped Review:skipped Merged:skipped Closed:done Shipped:todo')
  assert.equal(states(track(26)), 'Filed:done Branch:todo Pull request:todo Review:todo Merged:todo Closed:todo Shipped:todo')
  assert.deepEqual(track(26)?.exit, { text: 'Closed: not planned', tone: 'muted' })
})

const idea = (number: number, status: string, linked: string, score = 0) =>
  issue({ number, title: `Idea ${number}`, labels: [{ name: 'idea' }, ...(status === '' ? [] : [{ name: `idea:${status}` }])], body: `Score: ${score}\nLinked: ${linked}\n\nWhat it is.` })

test("an Idea's track: planning shows as Grooming, Has spec is skipped for tickets straight from grooming, rejected and merged away are dimmed", async () => {
  const project = await load({
    issues: [
      idea(1, 'planning', 'none'),
      idea(2, 'has-tickets', '#20, #21'),
      idea(3, 'has-tickets', '#30'),
      idea(4, 'done', '#40, #41'),
      issue({ ...idea(5, 'rejected', 'none'), state: 'CLOSED' }),
      issue({ ...idea(6, '', 'none'), state: 'CLOSED' }),
    ],
  })
  const of = (n: number) => project.ideas.find(one => one.id === n)

  assert.equal(states(of(1)?.track), 'New:done Grooming:current Has spec:todo Has tickets:todo Development:todo UAT:todo Done:todo Shipped:todo')
  assert.equal(states(of(2)?.track), 'New:done Grooming:done Has spec:skipped Has tickets:current Development:todo UAT:todo Done:todo Shipped:todo')
  assert.equal(states(of(3)?.track), 'New:done Grooming:done Has spec:done Has tickets:current Development:todo UAT:todo Done:todo Shipped:todo')
  assert.equal(states(of(4)?.track), 'New:done Grooming:done Has spec:done Has tickets:done Development:done UAT:done Done:done Shipped:todo')
  assert.deepEqual(of(5)?.track.exit, { text: 'Rejected', tone: 'bad' })
  assert.equal(of(6)?.status, 'merged')
  assert.deepEqual(of(6)?.track.exit, { text: 'Merged away', tone: 'muted' })
  // An Issue that is an Idea carries the Idea's track and no PR of its own.
  assert.deepEqual(project.issues.find(one => one.number === 2)?.track, of(2)?.track)
  assert.equal(project.issues.find(one => one.number === 2)?.kind, 'idea')
})

test("an Idea's PRs: any naming it or a linked spec or ticket, open first, saying why", async () => {
  const project = await load({
    issues: [idea(1, 'development', '#2, #3', 5), issue({ number: 2 }), issue({ number: 3 })],
    prs: [
      pr({ number: 10, state: 'MERGED', mergedAt: '2026-12-12T00:00:00Z', body: 'Closes #2' }),
      pr({ number: 11, state: 'OPEN', body: 'Part of #1. Closes #3' }),
      pr({ number: 12, state: 'CLOSED', headRefName: 'idea-1-try' }),
      pr({ number: 13, state: 'OPEN', body: 'Unrelated #44' }),
    ],
  })
  const one = project.ideas[0]

  assert.deepEqual(one?.prs, [
    { number: 11, via: [1, 3] },
    { number: 10, via: [2] },
    { number: 12, via: [1] },
  ])
  assert.deepEqual(one?.linked, [2, 3])
  assert.equal(project.issues.find(each => each.number === 2)?.kind, 'ticket')
  // Moving it on is only ever a command to copy.
  assert.deepEqual(one?.commands, ['/implement-idea 1'])
})

test('Ideas come sorted by Score, and their commands follow the status', async () => {
  const project = await load({ issues: [idea(1, 'new', 'none', 2), idea(2, 'has-tickets', '#5', 9)] })

  assert.deepEqual(project.ideas.map(one => one.id), [2, 1])
  assert.deepEqual(project.ideas[0]?.commands, ['/implement-spec-idea 2', '/reject-idea 2'])
  assert.deepEqual(project.ideas[1]?.commands, ['/groom-idea 1', '/reject-idea 1', '/merge-ideas 1 <other ids>'])
})

test('a uat Idea reads as uat, its track waits at UAT, and it offers its UAT plan and the implement command that takes failures back to development', async () => {
  const project = await load({ issues: [idea(1, 'uat', '#2'), idea(3, 'uat', '#4, #5')] })
  const of = (n: number) => project.ideas.find(one => one.id === n)

  assert.equal(of(1)?.status, 'uat')
  assert.equal(states(of(1)?.track), 'New:done Grooming:done Has spec:done Has tickets:done Development:done UAT:current Done:todo Shipped:todo')
  assert.deepEqual(of(1)?.commands, ['/to-uat-plan-idea 1', '/implement-spec-idea 1'])
  assert.deepEqual(of(3)?.commands, ['/to-uat-plan-idea 3', '/implement-idea 3'])
})

test("the Shipped step: done once the Idea is shipped or the closed Issue is labelled, still to come until then", async () => {
  const shipped = [{ name: 'shipped' }]
  const project = await load({
    issues: [
      issue({ ...idea(1, 'shipped', '#20'), state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue({ number: 20, state: 'CLOSED', stateReason: 'COMPLETED', labels: shipped }),
      issue({ number: 21, state: 'CLOSED', stateReason: 'NOT_PLANNED', labels: shipped }),
      issue({ number: 22, labels: shipped }),
    ],
  })
  const track = (n: number) => states(project.issues.find(one => one.number === n)?.track)
  const one = project.ideas[0]

  assert.equal(one?.status, 'shipped')
  assert.equal(states(one?.track), 'New:done Grooming:done Has spec:done Has tickets:done Development:done UAT:done Done:done Shipped:done')
  assert.equal(one?.track.exit, null)
  assert.deepEqual(one?.commands, [])
  assert.match(track(20) ?? '', /Closed:done Shipped:done$/)
  assert.match(track(21) ?? '', /Closed:todo Shipped:todo$/)
  assert.match(track(22) ?? '', /Closed:todo Shipped:todo$/)
})

const released = {
  issues: [
    idea(1, 'development', '#2, #3'),
    issue({ number: 2, state: 'CLOSED', stateReason: 'COMPLETED' }),
    issue({ number: 3, state: 'CLOSED', stateReason: 'COMPLETED', labels: [{ name: 'bug' }] }),
    issue({ number: 4, state: 'CLOSED', stateReason: 'COMPLETED' }),
    issue({ number: 5, state: 'OPEN' }),
  ],
  prs: [
    // Before the tag.
    pr({ number: 20, state: 'MERGED', mergedAt: '2026-11-01T00:00:00Z', closingIssuesReferences: [{ number: 4 }] }),
    // After it: by closing reference, by the text fallback, and one closing nothing.
    pr({ number: 21, state: 'MERGED', mergedAt: '2026-12-10T00:00:00Z', closingIssuesReferences: [{ number: 2 }] }),
    pr({ number: 22, state: 'MERGED', mergedAt: '2026-12-12T00:00:00Z', body: 'Fixes #3' }),
    pr({ number: 23, state: 'MERGED', mergedAt: '2026-12-13T00:00:00Z', body: 'Bump deps.' }),
    // Still open: closes nothing yet.
    pr({ number: 24, state: 'OPEN', body: 'Closes #5' }),
  ],
}

test('done since the last release: closed tickets a PR merged after the tag closed, newest first, with their Idea', async () => {
  const project = await load({ ...released, tag: { name: 'v1.3.2', date: '2026-12-01T00:00:00Z' } })

  assert.deepEqual(project.release, {
    since: { tag: 'v1.3.2', date: '2026-12-01T00:00:00Z' },
    rows: [
      { issue: 3, kind: 'bug', pr: 22, mergedAt: '2026-12-12T00:00:00Z', idea: 1 },
      { issue: 2, kind: 'ticket', pr: 21, mergedAt: '2026-12-10T00:00:00Z', idea: 1 },
    ],
    merged: 3,
    untracked: [23],
  })
})

// The project names a separate repo its releases are published to.
const releasesConfig = { '/repo/app/.dev-skills-ui.json': JSON.stringify({ releases: 'acme/app-releases' }) }

test('with a releases repo, the last release is its newest published release, pre-releases included', async () => {
  const project = await load(
    { ...released, tag: { name: 'v0.1.0', date: '2026-10-01T00:00:00Z' } },
    {
      files: projectFiles(releasesConfig),
      answers: [
        when(
          ['gh', 'release', 'list', '--repo', 'acme/app-releases'],
          JSON.stringify([
            { tagName: 'v1.3.1', publishedAt: '2026-11-20T00:00:00Z', isDraft: false },
            { tagName: 'v1.4.0', publishedAt: '2026-12-11T00:00:00Z', isDraft: false },
            { tagName: 'v1.5.0', publishedAt: null, isDraft: true },
          ]),
        ),
      ],
    },
  )

  assert.deepEqual(project.release.since, { tag: 'v1.4.0', date: '2026-12-11T00:00:00Z' })
  assert.deepEqual(project.release.rows.map(row => row.issue), [3])
})

test('the releases repo comes from the tracker doc first, then from the old settings file', async () => {
  const doc = { '/repo/app/docs/agents/issue-tracker.md': '- **Releases repo**: `acme/downloads`. This project publishes its releases there, not in this repo.\n' }
  const latest = (repo: string, tagName: string) => when(['gh', 'release', 'list', '--repo', repo], JSON.stringify([{ tagName, publishedAt: '2026-12-11T00:00:00Z', isDraft: false }]))
  const since = async (files: Record<string, string>) =>
    (await load({ ...released, tag: { name: 'v0.1.0', date: '2026-10-01T00:00:00Z' } }, { files: projectFiles(files), answers: [latest('acme/downloads', 'doc'), latest('acme/app-releases', 'file')] })).release.since?.tag

  assert.equal(await since(doc), 'doc')
  assert.equal(await since(releasesConfig), 'file')
  assert.equal(await since({ ...doc, ...releasesConfig }), 'doc')
  assert.equal(await since({}), 'v0.1.0')
})

test('when the releases repo cannot be read, the local tag counts', async () => {
  const project = await load(
    { ...released, tag: { name: 'v1.3.2', date: '2026-12-01T00:00:00Z' } },
    { files: projectFiles(releasesConfig), answers: [when(['gh', 'release', 'list'], { code: 1, stdout: '', stderr: 'HTTP 404' })] },
  )

  assert.deepEqual(project.release.since, { tag: 'v1.3.2', date: '2026-12-01T00:00:00Z' })
})

test('with no tag, the release counts from the first commit', async () => {
  const project = await load({ ...released, tag: null })

  assert.equal(project.release.since, null)
  assert.deepEqual(project.release.rows.map(row => row.issue), [3, 2, 4])
  assert.equal(project.release.merged, 4)
})

const run = { databaseId: 77, name: 'CI', status: 'completed', conclusion: 'failure', headBranch: 'main', createdAt: '2026-12-16T00:00:00Z', displayTitle: 'Merge #5' }

test('the test summary comes from the latest default-branch run’s test-report artifact', async () => {
  const report = [
    '<testsuites><testsuite name="all">',
    '<testcase classname="cart" name="adds" file="test/cart.test.ts"/>',
    '<testcase classname="cart" name="rounds &amp; totals" file="test/cart.test.ts"><failure message="x">boom</failure></testcase>',
    '<testcase classname="orders" name="later" file="test/orders.test.ts"><skipped/></testcase>',
    '<testcase name="errors" file="test/e.test.ts"><error/></testcase>',
    '</testsuite></testsuites>',
  ].join('\n')
  const server = await fake({ files: projectFiles() })

  server.answers.push(
    when(['gh', 'run', 'download', '77', '-n', 'test-report', '-D'], argv => {
      server.files.set(`${argv[7]}/junit.xml`, report)

      return ''
    }),
    ...repo({ runs: [run] }),
  )

  const project = (await (await server.get('/_/api/projects/app')).json()) as Project

  assert.deepEqual(project.tests, {
    total: 4,
    passed: 1,
    failed: 2,
    skipped: 1,
    run: 'CI on main · Merge #5',
    at: '2026-12-16T00:00:00Z',
    failures: [
      { name: 'cart › rounds & totals', file: 'test/cart.test.ts' },
      { name: 'errors', file: 'test/e.test.ts' },
    ],
  })
  // The downloaded report doesn't linger.
  assert.equal([...server.files.keys()].some(path => path.startsWith('/tmp/')), false)
})

test('a run with no test report gives no summary', async () => {
  assert.equal((await load({ runs: [run] })).tests, null)
  assert.equal((await load({ runs: [] })).tests, null)
})
