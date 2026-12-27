// Reads a project: git in its folder, and gh with the person's own login.
// Every read is a command through the runner, so tests answer them.

import { join } from 'node:path'

import { findCreateCommand, findRecordCommands } from '../../hooks/backlog.ts'
import {
  bodyParents,
  IDEA_STATUSES,
  ideaTickets,
  ideaCommands,
  ideaOf,
  ideaTrack,
  issueKind,
  issueTrack,
  parseJunit,
  prsForIdea,
  prsNaming,
  releaseTickets,
  sortIdeas,
  closedBy,
} from './derive.ts'
import type { NativeLink, NativeLinks } from './derive.ts'
import type { Deps, RunResult } from './deps.ts'
import { parseRemote, repoOf } from './registry.ts'
import { syncShippedScript } from './skills.ts'
import type { Entry } from './registry.ts'
import type {
  Branch,
  Commit,
  IdeaState,
  IdeaTickets,
  Issue,
  Label,
  LineComment,
  Local,
  PR,
  PrDetail,
  PrState,
  Project,
  ProjectSummary,
  Run,
  TestSummary,
  Waiting,
} from './types.ts'

// The artifact a project's CI publishes its JUnit-style test report as.
export const TEST_REPORT_ARTIFACT = 'test-report'
export const TRACKER_DOC = 'docs/agents/issue-tracker.md'

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

// A command that failed, with all it printed as its error.
export class CommandError extends Error {
  readonly argv: readonly string[]
  readonly cwd: string
  readonly stderr: string
  readonly isNotFound: boolean

  constructor(argv: readonly string[], cwd: string, result: RunResult) {
    super(`${argv.slice(0, 3).join(' ')}: ${firstLine(result.stderr) || `exit code ${result.code}`}`)
    this.argv = argv
    this.cwd = cwd
    this.stderr = result.stderr
    this.isNotFound = result.isNotFound === true
  }
}

const stdoutOf = (argv: string[], cwd: string, result: RunResult): string => {
  if (result.code !== 0) {
    throw new CommandError(argv, cwd, result)
  }

  return result.stdout
}

const ok = async (deps: Deps, cwd: string, argv: string[]): Promise<string> => stdoutOf(argv, cwd, await deps.run(argv, { cwd }))

// Its output, or `fallback` when it fails (no tag yet, no upstream, no CI).
const maybe = async (deps: Deps, cwd: string, argv: string[], fallback: string): Promise<string> => {
  const result = await deps.run(argv, { cwd })

  return result.code === 0 ? result.stdout : fallback
}

const json = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

export const fetchProject = (deps: Deps, path: string): Promise<string> =>
  maybe(deps, path, ['git', 'fetch', '--quiet', '--prune', 'origin'], '')

// The branch checked out, or HEAD when detached. Before the first commit HEAD
// names a branch that doesn't exist yet, which only symbolic-ref can read.
const currentBranch = async (deps: Deps, path: string): Promise<string> =>
  (await maybe(deps, path, ['git', 'rev-parse', '--abbrev-ref', 'HEAD'], '')) || ok(deps, path, ['git', 'symbolic-ref', '--short', 'HEAD'])

// How far the local default branch is ahead of and behind its GitHub copy.
const aheadBehind = async (deps: Deps, path: string, branch: string): Promise<{ ahead: number; behind: number }> => {
  const out = await maybe(deps, path, ['git', 'rev-list', '--left-right', '--count', `origin/${branch}...${branch}`], '0\t0')
  const [behind = 0, ahead = 0] = out.trim().split(/\s+/).map(Number)

  return { ahead, behind }
}

export const summarize = async (deps: Deps, entry: Entry): Promise<ProjectSummary> => {
  const missing = !(await deps.files.exists(entry.path))
  const counts = missing ? null : await aheadBehind(deps, entry.path, entry.defaultBranch)

  return {
    slug: entry.slug,
    name: entry.owner === '' ? entry.repo : `${entry.owner}/${entry.repo}`,
    path: entry.path,
    url: entry.url,
    missing,
    lastUsedAt: entry.lastUsedAt,
    behind: counts === null || counts.behind === 0 ? null : { branch: entry.defaultBranch, count: counts.behind },
  }
}

