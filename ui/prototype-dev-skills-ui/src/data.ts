// PROTOTYPE, throwaway. In-memory store over a real snapshot of this repo
// (snapshot.json, from `npm run snapshot`) plus two stub projects that exercise
// states the real repo isn't in right now (behind, diverged, dirty, missing).
// Every write goes through runAction(), a stub of the server's named-action
// registry (ADR 0008): it mutates memory only, never git or GitHub.
import { useSyncExternalStore } from 'react'
import { toast } from '@ui-sdk/react/toast'
import snapshot from './snapshot.json'

export type Branch = { name: string; upstream: string | null; gone: boolean; ahead: number; behind: number; date: string; subject: string }
export type Commit = { sha: string; author: string; date: string; subject: string }
export type Run = { name: string; status: string; conclusion: string; headBranch: string; createdAt: string; displayTitle: string }
export type Comment = { author: string; createdAt: string; body: string }
export type Review = { author: string; state: string; submittedAt: string; body: string }
export type LineComment = { path: string; line: number; author: string; body: string; createdAt: string }
export type PR = {
  number: number; title: string; state: string; author: string; headRefName: string; baseRefName: string
  createdAt: string; updatedAt: string; additions: number; deletions: number; changedFiles: number
  reviewDecision: string; isDraft: boolean; labels: string[]; body: string
  comments?: Comment[]; reviews?: Review[]; files?: { path: string; additions: number; deletions: number }[]
  lineComments?: LineComment[]; diff?: string
}
export type Issue = { number: number; title: string; state: string; stateReason: string; labels: string[]; createdAt: string; updatedAt: string; author: string; body: string; comments: number }
export type Label = { name: string; color: string; description: string }
export type Local = { path: string; currentBranch: string; dirtyFiles: number; defaultBranch: { name: string; ahead: number; behind: number } }
export type Project = {
  slug: string; name: string; url: string; description: string; missing?: boolean; stub?: boolean
  /** When this project was last opened in the UI; the server would keep it in the registry. */
  lastUsedAt?: string
  local: Local; branches: Branch[]; commits: Commit[]; runs: Run[]; prs: PR[]; issues: Issue[]; labels: Label[]
}

export const IDEA_STATUSES = ['new', 'grooming', 'has-spec', 'has-tickets', 'development', 'done', 'rejected', 'planning'] as const
export type IdeaStatus = (typeof IDEA_STATUSES)[number] | 'merged'
export type Idea = { id: number; name: string; status: IdeaStatus; score: number; linked: string; description: string; added: string }

// --- Ideas are Issues labelled `idea`; parse the record the tracker doc spells out.
export const ideaOf = (issue: Issue): Idea | null => {
  if (!issue.labels.includes('idea')) return null
  const statusLabel = issue.labels.find((l) => l.startsWith('idea:'))
  const status = (statusLabel?.slice(5) ?? 'merged') as IdeaStatus
  const lines = issue.body.split('\n')
  const score = Number(/^Score:\s*(\d+)/m.exec(issue.body)?.[1] ?? 0)
  const linked = /^Linked:\s*(.*)$/m.exec(issue.body)?.[1] ?? 'none'
  const added = /^Added:\s*(\S+)/m.exec(issue.body)?.[1] ?? issue.createdAt.slice(0, 10)
  const blank = lines.findIndex((l) => l.trim() === '')
  const description = blank >= 0 ? lines.slice(blank + 1).join('\n').trim() : ''
  return { id: issue.number, name: issue.title, status, score, linked, description, added }
}
const ideaBody = (idea: Idea) => `Score: ${idea.score}\nLinked: ${idea.linked}\n\n${idea.description}`

