import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ACTION_NAMES, runnerOf } from '../actions.ts'
import { fail, fake, when } from './harness.ts'
import type { Fake } from './harness.ts'
import { projectFiles, repo } from './fixture.ts'

const act = async (server: Fake, name: string, input: unknown) =>
  (await (await server.post(`/_/api/projects/app/actions/${name}`, input)).json()) as {
    ok: boolean
    message?: string
    error?: string
    stale?: { title: string; body: string }
  }

// Every command an action ran, reads included, after the server started.
const commands = (server: Fake) => server.ran.map(run => run.argv)

// The tracker: Idea #9 as `gh issue view` reads it, `gh issue edit` writing it.
const tracker = (idea = { number: 9, title: 'Offline mode', body: 'Score: 3\nLinked: none\n\nWorks offline.' }) => {
  const state = { ...idea }

  return {
    state,
    answers: [
      when(['gh', 'issue', 'view', '9'], () => JSON.stringify(state)),
      when(['gh', 'issue', 'edit', '9'], argv => {
        state.title = argv[argv.indexOf('--title') + 1] ?? ''
        state.body = argv[argv.indexOf('--body') + 1] ?? ''

        return ''
      }),
      when(['gh', 'issue', 'create'], 'https://github.com/acme/app/issues/42\n'),
    ],
  }
}

test('every action is named in one registry with a runner', () => {
  assert.deepEqual(
    Object.fromEntries(ACTION_NAMES.map(name => [name, runnerOf(name)])),
    {
      'idea.add': 'tracker',
      'idea.edit': 'tracker',
      'idea.vote': 'tracker',
      'idea.setScore': 'tracker',
      'issue.file': 'gh',
      'pr.approve': 'gh',
      'pr.requestChanges': 'gh',
      'repo.fastForward': 'git',
      'project.refresh': 'git',
    },
  )
})

test('an unknown action is a 404 and runs nothing', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })
  const answer = await server.post('/_/api/projects/app/actions/pr.merge', { number: 1 })

  assert.equal(answer.status, 404)
  assert.deepEqual(server.ran, [])
})

test('Update fast-forwards a clean, behind default branch that is checked out', async () => {
  const server = await fake({ files: projectFiles(), answers: repo({ counts: '4\t0' }) })
  const result = await act(server, 'repo.fastForward', {})

  assert.deepEqual(result, { ok: true, message: 'Fast-forwarded main by 4 commits.' })
  assert.deepEqual(commands(server), [
    ['git', 'status', '--porcelain'],
    ['git', 'rev-list', '--left-right', '--count', 'origin/main...main'],
    ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
    ['git', 'merge', '--ff-only', 'origin/main'],
  ])
})

test('Update on another branch moves the default branch ref by a fetch, fast-forward only', async () => {
  const server = await fake({ files: projectFiles(), answers: repo({ counts: '1\t0', current: 'feature' }) })

  await act(server, 'repo.fastForward', {})

  assert.deepEqual(commands(server).at(-1), ['git', 'fetch', 'origin', 'main:main'])
})

test('Update is refused on a dirty tree and on a diverged branch, running no merge or rebase', async () => {
  const dirty = await fake({ files: projectFiles(), answers: repo({ counts: '4\t0', dirty: ['a.ts'] }) })

  assert.deepEqual(await act(dirty, 'repo.fastForward', {}), {
    ok: false,
    error: "Can't update main: 1 uncommitted file. Commit or stash them first.",
  })

  const diverged = await fake({ files: projectFiles(), answers: repo({ counts: '4\t2' }) })

  assert.deepEqual(await act(diverged, 'repo.fastForward', {}), {
    ok: false,
    error: "Can't update main: it has diverged (2 local, 4 on GitHub). Merge or rebase it yourself.",
  })

  for (const server of [dirty, diverged]) {
    assert.equal(commands(server).some(argv => argv[1] === 'merge' || argv[1] === 'rebase' || argv[1] === 'fetch'), false)
  }
})

