// A project the tests share: acme/app at /repo/app, its git and gh answered.

import { DATA, registryWith, when } from './harness.ts'
import type { Answer } from './harness.ts'

export const TRACKER_DOC = [
  '- **Create**: `gh issue create --title "<name>" --body "<body>" --label idea --label idea:new`.',
  '- **Read**: `gh issue view <n> --json number,title,body,labels,state,createdAt`.',
  '- **List by status**: `gh issue list --label idea --label idea:<status> --state all --limit 1000 --json number,title,body,createdAt`.',
  '- **Edit name, description, score or links**: write the title and the whole body back in one command: `gh issue edit <n> --title "<name>" --body "<body>"`.',
].join('\n')

export const projectFiles = (extra: Record<string, string> = {}) => ({
  [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }),
  '/repo/app/.keep': '',
  '/repo/app/docs/agents/issue-tracker.md': TRACKER_DOC,
  ...extra,
})

export const pr = (over: Record<string, unknown>) => ({
  number: 1,
  title: 'A change',
  state: 'OPEN',
  author: { login: 'li' },
  headRefName: 'branch',
  baseRefName: 'main',
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  mergedAt: null,
  additions: 1,
  deletions: 1,
  changedFiles: 1,
  reviewDecision: '',
  isDraft: false,
  labels: [],
  body: '',
  closingIssuesReferences: [],
  ...over,
})

export const issue = (over: Record<string, unknown>) => ({
  number: 1,
  title: 'An issue',
  state: 'OPEN',
  stateReason: '',
  labels: [],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  author: { login: 'dana' },
  body: '',
  comments: [],
  ...over,
})

export type Repo = {
  current?: string
  dirty?: string[]
  // `behind ahead` of origin/main...main
  counts?: string
  branches?: string[]
  prs?: unknown[]
  issues?: unknown[]
  runs?: unknown[]
  tag?: { name: string; date: string } | null
}

// The project's git and gh, answering reads; writes fall through to empty
// success unless a test adds its own answer first.
export const repo = (state: Repo = {}): Answer[] => [
  when(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], `${state.current ?? 'main'}\n`),
  when(['git', 'status', '--porcelain'], (state.dirty ?? []).map(file => ` M ${file}\n`).join('')),
  when(['git', 'rev-list', '--left-right', '--count'], `${state.counts ?? '0\t0'}\n`),
  when(['git', 'for-each-ref'], (state.branches ?? ['main\torigin/main\t\t2026-12-10T00:00:00Z\tLast commit']).join('\n')),
  when(['git', 'log', 'origin/main'], 'a1b2c3d\tdana\t2026-12-16T00:00:00Z\tMerge #5\n'),
  when(['git', 'describe', '--tags'], state.tag === undefined || state.tag === null ? { code: 128, stdout: '', stderr: 'fatal: No names found' } : `${state.tag.name}\n`),
  when(['git', 'log', '-1', '--format=%cI'], `${state.tag?.date ?? ''}\n`),
  when(['gh', 'run', 'list'], JSON.stringify(state.runs ?? [])),
  when(['gh', 'pr', 'list'], JSON.stringify(state.prs ?? [])),
  when(['gh', 'issue', 'list'], JSON.stringify(state.issues ?? [])),
  when(['gh', 'label', 'list'], JSON.stringify([{ name: 'bug', color: 'd73a4a', description: '' }])),
  when(['gh', 'run', 'download'], { code: 1, stdout: '', stderr: 'no artifact matches' }),
]
