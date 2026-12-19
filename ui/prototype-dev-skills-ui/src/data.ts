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
  mergedAt?: string | null
  /** Issues the PR closes on merge (GitHub's closing references). */
  closes?: number[]
}
export type Issue = { number: number; title: string; state: string; stateReason: string; labels: string[]; createdAt: string; updatedAt: string; author: string; body: string; comments: number }
export type Label = { name: string; color: string; description: string }
export type Local = { path: string; currentBranch: string; dirtyFiles: number; defaultBranch: { name: string; ahead: number; behind: number } }
export type Project = {
  slug: string; name: string; url: string; description: string; missing?: boolean; stub?: boolean
  /** When this project was last opened in the UI; the server would keep it in the registry. */
  lastUsedAt?: string
  local: Local; branches: Branch[]; commits: Commit[]; runs: Run[]; prs: PR[]; issues: Issue[]; labels: Label[]
  /** The newest tag on the default branch; null when there has never been one. */
  release?: { tag: string; date: string } | null
  /** Test results from the latest CI run on the default branch; null when CI reports none. */
  tests?: TestSummary | null
}
export type TestSummary = { total: number; passed: number; failed: number; skipped: number; run: string; at: string; failures: { name: string; file: string }[] }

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
const DIFF_226 = "diff --git a/src/orders/lookup.ts b/src/orders/lookup.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/orders/lookup.ts\n@@ -0,0 +1,13 @@\n+import { db } from '../db'\n+\n+/** A guest finds an order with the email they used and the code from the receipt. */\n+export async function lookupGuestOrder(email: string, code: string) {\n+  const order = await db.orders.findFirst({ where: { guestEmail: email.toLowerCase(), lookupCode: code } })\n+  if (!order) return null\n+  return {\n+    id: order.id,\n+    status: order.status,\n+    items: order.items,\n+    total: order.total,\n+  }\n+}\ndiff --git a/src/routes/checkout.ts b/src/routes/checkout.ts\n--- a/src/routes/checkout.ts\n+++ b/src/routes/checkout.ts\n@@ -12,4 +12,6 @@ export const checkoutRoutes = router()\n checkoutRoutes.post('/checkout', requireCart, placeOrder)\n-checkoutRoutes.get('/orders/:id', requireUser, showOrder)\n+checkoutRoutes.get('/orders/:id', requireUser, showOrder)\n+// Guests have no account: they look an order up by email and receipt code.\n+checkoutRoutes.post('/orders/lookup', rateLimit(5), lookupOrder)\n \n"
const stubWeb: Project = {
  slug: 'web-app', name: 'acme/web-app', url: 'https://github.com/acme/web-app', description: 'STUB project: exercises behind, diverged and dirty states.', stub: true,
  local: { path: 'C:/work/web-app', currentBranch: 'checkout-flow', dirtyFiles: 3, defaultBranch: { name: 'main', ahead: 0, behind: 7 } },
  branches: [
    { name: 'main', upstream: 'origin/main', gone: false, ahead: 0, behind: 7, date: ago(30), subject: 'Bump deps' },
    { name: 'checkout-flow', upstream: 'origin/checkout-flow', gone: false, ahead: 2, behind: 3, date: ago(2), subject: 'WIP: address form' },
    { name: 'fix-cart-total', upstream: 'origin/fix-cart-total', gone: false, ahead: 0, behind: 1, date: ago(50), subject: 'Round cart totals' },
    { name: 'old-spike', upstream: 'origin/old-spike', gone: true, ahead: 0, behind: 0, date: ago(900), subject: 'Spike: edge cache' },
    { name: 'local-only', upstream: null, gone: false, ahead: 4, behind: 0, date: ago(5), subject: 'Try new router' },
    { name: 'guest-lookup-223', upstream: 'origin/guest-lookup-223', gone: false, ahead: 0, behind: 0, date: ago(6), subject: 'Order lookup by email and code' },
    { name: 'guest-convert-224', upstream: 'origin/guest-convert-224', gone: false, ahead: 0, behind: 2, date: ago(8), subject: 'WIP: convert guest to account' },
    { name: 'gift-cards-231', upstream: null, gone: false, ahead: 1, behind: 0, date: ago(12), subject: 'Gift card balance model' },
  ],
  commits: [
    { sha: 'a1b2c3d', author: 'dana', date: ago(1), subject: 'Merge #212: payment retries' },
    { sha: 'e4f5a6b', author: 'li', date: ago(4), subject: 'Fix flaky checkout test' },
    { sha: 'c7d8e9f', author: 'dana', date: ago(9), subject: 'Bump deps' },
  ],
  runs: [{ name: 'CI', status: 'completed', conclusion: 'failure', headBranch: 'main', createdAt: ago(1), displayTitle: 'Merge #212: payment retries' }],
  prs: [
    { number: 214, title: 'Checkout: address form', state: 'OPEN', author: 'you', headRefName: 'checkout-flow', baseRefName: 'main', createdAt: ago(20), updatedAt: ago(2), additions: 120, deletions: 8, changedFiles: 4, reviewDecision: 'REVIEW_REQUIRED', isDraft: true, labels: [], body: 'Draft.' },
    { number: 227, title: 'Guest checkout: convert a guest to an account', state: 'OPEN', author: 'you', headRefName: 'guest-convert-224', baseRefName: 'main', createdAt: ago(10), updatedAt: ago(8), additions: 64, deletions: 3, changedFiles: 3, reviewDecision: 'REVIEW_REQUIRED', isDraft: true, labels: [], body: 'Part of #220. Closes #224.\n\nStill needs the password step.' },
    { number: 226, title: 'Guest checkout: order lookup by email and code', state: 'OPEN', author: 'li', headRefName: 'guest-lookup-223', baseRefName: 'main', createdAt: ago(30), updatedAt: ago(6), additions: 15, deletions: 1, changedFiles: 2, reviewDecision: 'APPROVED', isDraft: false, labels: [], body: 'Closes #223.\n\nRate-limited to 5 tries a minute.',
      files: [{ path: 'src/orders/lookup.ts', additions: 13, deletions: 0 }, { path: 'src/routes/checkout.ts', additions: 2, deletions: 1 }], diff: DIFF_226,
      comments: [{ author: 'dana', createdAt: ago(20), body: 'Should the code be case-insensitive?' }, { author: 'li', createdAt: ago(18), body: 'Codes are digits only, so no.' }],
      reviews: [{ author: 'dana', state: 'APPROVED', submittedAt: ago(6), body: 'Looks good.' }] },
    { number: 228, title: 'Guest checkout: account from order (first try)', state: 'CLOSED', author: 'you', headRefName: 'guest-account-old', baseRefName: 'main', createdAt: ago(200), updatedAt: ago(150), additions: 210, deletions: 40, changedFiles: 9, reviewDecision: 'CHANGES_REQUESTED', isDraft: false, labels: [], body: 'For #224. Superseded by a smaller approach.' },
    { number: 225, title: 'Guest checkout: email-only checkout form', state: 'MERGED', author: 'li', headRefName: 'guest-form-222', baseRefName: 'main', createdAt: ago(120), updatedAt: ago(90), additions: 88, deletions: 20, changedFiles: 5, reviewDecision: 'APPROVED', isDraft: false, labels: [], body: 'Closes #222.', mergedAt: ago(90), closes: [222] },
    { number: 212, title: 'Retry declined payments once', state: 'MERGED', author: 'dana', headRefName: 'payment-retries', baseRefName: 'main', createdAt: ago(80), updatedAt: ago(1), additions: 42, deletions: 9, changedFiles: 3, reviewDecision: 'APPROVED', isDraft: false, labels: ['bug'], body: 'Fixes #209.', mergedAt: ago(1), closes: [209] },
    { number: 211, title: 'Bump deps', state: 'MERGED', author: 'dana', headRefName: 'deps-dec', baseRefName: 'main', createdAt: ago(12), updatedAt: ago(9), additions: 30, deletions: 30, changedFiles: 2, reviewDecision: 'APPROVED', isDraft: false, labels: [], body: 'Routine.', mergedAt: ago(9), closes: [] },
    { number: 242, title: 'Express pay buttons on the cart', state: 'MERGED', author: 'dana', headRefName: 'express-pay-241', baseRefName: 'main', createdAt: ago(500), updatedAt: ago(450), additions: 140, deletions: 12, changedFiles: 6, reviewDecision: 'APPROVED', isDraft: false, labels: [], body: 'Closes #241.', mergedAt: ago(450), closes: [241] },
    { number: 213, title: 'Round cart totals to cents', state: 'OPEN', author: 'li', headRefName: 'fix-cart-total', baseRefName: 'main', createdAt: ago(60), updatedAt: ago(50), additions: 6, deletions: 2, changedFiles: 1, reviewDecision: 'CHANGES_REQUESTED', isDraft: false, labels: ['bug'], body: 'Fixes #201.' },
  ],
  issues: [
    { number: 220, title: "Guest checkout", state: 'OPEN', stateReason: '', labels: ["idea", "idea:development"], createdAt: ago(400), updatedAt: ago(360), author: 'you', body: "Score: 31\nLinked: #221, #222, #223, #224\n\nLet people buy without making an account, and find their order later by email.", comments: 0 },
    { number: 221, title: "Spec: guest checkout", state: 'OPEN', stateReason: '', labels: [], createdAt: ago(350), updatedAt: ago(310), author: 'you', body: "Spec for Idea #220.\n\n## Problem\nA third of carts are abandoned at the sign-up step.", comments: 0 },
    { number: 222, title: "Guest checkout: email-only checkout form", state: 'CLOSED', stateReason: 'COMPLETED', labels: ["ready-for-agent"], createdAt: ago(300), updatedAt: ago(260), author: 'you', body: "Part of #220.", comments: 0 },
    { number: 223, title: "Guest checkout: order lookup by email and code", state: 'OPEN', stateReason: '', labels: ["ready-for-agent"], createdAt: ago(300), updatedAt: ago(260), author: 'you', body: "Part of #220.", comments: 0 },
    { number: 224, title: "Guest checkout: convert a guest to an account", state: 'OPEN', stateReason: '', labels: ["ready-for-agent"], createdAt: ago(300), updatedAt: ago(260), author: 'you', body: "Part of #220.", comments: 0 },
    { number: 230, title: "Gift cards", state: 'OPEN', stateReason: '', labels: ["idea", "idea:has-tickets"], createdAt: ago(260), updatedAt: ago(220), author: 'you', body: "Score: 9\nLinked: #231, #232\n\nSell and redeem gift cards at checkout.", comments: 0 },
    { number: 231, title: "Gift cards: balance model", state: 'OPEN', stateReason: '', labels: ["ready-for-agent"], createdAt: ago(200), updatedAt: ago(160), author: 'you', body: "Part of #230.", comments: 0 },
    { number: 232, title: "Gift cards: redeem at checkout", state: 'OPEN', stateReason: '', labels: ["ready-for-agent"], createdAt: ago(200), updatedAt: ago(160), author: 'you', body: "Part of #230.", comments: 0 },
    { number: 235, title: "Wishlist sharing", state: 'CLOSED', stateReason: 'NOT_PLANNED', labels: ["idea", "idea:rejected"], createdAt: ago(600), updatedAt: ago(560), author: 'you', body: "Score: 2\nLinked: none\n\nShare a wishlist by link. Rejected: low demand.", comments: 0 },
    { number: 240, title: "Express pay buttons", state: 'CLOSED', stateReason: 'COMPLETED', labels: ["idea", "idea:done"], createdAt: ago(700), updatedAt: ago(660), author: 'you', body: "Score: 18\nLinked: #241\n\nApple Pay and Google Pay on the cart page.", comments: 0 },
    { number: 241, title: "Express pay buttons on the cart", state: 'CLOSED', stateReason: 'COMPLETED', labels: ["ready-for-agent"], createdAt: ago(600), updatedAt: ago(560), author: 'you', body: "Part of #240.", comments: 0 },
    { number: 245, title: "Dark mode for the receipt email", state: 'CLOSED', stateReason: 'NOT_PLANNED', labels: ["needs-triage"], createdAt: ago(150), updatedAt: ago(110), author: 'you', body: "Most mail clients ignore it.", comments: 0 },
    { number: 215, title: 'Saved carts', state: 'OPEN', stateReason: '', labels: ['idea', 'idea:new'], createdAt: ago(100), updatedAt: ago(100), author: 'you', body: 'Score: 12\nLinked: none\n\nLet signed-in users save a cart for later.', comments: 0 },
    { number: 209, title: 'Declined cards are never retried', state: 'CLOSED', stateReason: 'COMPLETED', labels: ['bug'], createdAt: ago(160), updatedAt: ago(1), author: 'li', body: 'A soft decline should be retried once.', comments: 1 },
    { number: 201, title: 'Cart total off by a cent', state: 'OPEN', stateReason: '', labels: ['bug', 'needs-triage'], createdAt: ago(300), updatedAt: ago(60), author: 'dana', body: 'Repro: three items at 0.333.', comments: 2 },
  ],
  labels: [{ name: 'bug', color: 'd73a4a', description: '' }, { name: 'needs-triage', color: 'ededed', description: '' }, { name: 'ready-for-agent', color: '0e8a16', description: '' }],
  release: { tag: 'v2.4.0', date: ago(200) },
  tests: { total: 412, passed: 405, failed: 4, skipped: 3, run: 'CI on main · a1b2c3d', at: ago(1), failures: [
    { name: 'checkout › retries a soft decline once', file: 'test/checkout.test.ts' },
    { name: 'checkout › gives up after one retry', file: 'test/checkout.test.ts' },
    { name: 'cart › rounds totals to cents', file: 'test/cart.test.ts' },
    { name: 'orders › guest lookup is rate limited', file: 'test/orders.test.ts' },
  ] },
}
const stubGone: Project = {
  ...stubWeb, slug: 'old-notes', name: 'you/old-notes', url: 'https://github.com/you/old-notes', description: 'STUB project: its folder is gone.', missing: true,
  local: { path: 'C:/scratch/old-notes', currentBranch: '', dirtyFiles: 0, defaultBranch: { name: 'main', ahead: 0, behind: 0 } },
  branches: [], commits: [], runs: [], prs: [], issues: [], labels: [], release: null, tests: null,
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
