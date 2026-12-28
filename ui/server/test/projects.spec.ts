import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DATA, fake, registryWith, when } from './harness.ts'
import { projectFiles, repo } from './fixture.ts'
import type { Project, ProjectSummary } from '../types.ts'

const repoView = (nameWithOwner: string) =>
  JSON.stringify({ nameWithOwner, url: `https://github.com/${nameWithOwner}`, defaultBranchRef: { name: 'main' } })

// gh repo view answers by the folder it runs in.
const owners: Record<string, string> = { '/work/a/app': 'acme/app', '/work/b/app': 'you/app', '/work/c/app': 'you/app' }
const identify = (argv: string[], cwd: string) =>
  argv[0] === 'gh' && argv[1] === 'repo' && argv[2] === 'view' ? repoView(owners[cwd] ?? 'x/y') : undefined

const folders = { '/work/a/app/.keep': '', '/work/b/app/.keep': '', '/work/c/app/.keep': '' }

test('two repos named app under different owners get /app/ and /<owner>-app/, then -2', async () => {
  const server = await fake({ files: folders, answers: [identify] })
  const slugs = []

  for (const path of ['/work/a/app', '/work/b/app', '/work/c/app', '/work/a/app']) {
    slugs.push(((await (await server.post('/_/api/register', { path })).json()) as { slug: string }).slug)
  }

  assert.deepEqual(slugs, ['app', 'you-app', 'you-app-2', 'app'])

  const saved = JSON.parse(server.files.get(`${DATA}/ui-registry.json`) ?? '') as { projects: { slug: string; path: string }[] }

  assert.deepEqual(
    saved.projects.map(({ slug, path }) => [slug, path]),
    [
      ['app', '/work/a/app'],
      ['you-app', '/work/b/app'],
      ['you-app-2', '/work/c/app'],
    ],
  )
})

test('a folder that does not exist is not registered', async () => {
  const server = await fake({ answers: [identify] })

  assert.equal((await server.post('/_/api/register', { path: '/nowhere' })).status, 400)
})