type RawPr = Omit<PR, 'author' | 'labels' | 'closes' | 'state'> & {
  state: PrState
  author: { login: string } | null
  labels: { name: string }[]
  closingIssuesReferences?: { number: number }[]
}

type RawIssue = Omit<Issue, 'author' | 'labels' | 'comments'> & {
  author: { login: string } | null
  labels: { name: string }[]
  comments: unknown[] | number
}

const PR_FIELDS =
  'number,title,state,author,headRefName,baseRefName,createdAt,updatedAt,mergedAt,additions,deletions,changedFiles,reviewDecision,isDraft,labels,body'
const CLOSING = 'closingIssuesReferences'
const ISSUE_FIELDS = 'number,title,state,stateReason,labels,createdAt,updatedAt,author,body,comments'
const RUN_FIELDS = 'databaseId,name,status,conclusion,headBranch,createdAt,displayTitle'

const listIssues = (deps: Deps, path: string) =>
  ok(deps, path, ['gh', 'issue', 'list', '--state', 'all', '--limit', '1000', '--json', ISSUE_FIELDS])
const listBranches = (deps: Deps, path: string) =>
  ok(deps, path, [
    'git',
    'for-each-ref',
    'refs/heads',
    '--sort=-committerdate',
    '--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)%09%(committerdate:iso8601-strict)%09%(subject)',
  ])

const readPrs = (raws: RawPr[]): PR[] =>
  raws.map(raw => {
    const pr = {
      ...raw,
      author: raw.author?.login ?? 'ghost',
      labels: raw.labels.map(label => label.name),
      body: raw.body ?? '',
      reviewDecision: raw.reviewDecision ?? '',
      mergedAt: raw.mergedAt ?? null,
      closes: (raw.closingIssuesReferences ?? []).map(issue => issue.number),
    }
    const { closingIssuesReferences: _drop, ...rest } = pr

    return { ...rest, closes: closedBy(rest) }
  })

type GqlClosing = { number: number; closingIssuesReferences?: { nodes?: { number: number }[] } | null }
type GqlPrs = { data?: { repository?: { pullRequests?: { nodes?: GqlClosing[]; pageInfo?: { hasNextPage: boolean; endCursor: string } } } | null } }

// The newest 200 PRs, as `gh pr list` reads below: two pages of 100.
const CLOSING_PAGES = 2

// Which Issues each PR closes, by PR number, from GraphQL. What it can't read
// is left out: "Closes #n" in a PR's text still counts (closedBy).
const readClosing = async (deps: Deps, entry: Entry): Promise<Map<number, { number: number }[]>> => {
  const closing = new Map<number, { number: number }[]>()
  const query = `query($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) { pullRequests(first: 100, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number ${CLOSING}(first: 100) { nodes { number } } } pageInfo { hasNextPage endCursor } } } }`
  let after: string[] = []

  for (let page = 0; page < CLOSING_PAGES; page += 1) {
    const out = await maybe(deps, entry.path, ['gh', 'api', 'graphql', '-f', `query=${query}`, '-f', `owner=${entry.owner}`, '-f', `name=${entry.repo}`, ...after], '')
    const prs = json<GqlPrs>(out, {}).data?.repository?.pullRequests

    prs?.nodes?.forEach(node => closing.set(node.number, node.closingIssuesReferences?.nodes ?? []))

    if (!prs?.pageInfo?.hasNextPage) {
      break
    }

    after = ['-f', `after=${prs.pageInfo.endCursor}`]
  }

  return closing
}

const listPrs = async (deps: Deps, entry: Entry): Promise<PR[]> => {
  const list = (fields: string) => ['gh', 'pr', 'list', '--state', 'all', '--limit', '200', '--json', fields]
  const argv = list(`${PR_FIELDS},${CLOSING}`)
  const result = await deps.run(argv, { cwd: entry.path })

  // An older gh (2.54, say) has no such field and refuses the whole read.
  if (result.code !== 0 && result.stderr.includes(`Unknown JSON field: "${CLOSING}"`)) {
    const [out, closing] = await Promise.all([ok(deps, entry.path, list(PR_FIELDS)), readClosing(deps, entry)])

    return readPrs(json<RawPr[]>(out, []).map(raw => ({ ...raw, closingIssuesReferences: closing.get(raw.number) })))
  }

  return readPrs(json<RawPr[]>(stdoutOf(argv, entry.path, result), []))
}