// --- Kinds of Issue, for the one Issues view with a filter (grooming Q4).
export type IssueKind = 'idea' | 'ticket' | 'other'
export const issueKind = (p: Project, issue: Issue): IssueKind => {
  if (issue.labels.includes('idea')) return 'idea'
  const linkedFromIdeas = new Set(p.issues.flatMap((i) => [...(ideaOf(i)?.linked ?? '').matchAll(/#(\d+)/g)].map((m) => Number(m[1]))))
  if (linkedFromIdeas.has(issue.number) || /^(Spec:|Part of #)/m.test(issue.title + '\n' + issue.body) || issue.labels.includes('ready-for-agent')) return 'ticket'
  return 'other'
}

// --- Stub projects (marked stub) for states the real snapshot lacks.
const real = snapshot.projects[0] as unknown as Project
const now = Date.now()
const ago = (h: number) => new Date(now - h * 3600_000).toISOString()
const stubWeb: Project = {
  slug: 'web-app', name: 'acme/web-app', url: 'https://github.com/acme/web-app', description: 'STUB project: exercises behind, diverged and dirty states.', stub: true,
  local: { path: 'C:/work/web-app', currentBranch: 'checkout-flow', dirtyFiles: 3, defaultBranch: { name: 'main', ahead: 0, behind: 7 } },
  branches: [
    { name: 'main', upstream: 'origin/main', gone: false, ahead: 0, behind: 7, date: ago(30), subject: 'Bump deps' },
    { name: 'checkout-flow', upstream: 'origin/checkout-flow', gone: false, ahead: 2, behind: 3, date: ago(2), subject: 'WIP: address form' },
    { name: 'fix-cart-total', upstream: 'origin/fix-cart-total', gone: false, ahead: 0, behind: 1, date: ago(50), subject: 'Round cart totals' },
    { name: 'old-spike', upstream: 'origin/old-spike', gone: true, ahead: 0, behind: 0, date: ago(900), subject: 'Spike: edge cache' },
    { name: 'local-only', upstream: null, gone: false, ahead: 4, behind: 0, date: ago(5), subject: 'Try new router' },
  ],
  commits: [
    { sha: 'a1b2c3d', author: 'dana', date: ago(1), subject: 'Merge #212: payment retries' },
    { sha: 'e4f5a6b', author: 'li', date: ago(4), subject: 'Fix flaky checkout test' },
    { sha: 'c7d8e9f', author: 'dana', date: ago(9), subject: 'Bump deps' },
  ],
  runs: [{ name: 'CI', status: 'completed', conclusion: 'failure', headBranch: 'main', createdAt: ago(1), displayTitle: 'Merge #212: payment retries' }],
  prs: [
    { number: 214, title: 'Checkout: address form', state: 'OPEN', author: 'you', headRefName: 'checkout-flow', baseRefName: 'main', createdAt: ago(20), updatedAt: ago(2), additions: 120, deletions: 8, changedFiles: 4, reviewDecision: 'REVIEW_REQUIRED', isDraft: true, labels: [], body: 'Draft.' },
    { number: 213, title: 'Round cart totals to cents', state: 'OPEN', author: 'li', headRefName: 'fix-cart-total', baseRefName: 'main', createdAt: ago(60), updatedAt: ago(50), additions: 6, deletions: 2, changedFiles: 1, reviewDecision: 'CHANGES_REQUESTED', isDraft: false, labels: ['bug'], body: 'Fixes #201.' },
  ],
  issues: [
    { number: 215, title: 'Saved carts', state: 'OPEN', stateReason: '', labels: ['idea', 'idea:new'], createdAt: ago(100), updatedAt: ago(100), author: 'you', body: 'Score: 12\nLinked: none\n\nLet signed-in users save a cart for later.', comments: 0 },
    { number: 201, title: 'Cart total off by a cent', state: 'OPEN', stateReason: '', labels: ['bug', 'needs-triage'], createdAt: ago(300), updatedAt: ago(60), author: 'dana', body: 'Repro: three items at 0.333.', comments: 2 },
  ],
  labels: [{ name: 'bug', color: 'd73a4a', description: '' }, { name: 'needs-triage', color: 'ededed', description: '' }],
}
const stubGone: Project = {
  ...stubWeb, slug: 'old-notes', name: 'you/old-notes', url: 'https://github.com/you/old-notes', description: 'STUB project: its folder is gone.', missing: true,
  local: { path: 'C:/scratch/old-notes', currentBranch: '', dirtyFiles: 0, defaultBranch: { name: 'main', ahead: 0, behind: 0 } },
  branches: [], commits: [], runs: [], prs: [], issues: [], labels: [],
}

type State = { projects: Project[]; actions: { at: string; action: string; input: string }[]; takenAt: string }
// STUB filler projects, so the recent-5 lists and the homepage's search and paging have something to do.
const FILLER = ['api-gateway', 'billing', 'blog', 'cli-tools', 'design-system', 'docs-site', 'dotfiles', 'etl-jobs', 'infra', 'mobile-app',
  'notebooks', 'payments', 'playground', 'reports', 'search', 'shop-admin', 'sso', 'status-page', 'terraform-modules', 'ui-kit',
  'video-encoder', 'webhooks', 'wiki', 'worker-queue', 'zig-experiments']
const fillers: Project[] = FILLER.map((name, i) => ({
  ...stubGone, missing: false, slug: name, name: `${i % 3 === 0 ? 'acme' : 'you'}/${name}`, url: `https://github.com/you/${name}`,
  description: 'STUB filler project.', lastUsedAt: ago(30 + i * 17),
  local: { path: `C:/work/${name}`, currentBranch: 'main', dirtyFiles: 0, defaultBranch: { name: 'main', ahead: 0, behind: i % 4 === 0 ? i % 5 + 1 : 0 } },
}))
real.lastUsedAt = ago(0.1); stubWeb.lastUsedAt = ago(3); stubGone.lastUsedAt = ago(400)

let state: State = { projects: [real, stubWeb, stubGone, ...fillers], actions: [], takenAt: snapshot.takenAt }
const listeners = new Set<() => void>()
const set = (next: State) => { state = next; listeners.forEach((l) => l()) }
export const useStore = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
export const getState = () => state

/** The n most recently used projects, newest first. */
export const recentProjects = (projects: Project[], n = 5) =>
  [...projects].sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '')).slice(0, n)

/** Opening a project marks it used (the server would write this to the registry). */
export const touchProject = (slug: string) => {
  const p = state.projects.find((x) => x.slug === slug)
  if (!p || (p.lastUsedAt && Date.now() - new Date(p.lastUsedAt).getTime() < 1000)) return
  set({ ...state, projects: state.projects.map((x) => (x.slug === slug ? { ...x, lastUsedAt: new Date().toISOString() } : x)) })
}

const updateProject = (slug: string, fn: (p: Project) => Project) =>
  ({ ...state, projects: state.projects.map((p) => (p.slug === slug ? fn(p) : p)) })

// --- The action registry stub. Same shape the real server would expose:
// a named action, its input, and a runner (tracker | gh | git; later skill | ai).
export type ActionName =
  | 'idea.add' | 'idea.edit' | 'idea.vote' | 'idea.setScore'
  | 'issue.file' | 'pr.approve' | 'pr.requestChanges' | 'repo.fastForward' | 'project.refresh'
export const ACTION_RUNNER: Record<ActionName, 'tracker' | 'gh' | 'git'> = {
  'idea.add': 'tracker', 'idea.edit': 'tracker', 'idea.vote': 'tracker', 'idea.setScore': 'tracker',
  'issue.file': 'gh', 'pr.approve': 'gh', 'pr.requestChanges': 'gh', 'repo.fastForward': 'git', 'project.refresh': 'gh',
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nextNumber = (p: Project) => Math.max(0, ...p.issues.map((i) => i.number), ...p.prs.map((x) => x.number)) + 1

export async function runAction(slug: string, action: ActionName, input: Record<string, unknown>): Promise<void> {
  await wait(350) // pretend the runner takes a moment, so pending states show
  const log = { at: new Date().toISOString(), action, input: JSON.stringify(input) }
  const p = state.projects.find((x) => x.slug === slug)!
  const withLog = (s: State) => ({ ...s, actions: [log, ...s.actions].slice(0, 50) })
  const editIdea = (id: number, fn: (i: Idea) => Idea) => updateProject(slug, (proj) => ({
    ...proj, issues: proj.issues.map((iss) => {
      const idea = ideaOf(iss); if (!idea || iss.number !== id) return iss
      const next = fn(idea); return { ...iss, title: next.name, body: ideaBody(next), updatedAt: log.at }
    }),
  }))
  switch (action) {
    case 'idea.vote': {
      const { id, delta } = input as { id: number; delta: number }
      set(withLog(editIdea(id, (i) => ({ ...i, score: Math.max(0, i.score + delta) }))))
      toast.success(`#${id} ${delta > 0 ? '+' : ''}${delta}`, { description: 'Score written through the tracker doc' }); return
    }
    case 'idea.setScore': {
      const { id, score } = input as { id: number; score: number }
      set(withLog(editIdea(id, (i) => ({ ...i, score: Math.max(0, Math.round(score)) }))))
      toast.success(`#${id} Score set to ${score}`); return
    }
    case 'idea.edit': {
      const { id, name, description, score } = input as { id: number; name: string; description: string; score: number }
      set(withLog(editIdea(id, (i) => ({ ...i, name, description, score }))))
      toast.success(`#${id} saved`); return
    }
    case 'idea.add': {
      const { name, description } = input as { name: string; description: string }
      const number = nextNumber(p)
      const issue: Issue = { number, title: name, state: 'OPEN', stateReason: '', labels: ['idea', 'idea:new'], createdAt: log.at, updatedAt: log.at, author: 'you', body: `Score: 0\nLinked: none\n\n${description}`, comments: 0 }
      set(withLog(updateProject(slug, (proj) => ({ ...proj, issues: [issue, ...proj.issues] }))))
      toast.success(`Added Idea #${number}`, { description: name }); return
    }
    case 'issue.file': {
      const { title, body, labels } = input as { title: string; body: string; labels: string[] }
      const number = nextNumber(p)
      const issue: Issue = { number, title, state: 'OPEN', stateReason: '', labels, createdAt: log.at, updatedAt: log.at, author: 'you', body, comments: 0 }
      set(withLog(updateProject(slug, (proj) => ({ ...proj, issues: [issue, ...proj.issues] }))))
      toast.success(`Filed #${number}`, { description: title }); return
    }
    case 'pr.approve':
    case 'pr.requestChanges': {
      const { number, body } = input as { number: number; body: string }
      const review: Review = { author: 'you', state: action === 'pr.approve' ? 'APPROVED' : 'CHANGES_REQUESTED', submittedAt: log.at, body }
      set(withLog(updateProject(slug, (proj) => ({
        ...proj, prs: proj.prs.map((pr) => pr.number === number ? { ...pr, reviewDecision: review.state, reviews: [...(pr.reviews ?? []), review] } : pr),
      }))))
      toast.success(action === 'pr.approve' ? `Approved #${number}` : `Requested changes on #${number}`); return
    }
    case 'repo.fastForward': {
      const { branch } = input as { branch: string }
      const b = p.branches.find((x) => x.name === branch)!
      if (p.local.dirtyFiles > 0 && branch === p.local.currentBranch) {
        set(withLog(state)); toast.error(`Can't update ${branch}`, { description: `${p.local.dirtyFiles} uncommitted changes in the working tree. Commit or stash them first.` }); return
      }
      if (b.ahead > 0 && b.behind > 0) {
        set(withLog(state)); toast.error(`Can't update ${branch}`, { description: `It has diverged: ${b.ahead} local, ${b.behind} remote commits. Merge or rebase it yourself.` }); return
      }
      set(withLog(updateProject(slug, (proj) => ({
        ...proj,
        branches: proj.branches.map((x) => (x.name === branch ? { ...x, behind: 0 } : x)),
        local: branch === proj.local.defaultBranch.name ? { ...proj.local, defaultBranch: { ...proj.local.defaultBranch, behind: 0 } } : proj.local,
      }))))
      toast.success(`Fast-forwarded ${branch}`, { description: `${b.behind} commits` }); return
    }
    case 'project.refresh': {
      set(withLog({ ...state, takenAt: log.at }))
      toast.info('Refreshed', { description: 'Re-read git and GitHub (stubbed)' }); return
    }
  }
}

// --- Next commands for an Idea, as the pane offers them (copy-only in v1).
export const nextCommands = (idea: Idea): string[] => {
  switch (idea.status) {
    case 'new': return [`/groom-idea ${idea.id}`, `/reject-idea ${idea.id}`]
    case 'grooming': case 'planning': return [`/to-spec-idea ${idea.id}`, `/to-tickets-idea ${idea.id}`, `/implement-idea ${idea.id}`]
    case 'has-spec': return [`/to-tickets-idea ${idea.id}`, `/implement-idea ${idea.id}`]
    case 'has-tickets': return [idea.linked.split(',').length === 1 && idea.linked !== 'none' ? `/implement-spec-idea ${idea.id}` : `/implement-idea ${idea.id}`]
    case 'rejected': return [`/edit-idea ${idea.id}`]
    default: return []
  }
}

export const relTime = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