test('the registry is read from the data folder, so it outlives a restart', async () => {
  const files = { [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/work/a/app' }), ...folders }
  const server = await fake({ files, answers: [] })
  const list = (await (await server.get('/_/api/projects')).json()) as ProjectSummary[]

  assert.deepEqual(list.map(project => project.slug), ['app'])
})

test('a project whose folder has gone is listed as missing until it is forgotten', async () => {
  const files = {
    [`${DATA}/ui-registry.json`]: registryWith(
      { slug: 'app', path: '/repo/app', lastUsedAt: '2026-12-10T00:00:00Z' },
      { slug: 'notes', path: '/gone/notes', lastUsedAt: '2026-12-12T00:00:00Z' },
    ),
    '/repo/app/.keep': '',
  }
  const server = await fake({ files, answers: [when(['git', 'rev-list'], '7\t0\n')] })
  const list = (await (await server.get('/_/api/projects')).json()) as ProjectSummary[]

  // Most recently used first; the behind count from the last fetch.
  assert.deepEqual(
    list.map(({ slug, missing, behind }) => ({ slug, missing, behind })),
    [
      { slug: 'notes', missing: true, behind: null },
      { slug: 'app', missing: false, behind: { branch: 'main', count: 7 } },
    ],
  )

  const page = (await (await server.get('/_/api/projects/notes')).json()) as Project

  assert.equal(page.missing, true)
  // Nothing runs in a folder that isn't there.
  assert.equal(server.ran.some(run => run.cwd === '/gone/notes'), false)

  await server.post('/_/api/forget', { path: '/gone/notes' })
  const after = (await (await server.get('/_/api/projects')).json()) as ProjectSummary[]

  assert.deepEqual(after.map(project => project.slug), ['app'])
})

test('opening a project fetches first and marks it used', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  await server.get('/_/api/projects/app?fetch=1')

  assert.deepEqual(server.ran[0], { argv: ['git', 'fetch', '--quiet', '--prune', 'origin'], cwd: '/repo/app' })
  assert.match(server.files.get(`${DATA}/ui-registry.json`) ?? '', /"lastUsedAt": "2026-12-17T12:00:00.000Z"/)
})

test('an unknown project is a 404', async () => {
  const server = await fake({ files: projectFiles(), answers: repo() })

  assert.equal((await server.get('/_/api/projects/nope')).status, 404)
})

test('Status compares the local repo with GitHub and lists CI and recent commits', async () => {
  const server = await fake({
    files: projectFiles(),
    answers: repo({
      current: 'feature',
      dirty: ['a.ts', 'b.ts'],
      counts: '3\t1',
      runs: [
        { databaseId: 77, name: 'CI', status: 'completed', conclusion: 'failure', headBranch: 'main', createdAt: '2026-12-16T00:00:00Z', displayTitle: 'Merge #5' },
      ],
    }),
  })
  const project = (await (await server.get('/_/api/projects/app?fetch=1')).json()) as Project

  assert.deepEqual(project.local, {
    path: '/repo/app',
    currentBranch: 'feature',
    dirtyFiles: 2,
    defaultBranch: { name: 'main', ahead: 1, behind: 3 },
  })
  assert.deepEqual(project.behind, { branch: 'main', count: 3 })
  assert.equal(project.runs[0]?.conclusion, 'failure')
  assert.deepEqual(project.commits, [{ sha: 'a1b2c3d', author: 'dana', date: '2026-12-16T00:00:00Z', subject: 'Merge #5' }])
  assert.equal(project.trackerProblem, null)
})

test('a project with no commits yet opens on its unborn branch', async () => {
  // What git answers before the first commit.
  const unborn = "fatal: ambiguous argument 'HEAD': unknown revision or path not in the working tree."
  const server = await fake({
    files: projectFiles(),
    answers: [
      when(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { code: 128, stdout: 'HEAD\n', stderr: unborn }),
      when(['git', 'symbolic-ref', '--short', 'HEAD'], 'trunk\n'),
      ...repo({ branches: [], dirty: ['AGENTS.md'] }),
    ],
  })
  const answer = await server.get('/_/api/projects/app')
  const project = (await answer.json()) as Project

  assert.equal(answer.status, 200)
  assert.equal(project.local.currentBranch, 'trunk')
  assert.equal(project.local.dirtyFiles, 1)
  assert.deepEqual(project.branches, [])
})

test('an empty GitHub repo, which names no default branch, is registered with main', async () => {
  const view = JSON.stringify({ nameWithOwner: 'acme/app', url: 'https://github.com/acme/app', defaultBranchRef: { name: '' } })
  const server = await fake({ files: folders, answers: [when(['gh', 'repo', 'view'], view)] })

  await server.post('/_/api/register', { path: '/work/a/app' })

  const saved = JSON.parse(server.files.get(`${DATA}/ui-registry.json`) ?? '') as { projects: { defaultBranch: string }[] }

  assert.equal(saved.projects[0]?.defaultBranch, 'main')
})

test('Branches mark an upstream that is gone and a branch with none', async () => {
  const server = await fake({
    files: projectFiles(),
    answers: repo({
      branches: [
        'main\torigin/main\t[behind 2]\t2026-12-10T00:00:00Z\tLast',
        'old\torigin/old\t[gone]\t2026-11-10T00:00:00Z\tOld work',
        'spike\t\t\t2026-12-11T00:00:00Z\tTry it',
        'wip\torigin/wip\t[ahead 1, behind 3]\t2026-12-12T00:00:00Z\tWIP',
      ],
    }),
  })
  const project = (await (await server.get('/_/api/projects/app')).json()) as Project

  assert.deepEqual(
    project.branches.map(({ name, upstream, gone, ahead, behind }) => ({ name, upstream, gone, ahead, behind })),
    [
      { name: 'main', upstream: 'origin/main', gone: false, ahead: 0, behind: 2 },
      { name: 'old', upstream: 'origin/old', gone: true, ahead: 0, behind: 0 },
      { name: 'spike', upstream: null, gone: false, ahead: 0, behind: 0 },
      { name: 'wip', upstream: 'origin/wip', gone: false, ahead: 1, behind: 3 },
    ],
  )
})

test('a pull request page reads its comments, reviews, files, line comments and diff', async () => {
  const server = await fake({
    files: projectFiles(),
    answers: [
      when(['gh', 'pr', 'view', '7'], JSON.stringify({
        comments: [{ author: { login: 'dana' }, createdAt: '2026-12-10T00:00:00Z', body: 'Why?' }],
        reviews: [{ author: { login: 'li' }, state: 'APPROVED', submittedAt: '2026-12-11T00:00:00Z', body: 'OK' }],
        files: [{ path: 'a.ts', additions: 1, deletions: 0 }],
      })),
      when(['gh', 'pr', 'diff', '7'], 'diff --git a/a.ts b/a.ts\n@@ -0,0 +1 @@\n+x\n'),
      when(['gh', 'api', 'repos/acme/app/pulls/7/comments'], '[{"path":"a.ts","line":1,"original_line":1,"user":{"login":"dana"},"body":"nit","created_at":"2026-12-10T00:00:00Z"}]'),
    ],
  })
  const detail = await (await server.get('/_/api/projects/app/prs/7')).json()

  assert.deepEqual(detail, {
    number: 7,
    comments: [{ author: 'dana', createdAt: '2026-12-10T00:00:00Z', body: 'Why?' }],
    reviews: [{ author: 'li', state: 'APPROVED', submittedAt: '2026-12-11T00:00:00Z', body: 'OK' }],
    files: [{ path: 'a.ts', additions: 1, deletions: 0 }],
    lineComments: [{ path: 'a.ts', line: 1, author: 'dana', body: 'nit', createdAt: '2026-12-10T00:00:00Z' }],
    diff: 'diff --git a/a.ts b/a.ts\n@@ -0,0 +1 @@\n+x\n',
  })
})
