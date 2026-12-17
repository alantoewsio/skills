// PROTOTYPE, throwaway. Reads this repo's real state once (git + gh, read-only)
// into src/snapshot.json, so the UI variations are judged against real density.
// Run from anywhere: `npm run snapshot`.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..', '..')

const run = (cmd, args) => execFileSync(cmd, args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
const json = (cmd, args) => JSON.parse(run(cmd, args) || 'null')
const tryRun = (cmd, args, fallback) => { try { return run(cmd, args) } catch { return fallback } }

const repo = json('gh', ['repo', 'view', '--json', 'nameWithOwner,url,defaultBranchRef,description'])
const defaultBranch = repo.defaultBranchRef.name

tryRun('git', ['fetch', '--quiet', 'origin'], '')

const branches = run('git', ['for-each-ref', 'refs/heads', '--sort=-committerdate',
  '--format=%(refname:short)\t%(upstream:short)\t%(upstream:track)\t%(committerdate:iso8601)\t%(subject)'])
  .split('\n').filter(Boolean).slice(0, 60).map((line) => {
    const [name, upstream, track, date, subject] = line.split('\t')
    const ahead = Number(/ahead (\d+)/.exec(track)?.[1] ?? 0)
    const behind = Number(/behind (\d+)/.exec(track)?.[1] ?? 0)
    return { name, upstream: upstream || null, gone: track.includes('gone'), ahead, behind, date, subject }
  })

const [behindMain, aheadMain] = tryRun('git', ['rev-list', '--left-right', '--count', `origin/${defaultBranch}...${defaultBranch}`], '0 0')
  .split(/\s+/).map(Number)

const local = {
  path: repoRoot.replace(/\\/g, '/'),
  currentBranch: run('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
  dirtyFiles: run('git', ['status', '--porcelain']).split('\n').filter(Boolean).length,
  defaultBranch: { name: defaultBranch, ahead: aheadMain, behind: behindMain },
}

const commits = run('git', ['log', `origin/${defaultBranch}`, '-12', '--format=%h\t%an\t%aI\t%s'])
  .split('\n').map((line) => { const [sha, author, date, subject] = line.split('\t'); return { sha, author, date, subject } })

const runs = json('gh', ['run', 'list', '--limit', '8', '--json', 'name,status,conclusion,headBranch,createdAt,displayTitle'])

const prs = json('gh', ['pr', 'list', '--state', 'all', '--limit', '30', '--json',
  'number,title,state,author,headRefName,baseRefName,createdAt,updatedAt,mergedAt,additions,deletions,changedFiles,reviewDecision,isDraft,labels,body,closingIssuesReferences'])

// The last release: the newest tag reachable from the default branch, and when it was made.
const tag = tryRun('git', ['describe', '--tags', '--abbrev=0', `origin/${defaultBranch}`], '')
const release = tag ? { tag, date: run('git', ['log', '-1', '--format=%aI', tag]) } : null

const owner = repo.nameWithOwner
for (const pr of prs.slice(0, 4)) {
  const view = json('gh', ['pr', 'view', String(pr.number), '--json', 'comments,reviews,files'])
  pr.comments = view.comments.map((c) => ({ author: c.author.login, createdAt: c.createdAt, body: c.body }))
  pr.reviews = view.reviews.map((r) => ({ author: r.author.login, state: r.state, submittedAt: r.submittedAt, body: r.body }))
  pr.files = view.files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions }))
  pr.lineComments = json('gh', ['api', `repos/${owner}/pulls/${pr.number}/comments`, '--paginate'])
    .map((c) => ({ path: c.path, line: c.line ?? c.original_line, author: c.user.login, body: c.body, createdAt: c.created_at }))
  const diff = tryRun('gh', ['pr', 'diff', String(pr.number)], '')
  pr.diff = diff.length > 600_000 ? diff.slice(0, 600_000) : diff
}

const issues = json('gh', ['issue', 'list', '--state', 'all', '--limit', '200', '--json',
  'number,title,state,stateReason,labels,createdAt,updatedAt,author,body,comments'])
  .map((i) => ({ ...i, labels: i.labels.map((l) => l.name), author: i.author.login, comments: i.comments.length }))

const labels = json('gh', ['label', 'list', '--limit', '200', '--json', 'name,color,description'])

const snapshot = {
  takenAt: new Date().toISOString(),
  projects: [
    {
      slug: repo.nameWithOwner.split('/')[1],
      name: repo.nameWithOwner,
      url: repo.url,
      description: repo.description,
      local, branches, commits, runs, release, tests: null,
      prs: prs.map(({ closingIssuesReferences, ...p }) => ({ ...p, author: p.author.login, labels: p.labels.map((l) => l.name), closes: closingIssuesReferences.map((i) => i.number) })),
      issues, labels,
    },
  ],
}

writeFileSync(join(here, 'src', 'snapshot.json'), JSON.stringify(snapshot, null, 1))
console.log(`snapshot: ${branches.length} branches, ${prs.length} PRs, ${issues.length} issues`)
