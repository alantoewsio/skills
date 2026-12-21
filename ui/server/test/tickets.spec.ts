import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fail, fake, when } from './harness.ts'
import type { Answer } from './harness.ts'
import { issue, pr, projectFiles, repo } from './fixture.ts'
import type { Repo } from './fixture.ts'
import type { IdeaTickets } from '../types.ts'

const idea = (number: number, linked: string, status = 'has-tickets') =>
  issue({ number, title: `Idea ${number}`, labels: [{ name: 'idea' }, { name: `idea:${status}` }], body: `Score: 0\nLinked: ${linked}\n\nWhat it is.` })

const ticketsOf = async (id: number, state: Repo, answers: Answer[] = []) => {
  const server = await fake({ files: projectFiles(), answers: [...answers, ...repo(state)] })
  const answer = await server.get(`/_/api/projects/app/ideas/${id}/tickets`)

  assert.equal(answer.status, 200)

  return (await answer.json()) as IdeaTickets
}

const rows = (tickets: IdeaTickets) => tickets.rows.map(row => `#${row.issue} w${row.wave} ${row.status}`)

test("an Idea's tickets: the Issues it links, by number, each ready in wave 1 when nothing blocks it", async () => {
  const tickets = await ticketsOf(1, {
    issues: [idea(1, '#3, #2'), issue({ number: 2, title: 'Second' }), issue({ number: 3, title: 'Third' })],
  })

  assert.deepEqual(rows(tickets), ['#2 w1 ready', '#3 w1 ready'])
  assert.equal(tickets.rows[0]?.title, 'Second')
})

const graphql = (repository: Record<string, unknown>): Answer => when(['gh', 'api', 'graphql'], JSON.stringify({ data: { repository } }))
const nodes = (...numbers: number[]) => ({ nodes: numbers.map(number => ({ number })) })

test("a linked spec stands for its children: native sub-issues, `Part of #n` and `## Parent`; the spec is no row", async () => {
  const tickets = await ticketsOf(
    1,
    {
      issues: [
        idea(1, '#10'),
        issue({ number: 10, title: 'Spec for it' }),
        issue({ number: 11 }),
        issue({ number: 12, body: 'Part of #10\n\nDo it.' }),
        issue({ number: 13, body: '## Parent (optional)\n\nSpec for it #10\n\n## What to build\n\nSee #99.' }),
        issue({ number: 14, body: 'Part of #100' }),
      ],
    },
    [graphql({ i10: { blockedBy: nodes(), subIssues: { nodes: [{ number: 11, blockedBy: nodes() }] } } })],
  )

  assert.deepEqual(tickets.specs, [10])
  assert.deepEqual(rows(tickets), ['#11 w1 ready', '#12 w1 ready', '#13 w1 ready'])
})

test('a lone link of an Idea with a spec, or a `Spec:` title, is a spec with no tickets yet', async () => {
  const hasSpec = await ticketsOf(1, { issues: [idea(1, '#10', 'has-spec'), issue({ number: 10 })] })
  const titled = await ticketsOf(2, { issues: [idea(2, '#20, #21', 'has-tickets'), issue({ number: 20, title: 'Spec: the thing' }), issue({ number: 21 })] })

  assert.deepEqual([hasSpec.specs, rows(hasSpec)], [[10], []])
  assert.deepEqual([titled.specs, rows(titled)], [[20], ['#21 w1 ready']])
})

test('waves follow the blocking edges inside the Idea, native or written; a cycle goes in one wave after the rest', async () => {
  const tickets = await ticketsOf(
    1,
    {
      issues: [
        idea(1, '#2, #3, #4, #5, #6, #7'),
        issue({ number: 2, state: 'CLOSED', stateReason: 'COMPLETED' }),
        issue({ number: 3, body: 'Blocked by: #2' }),
        issue({ number: 4, body: '## Blocked by\n\n- #3\n- #2\n' }),
        issue({ number: 5 }),
        issue({ number: 6, body: 'Blocked by: #7' }),
        issue({ number: 7, body: 'Blocked by: #6' }),
      ],
    },
    [graphql({ i5: { blockedBy: nodes(4), subIssues: nodes() } })],
  )

  assert.deepEqual(rows(tickets), ['#2 w1 done', '#3 w2 ready', '#4 w3 blocked', '#5 w4 blocked', '#6 w5 blocked', '#7 w5 blocked'])
  assert.deepEqual(tickets.rows.find(row => row.issue === 4)?.blockedBy, [2, 3])
})