const readIssues = (out: string): Issue[] =>
  json<RawIssue[]>(out, []).map(raw => ({
    ...raw,
    author: raw.author?.login ?? 'ghost',
    labels: raw.labels.map(label => label.name),
    body: raw.body ?? '',
    stateReason: raw.stateReason ?? '',
    comments: Array.isArray(raw.comments) ? raw.comments.length : raw.comments,
  }))

const readBranches = (out: string): Branch[] =>
  out
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const [name = '', upstream = '', track = '', date = '', subject = ''] = line.split('\t')

      return {
        name,
        upstream: upstream === '' ? null : upstream,
        gone: track.includes('gone'),
        ahead: Number(track.match(/ahead (\d+)/)?.[1] ?? 0),
        behind: Number(track.match(/behind (\d+)/)?.[1] ?? 0),
        date,
        subject,
      }
    })

const readCommits = (out: string): Commit[] =>
  out
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => {
      const [sha = '', author = '', date = '', subject = ''] = line.split('\t')

      return { sha, author, date, subject }
    })

// The test report of the default branch's latest CI run: the JUnit-style
// XML its `test-report` artifact holds; null when it published none.
const readTests = async (deps: Deps, path: string, run: Run | undefined): Promise<TestSummary | null> => {
  if (run === undefined) {
    return null
  }

  const dir = await deps.files.tempDir()

  try {
    const result = await deps.run(['gh', 'run', 'download', String(run.id), '-n', TEST_REPORT_ARTIFACT, '-D', dir], { cwd: path })

    if (result.code !== 0) {
      return null
    }

    const reports = await Promise.all(
      (await deps.files.list(dir)).filter(file => file.toLowerCase().endsWith('.xml')).map(file => deps.files.read(file)),
    )

    return parseJunit(reports, { title: `${run.name} on ${run.headBranch} · ${run.displayTitle}`, at: run.createdAt })
  } finally {
    await deps.files.remove(dir)
  }
}

// Where a project named its releases repo before the tracker doc did, as
// {"releases": "<owner>/<repo>"}; still read until setup is run again.
export const UI_CONFIG = '.dev-skills-ui.json'

const readOr = async (deps: Deps, path: string, fallback: string): Promise<string> => {
  try {
    return await deps.files.read(path)
  } catch {
    return fallback
  }
}

