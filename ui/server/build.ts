// What a Build run (ADR 0011) has around it: the worktree it works in, so
// the user's working copy is never touched, and the pull request it opens,
// which moves the Idea to `uat` (ADR 0012).

import { createHash } from 'node:crypto'
import { join } from 'node:path'

import type { Deps } from './deps.ts'
import { ideaLabels, loadIdea } from './project.ts'
import type { Entry } from './registry.ts'
import { singleStatus, statusCommands } from './skills.ts'
import type { BuildWorktree, SkillRun } from './types.ts'

// Projects are kept by folder, as in settings.ts: a slug is given out again.
export const projectKey = (entry: Entry): string =>
  createHash('sha256').update(entry.path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()).digest('hex').slice(0, 16)

const said = (out: string): string => out.trim()

// The Idea's Build worktree: the one an earlier Build made, or a new one on
// `build/idea-<n>` from the default branch as GitHub has it. Kept in the
// data folder, outside the project. A string says why it can't be had.
export const worktreeFor = async (deps: Deps, entry: Entry, idea: number): Promise<BuildWorktree | string> => {
  const path = join(deps.dataDir, 'worktrees', projectKey(entry), `idea-${idea}`).replaceAll('\\', '/')
  const branch = `build/idea-${idea}`
  const from = `origin/${entry.defaultBranch}`

  if (await deps.files.exists(join(path, '.git'))) {
    const base = await deps.run(['git', 'merge-base', 'HEAD', from], { cwd: path })

    return { path, branch, base: said(base.stdout) || from }
  }

  // Not reaching GitHub leaves the base as it was last fetched.
  await deps.run(['git', 'fetch', 'origin', entry.defaultBranch], { cwd: entry.path })
  let made = await deps.run(['git', 'worktree', 'add', '-b', branch, path, from], { cwd: entry.path })

  // The branch is there from a Build whose worktree was removed.
  if (made.code !== 0 && /already exists/.test(made.stderr)) {
    made = await deps.run(['git', 'worktree', 'add', path, branch], { cwd: entry.path })
  }

  if (made.code !== 0) {
    return `The Build's worktree couldn't be made: ${said(made.stderr) || `git ended with ${made.code}`}`
  }

  const base = await deps.run(['git', 'rev-parse', 'HEAD'], { cwd: path })

  return { path, branch, base: said(base.stdout) || from }
}

// After a Build turn: the open pull request of the branch its worktree is on,
// kept with the run. When there is one, the Idea moves to `uat`, unless the
// skill moved it already or it is done. What GitHub says is what is kept.
export const afterBuildTurn = async (deps: Deps, entry: Entry, run: SkillRun): Promise<void> => {
  if (run.worktree === undefined) {
    return
  }

  const current = said((await deps.run(['git', 'branch', '--show-current'], { cwd: run.worktree.path })).stdout)
  const listed = await deps.run(['gh', 'pr', 'list', '--head', current || run.worktree.branch, '--state', 'open', '--limit', '1', '--json', 'number,url'], { cwd: entry.path })
  let pr: { number?: unknown; url?: unknown } | undefined

  try {
    ;[pr] = JSON.parse(listed.stdout) as { number?: unknown; url?: unknown }[]
  } catch {
    pr = undefined
  }

  if (pr === undefined || !Number.isSafeInteger(pr.number) || typeof pr.url !== 'string') {
    return
  }

  run.pr = { number: pr.number as number, url: pr.url }
  const found = await loadIdea(deps, entry, run.idea).catch(() => null)

  if (found === null || found.isMergedAway || !found.isOpen || found.statuses.some(one => one === 'uat' || one === 'done' || one === 'shipped')) {
    return
  }

  const commands = statusCommands({ kind: 'idea-status', idea: run.idea, from: singleStatus(found), to: 'uat' }, found, await ideaLabels(deps, entry))

  for (const command of commands) {
    if ((await deps.run(command, { cwd: entry.path })).code !== 0) {
      return
    }
  }
}