test('a blocker outside the Idea blocks while open but sets no wave', async () => {
  const tickets = await ticketsOf(1, {
    issues: [idea(1, '#2, #3'), issue({ number: 2, body: 'Blocked by: #50' }), issue({ number: 3, body: 'Blocked by: #51' }), issue({ number: 50 }), issue({ number: 51, state: 'CLOSED' })],
  })

  assert.deepEqual(rows(tickets), ['#2 w1 blocked', '#3 w1 ready'])
})

test('status: done, dropped, in review with an open PR, in progress with a branch or a merged PR, and the PRs that close it, newest first', async () => {
  const tickets = await ticketsOf(1, {
    issues: [
      idea(1, '#2, #3, #4, #5, #6, #7'),
      issue({ number: 2, state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue({ number: 3, state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
      issue({ number: 4 }),
      issue({ number: 5 }),
      issue({ number: 6 }),
      issue({ number: 7, body: 'Blocked by: #4' }),
    ],
    prs: [
      pr({ number: 20, state: 'MERGED', mergedAt: '2026-12-12T00:00:00Z', closingIssuesReferences: [{ number: 2 }, { number: 6 }] }),
      pr({ number: 21, state: 'OPEN', body: 'Closes #2, closes #4' }),
      pr({ number: 22, state: 'CLOSED', body: 'Closes #4' }),
      pr({ number: 23, state: 'OPEN', title: 'Work on #5' }),
    ],
    branches: ['main\torigin/main\t\t2026-12-10T00:00:00Z\tx', 'feat/5-thing\t\t\t2026-12-10T00:00:00Z\tx'],
  })

  assert.deepEqual(rows(tickets), ['#2 w1 done', '#3 w1 dropped', '#4 w1 in-review', '#5 w1 in-progress', '#6 w1 in-progress', '#7 w2 blocked'])
  assert.deepEqual(
    tickets.rows.map(row => row.prs),
    [[21, 20], [], [21], [], [20], []],
  )
})

test('a shipped ticket still counts as done', async () => {
  const tickets = await ticketsOf(1, { issues: [idea(1, '#2', 'shipped'), issue({ number: 2, state: 'CLOSED', stateReason: 'COMPLETED', labels: [{ name: 'shipped' }] })] })

  assert.deepEqual(rows(tickets), ['#2 w1 done'])
})

test('when GitHub won’t answer the native links, the body links still count; no Idea is a 404', async () => {
  const server = await fake({
    files: projectFiles(),
    answers: [
      when(['gh', 'api', 'graphql'], fail('unknown field')),
      ...repo({ issues: [idea(1, '#10'), issue({ number: 10 }), issue({ number: 11, body: 'Part of #10' }), issue({ number: 12 })] }),
    ],
  })
  const tickets = (await (await server.get('/_/api/projects/app/ideas/1/tickets')).json()) as IdeaTickets

  assert.deepEqual(rows(tickets), ['#11 w1 ready'])
  assert.equal((await server.get('/_/api/projects/app/ideas/12/tickets')).status, 404)
})

test('what a cycle blocks comes in the wave after the cycle', async () => {
  const tickets = await ticketsOf(1, {
    issues: [
      idea(1, '#2, #3, #4, #5'),
      issue({ number: 2 }),
      issue({ number: 3, body: 'Blocked by: #2, #4' }),
      issue({ number: 4, body: 'Blocked by: #3' }),
      issue({ number: 5, body: 'Blocked by: #3' }),
    ],
  })

  assert.deepEqual(rows(tickets), ['#2 w1 ready', '#3 w2 blocked', '#4 w2 blocked', '#5 w3 blocked'])
})

test('a PR closes the tickets in its closing references and the ones its text says it closes', async () => {
  const tickets = await ticketsOf(1, {
    issues: [idea(1, '#2, #3'), issue({ number: 2 }), issue({ number: 3 })],
    prs: [pr({ number: 20, state: 'OPEN', closingIssuesReferences: [{ number: 2 }], body: 'Also fixes: #3' })],
  })

  assert.deepEqual(tickets.rows.map(row => row.prs), [[20], [20]])
})