// The separate repo a project publishes its releases to: the tracker doc's
// **Releases repo** line, else UI_CONFIG; null when it names none.
export const releasesRepo = async (deps: Deps, path: string): Promise<string | null> => {
  const named = (await readOr(deps, join(path, TRACKER_DOC), '')).match(/^\W*\*\*Releases repo\*\*:\s*`?([\w.-]+\/[\w.-]+)/m)?.[1]

  if (named !== undefined) {
    return named
  }

  const old = json<{ releases?: unknown } | null>(await readOr(deps, join(path, UI_CONFIG), ''), null)?.releases

  return typeof old === 'string' && /^[\w.-]+\/[\w.-]+$/.test(old) ? old : null
}

// That repo's newest published release, pre-releases included; null when
// there is no such repo or it can't be read, so the local tag counts.
const publishedRelease = async (deps: Deps, path: string): Promise<{ tag: string; date: string } | null> => {
  const repo = await releasesRepo(deps, path)

  if (repo === null) {
    return null
  }

  const out = await maybe(deps, path, ['gh', 'release', 'list', '--repo', repo, '--limit', '50', '--json', 'tagName,publishedAt,isDraft'], '[]')
  const newest = json<{ tagName: string; publishedAt: string | null; isDraft: boolean }[]>(out, [])
    .filter(release => !release.isDraft && release.publishedAt !== null)
    .sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime())[0]

  return newest === undefined ? null : { tag: newest.tagName, date: newest.publishedAt ?? '' }
}

// One Idea as GitHub has it now, or null when the Issue isn't an Idea. A
// closed one with no status was merged into another.
// An Idea as loadIdea reads it: its state, and whether it was merged into
// another Idea (closed with no status), which leaves it nothing to check.
// `base` is its title and body as read, for a write that keeps the rest.
export type FoundIdea = IdeaState & { isMergedAway: boolean; base: { title: string; body: string } }

export const loadIdea = async (deps: Deps, entry: Entry, id: number): Promise<FoundIdea | null> => {
  const out = await ok(deps, entry.path, ['gh', 'issue', 'view', String(id), '--json', ISSUE_FIELDS])
  const [issue] = readIssues(`[${out}]`)
  const idea = issue === undefined ? null : ideaOf(issue)

  if (issue === undefined || idea === null) {
    return null
  }

  const statuses = IDEA_STATUSES.filter(status => issue.labels.includes(`idea:${status}`))
  const isOpen = issue.state !== 'CLOSED'

  return { statuses, isOpen, linked: idea.linked, isMergedAway: statuses.length === 0 && !isOpen, base: idea.base }
}

// The labels of the repo that Ideas use.
export const ideaLabels = async (deps: Deps, entry: Entry): Promise<string[]> => {
  const out = await ok(deps, entry.path, ['gh', 'label', 'list', '--search', 'idea', '--limit', '200', '--json', 'name'])

  return json<{ name: string }[]>(out, []).map(label => label.name)
}

// What keeps the UI from the tracker, in words, or null. It names only the
// problem: the Status page's setup button sits beside it, and the Ideas
// pages link to that button.
const trackerProblem = async (deps: Deps, path: string): Promise<string | null> => {
  let doc: string

  try {
    doc = await deps.files.read(join(path, TRACKER_DOC))
  } catch {
    return `No ${TRACKER_DOC} here.`
  }

  return findRecordCommands(doc) === null || findCreateCommand(doc) === null
    ? "This tracker's Read, Edit and Create lines aren't single commands the UI can run."
    : null
}

export const loadProject = async (deps: Deps, entry: Entry, options: { fetch: boolean }): Promise<Project> => {
  if (options.fetch && (await deps.files.exists(entry.path))) {
    await fetchProject(deps, entry.path)
  }

  const summary = await summarize(deps, entry)
  const empty: Project = {
    ...summary,
    local: { path: entry.path, currentBranch: '', dirtyFiles: 0, defaultBranch: { name: entry.defaultBranch, ahead: 0, behind: 0 } },
    branches: [],
    commits: [],
    runs: [],
    prs: [],
    issues: [],
    ideas: [],
    labels: [],
    release: { since: null, rows: [], merged: 0, untracked: [] },
    tests: null,
    trackerProblem: null,
  }

  if (summary.missing) {
    return empty
  }

  const path = entry.path
  const main = entry.defaultBranch

  const [current, status, counts, branchOut, commitOut, runOut, prs, issueOut, labelOut, tag, problem] = await Promise.all([
    currentBranch(deps, path),
    ok(deps, path, ['git', 'status', '--porcelain']),
    aheadBehind(deps, path, main),
    listBranches(deps, path),
    maybe(deps, path, ['git', 'log', `origin/${main}`, '-12', '--format=%h%x09%an%x09%aI%x09%s'], ''),
    maybe(deps, path, ['gh', 'run', 'list', '--branch', main, '--limit', '10', '--json', RUN_FIELDS], '[]'),
    listPrs(deps, entry),
    listIssues(deps, path),
    maybe(deps, path, ['gh', 'label', 'list', '--limit', '200', '--json', 'name,color,description'], '[]'),
    maybe(deps, path, ['git', 'describe', '--tags', '--abbrev=0', `origin/${main}`], ''),
    trackerProblem(deps, path),
  ])

  const local: Local = {
    path,
    currentBranch: current.trim(),
    dirtyFiles: status.split(/\r?\n/).filter(Boolean).length,
    defaultBranch: { name: main, ...counts },
  }
  const runs: Run[] = json<(Omit<Run, 'id'> & { databaseId: number })[]>(runOut, []).map(({ databaseId, ...run }) => ({
    id: databaseId,
    ...run,
  }))
  const rawIssues = readIssues(issueOut)
  const branches = readBranches(branchOut)
  const tagName = tag.trim()
  const since =
    (await publishedRelease(deps, path)) ??
    (tagName === '' ? null : { tag: tagName, date: (await maybe(deps, path, ['git', 'log', '-1', '--format=%cI', tagName], '')).trim() })

  const bareIdeas = rawIssues.map(ideaOf).filter(idea => idea !== null)
  const linkedFromIdeas = new Set(bareIdeas.flatMap(idea => idea.linked))
  const kindOf = (issue: Issue) => issueKind(issue, linkedFromIdeas)
  const ideas = sortIdeas(
    bareIdeas.map(idea => ({
      ...idea,
      track: ideaTrack(idea.status, idea.linked),
      prs: prsForIdea(prs, idea.id, idea.linked),
      commands: ideaCommands(idea.id, idea.status, idea.linked),
    })),
  )
  const issues = rawIssues.map(issue => {
    const idea = ideas.find(one => one.id === issue.number)
    const pr = prsNaming(prs, issue.number)[0]

    return {
      ...issue,
      kind: kindOf(issue),
      pr: idea === undefined ? (pr?.number ?? null) : null,
      track: idea?.track ?? issueTrack(issue, pr, branches),
    }
  })

  return {
    ...summary,
    behind: counts.behind === 0 ? null : { branch: main, count: counts.behind },
    local,
    branches,
    commits: readCommits(commitOut),
    runs,
    prs,
    issues,
    ideas,
    labels: json<Label[]>(labelOut, []),
    release: releaseTickets(prs, rawIssues, ideas, kindOf, since),
    // A run still going has no report yet: read the latest finished one.
    tests: await readTests(deps, path, runs.find(run => run.status === 'completed')),
    trackerProblem: problem,
  }
}

// How many changes the sync-shipped script would make, from its preview,
// which writes nothing. Read on its own: it takes a few seconds, and the
// project shouldn't wait for it.
export const loadWaiting = async (deps: Deps, entry: Entry): Promise<Waiting> => {
  const result = await deps.run([process.execPath, syncShippedScript(deps.pluginRoot), '--preview', '--json'], { cwd: entry.path })

  if (result.code !== 0) {
    return { count: null, problem: firstLine(result.stderr).replace(/^sync-shipped: /, '') || `exit code ${result.code}` }
  }

  const changes = json<{ changes?: unknown } | null>(result.stdout, null)?.changes

  return Array.isArray(changes) ? { count: changes.length, problem: null } : { count: null, problem: "the check's answer couldn't be read" }
}

type GqlNumbers = { nodes?: { number: number }[] } | null
type GqlIssue = { subIssues?: { nodes?: { number: number; blockedBy?: GqlNumbers }[] } | null; blockedBy?: GqlNumbers } | null

// GitHub's native sub-issues and issue dependencies of `numbers` (and the
// dependencies of their sub-issues), in one GraphQL read. Empty when the
// project has no GitHub repo or GitHub won't answer: body links still count.
const readNativeLinks = async (deps: Deps, entry: Entry, numbers: readonly number[]): Promise<NativeLinks> => {
  const links = new Map<number, NativeLink>()

  if (entry.owner === '' || entry.repo === '' || numbers.length === 0) {
    return links
  }

  const blocked = 'blockedBy(first: 100) { nodes { number } }'
  const fields = numbers
    .map(n => `i${n}: issue(number: ${n}) { ${blocked} subIssues(first: 100) { nodes { number ${blocked} } } }`)
    .join(' ')
  const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`
  const out = await maybe(deps, entry.path, ['gh', 'api', 'graphql', '-f', `query=${query}`, '-f', `owner=${entry.owner}`, '-f', `name=${entry.repo}`], '')
  const repository = json<{ data?: { repository?: Record<string, GqlIssue> | null } }>(out, {}).data?.repository ?? {}
  const numbersOf = (list: GqlNumbers | undefined) => (list?.nodes ?? []).map(node => node.number)
  const add = (n: number, children: number[], blockedBy: number[]) => {
    const known = links.get(n) ?? { children: [], blockedBy: [] }

    links.set(n, { children: [...known.children, ...children], blockedBy: [...known.blockedBy, ...blockedBy] })
  }

  for (const n of numbers) {
    const node = repository[`i${n}`]
    const children = node?.subIssues?.nodes ?? []

    add(n, children.map(child => child.number), numbersOf(node?.blockedBy))
    children.forEach(child => add(child.number, [], numbersOf(child.blockedBy)))
  }

  return links
}

export class NotFound extends Error {}

// An Idea's tickets, read only when its page opens: the native links cost a
// GraphQL call the project load doesn't make.
export const loadIdeaTickets = async (deps: Deps, entry: Entry, id: number): Promise<IdeaTickets> => {
  const path = entry.path
  const [prs, issueOut, branchOut] = await Promise.all([
    listPrs(deps, entry),
    listIssues(deps, path),
    listBranches(deps, path),
  ])
  const issues = readIssues(issueOut)
  const idea = issues.map(ideaOf).find(one => one?.id === id)

  if (idea === undefined || idea === null) {
    throw new NotFound(`No Idea #${id}.`)
  }

  // Children that name a linked Issue in their body: their native blockers count too.
  const bodyChildren = issues.filter(one => bodyParents(one.body).some(n => idea.linked.includes(n))).map(one => one.number)
  const native = await readNativeLinks(deps, entry, [...new Set([...idea.linked, ...bodyChildren])])

  return ideaTickets(idea, issues, prs, readBranches(branchOut), native)
}

type RawView = {
  comments: { author: { login: string } | null; createdAt: string; body: string }[]
  reviews: { author: { login: string } | null; state: string; submittedAt: string; body: string }[]
  files: { path: string; additions: number; deletions: number }[]
}

type RawLineComment = { path: string; line: number | null; original_line: number | null; user: { login: string } | null; body: string; created_at: string }

export const loadPrDetail = async (deps: Deps, entry: Entry, number: number): Promise<PrDetail> => {
  const path = entry.path
  const [view, diff, lines] = await Promise.all([
    ok(deps, path, ['gh', 'pr', 'view', String(number), '--json', 'comments,reviews,files']),
    maybe(deps, path, ['gh', 'pr', 'diff', String(number)], ''),
    maybe(deps, path, ['gh', 'api', `repos/${repoOf(entry)}/pulls/${number}/comments`, '--paginate'], '[]'),
  ])
  const raw = json<RawView>(view, { comments: [], reviews: [], files: [] })
  // --paginate joins pages as `][`.
  const lineComments: LineComment[] = json<RawLineComment[]>(lines.replace(/\]\s*\[/g, ','), []).map(comment => ({
    path: comment.path,
    line: comment.line ?? comment.original_line ?? 0,
    author: comment.user?.login ?? 'ghost',
    body: comment.body,
    createdAt: comment.created_at,
  }))

  return {
    number,
    comments: raw.comments.map(comment => ({ author: comment.author?.login ?? 'ghost', createdAt: comment.createdAt, body: comment.body })),
    reviews: raw.reviews.map(review => ({
      author: review.author?.login ?? 'ghost',
      state: review.state,
      submittedAt: review.submittedAt,
      body: review.body,
    })),
    files: raw.files,
    lineComments,
    diff,
  }
}

// What the registry keeps about the repo in `path`: owner, repo, URL and
// default branch, from gh, else from the git remote.
export const identify = async (
  deps: Deps,
  path: string,
): Promise<Omit<Entry, 'slug' | 'lastUsedAt'>> => {
  const view = json<{ nameWithOwner?: string; url?: string; defaultBranchRef?: { name?: string } } | null>(
    await maybe(deps, path, ['gh', 'repo', 'view', '--json', 'nameWithOwner,url,defaultBranchRef'], ''),
    null,
  )
  const [owner = '', repo = ''] = (view?.nameWithOwner ?? '').split('/')

  if (owner !== '' && repo !== '') {
    // An empty repo's default branch has the name ''.
    return { path, owner, repo, url: view?.url ?? `https://github.com/${owner}/${repo}`, defaultBranch: view?.defaultBranchRef?.name || 'main' }
  }

  const head = (await maybe(deps, path, ['git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], '')).trim()
  const remote = parseRemote(await maybe(deps, path, ['git', 'remote', 'get-url', 'origin'], ''))
  const folder = path.replaceAll('\\', '/').replace(/\/+$/, '').split('/').pop() ?? 'project'
  const defaultBranch = head.replace(/^origin\//, '') || 'main'

  return remote === null
    ? { path, owner: '', repo: folder, url: '', defaultBranch }
    : { path, ...remote, url: `https://github.com/${remote.owner}/${remote.repo}`, defaultBranch }
}
