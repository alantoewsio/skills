// Merge PR (ticket #86): the UAT stage merges the Build's pull request only
// when its checks pass, and only at the commit they ran on (a push since
// merges nothing), by the first merge method the repo allows, never past a
// required check (no --admin) and never later (no --auto). Then the Build's
// branch and worktree go, and the Idea moves to `done`, by the tracker doc's
// commands as every status move is written.

import type { Deps } from './deps.ts'
import { ideaLabels, loadIdea } from './project.ts'
import { repoOf } from './registry.ts'
import type { Entry } from './registry.ts'
import { singleStatus, statusCommands } from './skills.ts'
import type { MergeProblem, PrCheck, SkillRun } from './types.ts'

const FAILED = new Set(['fail', 'cancel'])

export type ChecksRead = { checks: PrCheck[] } | { error: string }

// The pull request's checks, as `gh pr checks` reports them. It exits
// non-zero when one fails or is pending, and still prints them; with none at
// all it says so, and there is nothing to wait for.
export const checksOf = async (deps: Deps, entry: Entry, pr: number): Promise<ChecksRead> => {
  const read = await deps.run(['gh', 'pr', 'checks', String(pr), '--repo', repoOf(entry), '--json', 'name,state,bucket,link'], { cwd: entry.path })

  try {
    const parsed: unknown = JSON.parse(read.stdout)

    if (Array.isArray(parsed)) {
      return {
        checks: parsed.flatMap(one => {
          const { name, bucket, link } = (typeof one === 'object' && one !== null ? one : {}) as Record<string, unknown>

          return typeof name === 'string' && typeof bucket === 'string' ? [{ name, bucket, link: typeof link === 'string' && /^https:\/\//.test(link) ? link : '' }] : []
        }),
      }
    }
  } catch {
    // Not JSON: what it said is below.
  }

  return /no checks reported/i.test(read.stderr) ? { checks: [] } : { error: read.stderr.trim() || `gh pr checks ${pr} failed` }
}

export const failing = (checks: readonly PrCheck[]): PrCheck[] => checks.filter(one => FAILED.has(one.bucket))

const METHODS = [
  { flag: '--merge', key: 'mergeCommitAllowed' },
  { flag: '--squash', key: 'squashMergeAllowed' },
  { flag: '--rebase', key: 'rebaseMergeAllowed' },
] as const

// The repo's merge method: the first it allows, in GitHub's own order
// (merge commit, squash, rebase). What the user picked last on GitHub
// (`viewerDefaultMergeMethod`) is theirs, not the repo's, and does not
// count. Null when it can't be read.
const mergeFlag = async (deps: Deps, entry: Entry): Promise<string | null> => {
  const read = await deps.run(['gh', 'repo', 'view', repoOf(entry), '--json', 'mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed'], { cwd: entry.path })
  let repo: Record<string, unknown>

  try {
    repo = JSON.parse(read.stdout) as Record<string, unknown>
  } catch {
    return null
  }

  const allowed = METHODS.filter(method => repo[method.key] === true)

  return allowed[0]?.flag ?? null
}

// The commit at the pull request's head; null when it can't be read.
const headOf = async (deps: Deps, entry: Entry, pr: number): Promise<string | null> => {
  const read = await deps.run(['gh', 'pr', 'view', String(pr), '--repo', repoOf(entry), '--json', 'headRefOid'], { cwd: entry.path })

  try {
    const { headRefOid } = JSON.parse(read.stdout) as { headRefOid?: unknown }

    return read.code === 0 && typeof headRefOid === 'string' && /^[0-9a-f]{7,64}$/.test(headRefOid) ? headRefOid : null
  } catch {
    return null
  }
}

export type MergeEnd = MergeProblem | null

// Merges the run's pull request and cleans up after it; null when it was
// merged, else why not. The caller keeps the run.
export const mergeBuild = async (deps: Deps, entry: Entry, run: SkillRun & { pr: { number: number } }): Promise<MergeEnd> => {
  const pr = run.pr.number
  // Read before the checks: their verdict then holds for this commit or a
  // later one, and the merge is refused if the head moved past it.
  const head = await headOf(deps, entry, pr)

  if (head === null) {
    return { reason: 'merge', error: `The head commit of #${pr} couldn't be read, so it wasn't merged.` }
  }

  const read = await checksOf(deps, entry, pr)

  if ('error' in read) {
    return { reason: 'merge', error: `The checks of #${pr} couldn't be read: ${read.error}` }
  }

  if (failing(read.checks).length > 0) {
    return { reason: 'checks', error: `Checks fail on #${pr}, so it wasn't merged.`, checks: read.checks }
  }

  if (read.checks.some(one => one.bucket === 'pending')) {
    return { reason: 'pending', error: `Checks still run on #${pr}. Merge once they pass.`, checks: read.checks }
  }

  const flag = await mergeFlag(deps, entry)

  if (flag === null) {
    return { reason: 'merge', error: `The repo's merge methods couldn't be read, so #${pr} wasn't merged.` }
  }

  const merged = await deps.run(['gh', 'pr', 'merge', String(pr), '--repo', repoOf(entry), flag, '--match-head-commit', head], { cwd: entry.path })

  if (merged.code !== 0) {
    return { reason: 'merge', error: `GitHub didn't merge #${pr}: ${merged.stderr.trim() || 'gh pr merge failed'}` }
  }

  // Merged: what is left goes, each step whatever the one before did.
  const git = (...argv: string[]) => deps.run(['git', ...argv], { cwd: entry.path }).catch(() => undefined)

  if (run.worktree !== undefined) {
    await git('worktree', 'remove', '--force', run.worktree.path)
    await git('worktree', 'prune')
    await git('branch', '-D', run.worktree.branch)
    await git('push', 'origin', '--delete', run.worktree.branch)
  }

  const { idea } = run
  const found = idea === null ? null : await loadIdea(deps, entry, idea).catch(() => null)

  if (idea !== null && found !== null && !found.isMergedAway && !found.statuses.some(one => one === 'done' || one === 'shipped')) {
    for (const command of statusCommands({ kind: 'idea-status', idea, from: singleStatus(found), to: 'done' }, found, await ideaLabels(deps, entry))) {
      if ((await deps.run(command, { cwd: entry.path })).code !== 0) {
        break
      }
    }
  }

  return null
}

// What Send checks to Build says to it: each failing check, with its link.
export const checksText = (pr: number, checks: readonly PrCheck[]): string =>
  [
    `These checks fail on pull request #${pr}:`,
    '',
    ...checks.map(one => `- ${one.name} (${one.bucket})${one.link === '' ? '' : `: ${one.link}`}`),
    '',
    'Find why each fails, fix it in this worktree, and push the fix to the same branch, so the pull request runs its checks again.',
  ].join('\n')
