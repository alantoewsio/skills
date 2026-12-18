// Reads a project: git in its folder, and gh with the person's own login.
// Every read is a command through the runner, so tests answer them.

import { join } from 'node:path'

import { findCreateCommand, findRecordCommands } from '../../hooks/backlog.ts'
import {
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
import type { Deps, RunResult } from './deps.ts'
import { parseRemote } from './registry.ts'
import type { Entry } from './registry.ts'
import type {
  Branch,
  Commit,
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
} from './types.ts'

// The artifact a project's CI publishes its JUnit-style test report as.
export const TEST_REPORT_ARTIFACT = 'test-report'
export const TRACKER_DOC = 'docs/agents/issue-tracker.md'

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

export class CommandError extends Error {}

const ok = async (deps: Deps, cwd: string, argv: string[]): Promise<string> => {
  const result: RunResult = await deps.run(argv, { cwd })

  if (result.code !== 0) {
    throw new CommandError(`${argv.slice(0, 3).join(' ')}: ${firstLine(result.stderr) || `exit code ${result.code}`}`)
  }

  return result.stdout
}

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
  'number,title,state,author,headRefName,baseRefName,createdAt,updatedAt,mergedAt,additions,deletions,changedFiles,reviewDecision,isDraft,labels,body,closingIssuesReferences'
const ISSUE_FIELDS = 'number,title,state,stateReason,labels,createdAt,updatedAt,author,body,comments'
const RUN_FIELDS = 'databaseId,name,status,conclusion,headBranch,createdAt,displayTitle'

export const readPrs = (out: string): PR[] =>
  json<RawPr[]>(out, []).map(raw => {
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

// A project that publishes its releases to a separate repo names it in
// UI_CONFIG as {"releases": "<owner>/<repo>"}. Its last release is then that
// repo's newest published release, pre-releases included; null when the
// project names none or the repo can't be read, so the local tag counts.
export const UI_CONFIG = '.dev-skills-ui.json'

const publishedRelease = async (deps: Deps, path: string): Promise<{ tag: string; date: string } | null> => {
  let repo: unknown

  try {
    repo = (JSON.parse(await deps.files.read(join(path, UI_CONFIG))) as { releases?: unknown }).releases
  } catch {
    return null
  }

  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    return null
  }

  const out = await maybe(deps, path, ['gh', 'release', 'list', '--repo', repo, '--limit', '50', '--json', 'tagName,publishedAt,isDraft'], '[]')
  const newest = json<{ tagName: string; publishedAt: string | null; isDraft: boolean }[]>(out, [])
    .filter(release => !release.isDraft && release.publishedAt !== null)
    .sort((a, b) => new Date(b.publishedAt ?? 0).getTime() - new Date(a.publishedAt ?? 0).getTime())[0]

  return newest === undefined ? null : { tag: newest.tagName, date: newest.publishedAt ?? '' }
}

const trackerProblem = async (deps: Deps, path: string): Promise<string | null> => {
  let doc: string

  try {
    doc = await deps.files.read(join(path, TRACKER_DOC))
  } catch {
    return `No ${TRACKER_DOC} here. Run /setup-dev-skills first.`
  }

  return findRecordCommands(doc) === null || findCreateCommand(doc) === null
    ? "This tracker's Read, Edit and Create lines aren't single commands the UI can run. Re-run /setup-dev-skills."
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

  const [current, status, counts, branchOut, commitOut, runOut, prOut, issueOut, labelOut, tag, problem] = await Promise.all([
    ok(deps, path, ['git', 'rev-parse', '--abbrev-ref', 'HEAD']),
    ok(deps, path, ['git', 'status', '--porcelain']),
    aheadBehind(deps, path, main),
    ok(deps, path, [
      'git',
      'for-each-ref',
      'refs/heads',
      '--sort=-committerdate',
      '--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)%09%(committerdate:iso8601-strict)%09%(subject)',
    ]),
    maybe(deps, path, ['git', 'log', `origin/${main}`, '-12', '--format=%h%x09%an%x09%aI%x09%s'], ''),
    maybe(deps, path, ['gh', 'run', 'list', '--branch', main, '--limit', '10', '--json', RUN_FIELDS], '[]'),
    ok(deps, path, ['gh', 'pr', 'list', '--state', 'all', '--limit', '200', '--json', PR_FIELDS]),
    ok(deps, path, ['gh', 'issue', 'list', '--state', 'all', '--limit', '1000', '--json', ISSUE_FIELDS]),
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
  const prs = readPrs(prOut)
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
    maybe(deps, path, ['gh', 'api', `repos/${entry.owner}/${entry.repo}/pulls/${number}/comments`, '--paginate'], '[]'),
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
    return { path, owner, repo, url: view?.url ?? `https://github.com/${owner}/${repo}`, defaultBranch: view?.defaultBranchRef?.name ?? 'main' }
  }

  const head = (await maybe(deps, path, ['git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], '')).trim()
  const remote = parseRemote(await maybe(deps, path, ['git', 'remote', 'get-url', 'origin'], ''))
  const folder = path.replaceAll('\\', '/').replace(/\/+$/, '').split('/').pop() ?? 'project'
  const defaultBranch = head.replace(/^origin\//, '') || 'main'

  return remote === null
    ? { path, owner: '', repo: folder, url: '', defaultBranch }
    : { path, ...remote, url: `https://github.com/${remote.owner}/${remote.repo}`, defaultBranch }
}