test('Approve runs gh pr review --approve, with the comment only when there is one', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  assert.deepEqual(await act(server, 'pr.approve', { number: 7, body: '' }), { ok: true, message: 'Approved #7.' })
  await act(server, 'pr.approve', { number: 7, body: 'Looks good.' })

  assert.deepEqual(commands(server), [
    ['gh', 'pr', 'review', '7', '--approve'],
    ['gh', 'pr', 'review', '7', '--approve', '--body', 'Looks good.'],
  ])
})

test('Request changes needs a comment', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  assert.deepEqual(await act(server, 'pr.requestChanges', { number: 7, body: '  ' }), { ok: false, error: 'Say what needs to change.' })
  await act(server, 'pr.requestChanges', { number: 7, body: 'Rename it.' })

  assert.deepEqual(commands(server), [['gh', 'pr', 'review', '7', '--request-changes', '--body', 'Rename it.']])
})

test('a gh failure comes back as the reason', async () => {
  const server = await fake({ files: projectFiles(), answers: [when(['gh', 'pr', 'review'], fail('GraphQL: Can not approve your own pull request'))] })

  assert.deepEqual(await act(server, 'pr.approve', { number: 7 }), { ok: false, error: 'GraphQL: Can not approve your own pull request' })
})

test('Filing an Issue adds the chosen labels and no triage labels', async () => {
  const server = await fake({ files: projectFiles(), answers: [when(['gh', 'issue', 'create'], 'https://github.com/acme/app/issues/43\n')] })

  assert.deepEqual(await act(server, 'issue.file', { title: 'Crash on save', body: 'Steps:\n1. save', labels: ['bug'] }), {
    ok: true,
    message: 'Filed #43.',
  })
  await act(server, 'issue.file', { title: 'Plain', body: '', labels: [] })
  assert.deepEqual(await act(server, 'issue.file', { title: ' ', body: 'x' }), { ok: false, error: 'An Issue needs a title.' })

  assert.deepEqual(commands(server), [
    ['gh', 'issue', 'create', '--title', 'Crash on save', '--body', 'Steps:\n1. save', '--label', 'bug'],
    ['gh', 'issue', 'create', '--title', 'Plain', '--body', ''],
  ])
})

test('Add Idea fills the tracker doc Create command: status new, Score 0', async () => {
  const { answers } = tracker()
  const server = await fake({ files: projectFiles(), answers })

  assert.deepEqual(await act(server, 'idea.add', { name: 'Dark mode', description: 'A dark theme.' }), {
    ok: true,
    message: 'Added Idea #42.',
  })
  assert.deepEqual(commands(server), [
    ['gh', 'issue', 'create', '--title', 'Dark mode', '--body', 'Score: 0\nLinked: none\n\nA dark theme.', '--label', 'idea', '--label', 'idea:new'],
  ])
})

test('votes write the Score through the tracker Read and Edit commands, never below 0', async () => {
  const { answers, state } = tracker()
  const server = await fake({ files: projectFiles(), answers })

  assert.deepEqual(await act(server, 'idea.vote', { id: 9, delta: 5 }), { ok: true, message: '#9: 8 pts.' })
  assert.deepEqual(await act(server, 'idea.vote', { id: 9, delta: -10 }), { ok: true, message: '#9: 0 pts.' })
  assert.deepEqual(await act(server, 'idea.vote', { id: 9, delta: 3 }), { ok: false, error: 'A vote is 1, 2, 5 or 10, up or down.' })

  assert.deepEqual(commands(server), [
    ['gh', 'issue', 'view', '9', '--json', 'number,title,body,labels,state,createdAt'],
    ['gh', 'issue', 'edit', '9', '--title', 'Offline mode', '--body', 'Score: 8\nLinked: none\n\nWorks offline.'],
    ['gh', 'issue', 'view', '9', '--json', 'number,title,body,labels,state,createdAt'],
    ['gh', 'issue', 'edit', '9', '--title', 'Offline mode', '--body', 'Score: 0\nLinked: none\n\nWorks offline.'],
  ])
  assert.equal(state.body, 'Score: 0\nLinked: none\n\nWorks offline.')
})

test('Set writes the Score outright', async () => {
  const { answers, state } = tracker()
  const server = await fake({ files: projectFiles(), answers })

  assert.deepEqual(await act(server, 'idea.setScore', { id: 9, score: 21 }), { ok: true, message: '#9: Score set to 21.' })
  assert.deepEqual(await act(server, 'idea.setScore', { id: 9, score: -1 }), { ok: false, error: 'The Score must be a whole number, 0 or more.' })
  assert.equal(state.body, 'Score: 21\nLinked: none\n\nWorks offline.')
})

test('Edit writes the name, description and Score, keeping the other record lines', async () => {
  const { answers } = tracker({ number: 9, title: 'Offline mode', body: 'Score: 3\nLinked: #10\nAdded: 2026-01-01\n\nWorks offline.' })
  const server = await fake({ files: projectFiles(), answers })
  const base = { title: 'Offline mode', body: 'Score: 3\nLinked: #10\nAdded: 2026-01-01\n\nWorks offline.' }

  assert.deepEqual(await act(server, 'idea.edit', { id: 9, name: 'Offline first', description: 'Works with no network.', score: 6, base }), {
    ok: true,
    message: 'Saved #9.',
  })
  assert.deepEqual(commands(server).at(-1), [
    'gh',
    'issue',
    'edit',
    '9',
    '--title',
    'Offline first',
    '--body',
    'Score: 6\nLinked: #10\nAdded: 2026-01-01\n\nWorks with no network.',
  ])
})

test('an edit over a change made since the form opened is refused once, then a save against the new record writes', async () => {
  const { answers, state } = tracker()
  const server = await fake({ files: projectFiles(), answers })
  const base = { title: 'Offline mode', body: 'Score: 3\nLinked: none\n\nWorks offline.' }

  // Someone votes while the form is open.
  state.body = 'Score: 4\nLinked: none\n\nWorks offline.'
  const draft = { id: 9, name: 'Offline first', description: 'Mine.', score: 3 }
  const refused = await act(server, 'idea.edit', { ...draft, base })

  assert.equal(refused.ok, false)
  assert.match(refused.error ?? '', /changed since you opened it \(now "Offline mode", 4 pts\)/)
  assert.deepEqual(refused.stale, { title: 'Offline mode', body: 'Score: 4\nLinked: none\n\nWorks offline.', name: 'Offline mode', score: 4 })
  assert.equal(commands(server).some(argv => argv[2] === 'edit'), false)

  const saved = await act(server, 'idea.edit', { ...draft, base: { title: refused.stale?.title, body: refused.stale?.body } })

  assert.deepEqual(saved, { ok: true, message: 'Saved #9.' })
  assert.equal(state.body, 'Score: 3\nLinked: none\n\nMine.')
})

test('a project without a runnable tracker doc refuses Idea writes with the reason', async () => {
  const server = await fake({ files: { ...projectFiles(), '/repo/app/docs/agents/issue-tracker.md': 'Ideas live in .scratch/ideas/.' }, answers: [] })

  assert.deepEqual(await act(server, 'idea.vote', { id: 9, delta: 1 }), {
    ok: false,
    error: "The tracker doc's Read, Edit and Create lines aren't single commands. Re-run setup on the project's Status page.",
  })
  assert.deepEqual(server.ran, [])
})

test('a project without a tracker doc refuses Idea writes and points at the Status page setup', async () => {
  const files = Object.fromEntries(Object.entries(projectFiles()).filter(([path]) => !path.endsWith('docs/agents/issue-tracker.md')))
  const server = await fake({ files, answers: [] })

  assert.deepEqual(await act(server, 'idea.vote', { id: 9, delta: 1 }), {
    ok: false,
    error: 'No docs/agents/issue-tracker.md in this project. Set up dev skills on the project\'s Status page.',
  })
  assert.deepEqual(server.ran, [])
})

test('Refresh fetches', async () => {
  const server = await fake({ files: projectFiles(), answers: [] })

  assert.deepEqual(await act(server, 'project.refresh', {}), { ok: true, message: 'Refreshed.' })
  assert.deepEqual(commands(server), [['git', 'fetch', '--quiet', '--prune', 'origin']])
})
