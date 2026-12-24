// What a Build run (ADR 0011) has around it: the worktree it works in, so
// the user's working copy is never touched, and the pull request it opens,
// which moves the Idea to `uat` (ADR 0012).

import { createHash } from 'node:crypto'

import type { Deps } from './deps.ts'
import { ideaLabels, loadIdea } from './project.ts'
import type { Entry } from './registry.ts'
import { singleStatus, statusCommands } from './skills.ts'
import type { BuildLines, BuildWorktree, SkillRun } from './types.ts'

// Projects are kept by folder, as in settings.ts: a slug is given out again.
export const projectKey = (entry: Entry): string =>
  createHash('sha256').update(entry.path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()).digest('hex').slice(0, 16)

const said = (out: string): string => out.trim()

// A Build's worktree as the run keeps it: made by runs.ts on the entry's
// branch from the default branch, and the commit it parts from that at,
// which its lines are counted against.
export const buildWorktree = async (deps: Deps, entry: Entry, path: string, branch: string): Promise<BuildWorktree> => {
  const from = `origin/${entry.defaultBranch}`
  const base = await deps.run(['git', 'merge-base', 'HEAD', from], { cwd: path }).catch(() => ({ stdout: '' }))

  return { path: path.replaceAll('\\', '/'), branch, base: said(base.stdout) || from }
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
  const { idea } = run
  const found = idea === null ? null : await loadIdea(deps, entry, idea).catch(() => null)

  if (idea === null || found === null || found.isMergedAway || !found.isOpen || found.statuses.some(one => one === 'uat' || one === 'done' || one === 'shipped')) {
    return
  }

  const commands = statusCommands({ kind: 'idea-status', idea, from: singleStatus(found), to: 'uat' }, found, await ideaLabels(deps, entry))

  for (const command of commands) {
    if ((await deps.run(command, { cwd: entry.path })).code !== 0) {
      return
    }
  }
}

// How often a working Build's lines are counted again, at most.
export const LINES_EVERY_MS = 3000

// The hunk headers of a zero-context diff say how many lines each removes
// and adds: `@@ -3,2 +3,3 @@`, a count left out being 1. A body line always
// starts with a sign, so no line of the file can pass for a header.
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/

const countOf = (said: string | undefined): number => (said === undefined ? 1 : Number(said))

// A new file's lines, all of them added; none in one that isn't text.
const linesIn = (text: string): number => (text.includes('\0') || text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0))

// The size of a Build's change: its worktree, uncommitted edits included,
// against the commit it parted from, plus the files it made that git doesn't
// track yet. Null when git can't tell.
export const countLines = async (deps: Deps, worktree: BuildWorktree): Promise<Omit<BuildLines, 'at'> | null> => {
  const cwd = worktree.path
  const diff = await deps.run(['git', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-U0', worktree.base, '--'], { cwd })
  const others = await deps.run(['git', 'ls-files', '--others', '--exclude-standard', '-z'], { cwd })

  if (diff.code !== 0 || others.code !== 0) {
    return null
  }

  const lines = { added: 0, removed: 0, changed: 0, files: 0 }

  for (const line of diff.stdout.split('\n')) {
    const hunk = HUNK.exec(line)

    if (line.startsWith('diff --git ')) {
      lines.files += 1
    } else if (hunk !== null) {
      const removed = countOf(hunk[1])
      const added = countOf(hunk[2])
      const changed = Math.min(removed, added)

      lines.changed += changed
      lines.removed += removed - changed
      lines.added += added - changed
    }
  }

  for (const name of others.stdout.split('\0').filter(one => one !== '')) {
    lines.files += 1
    lines.added += linesIn(await deps.files.read(`${cwd}/${name}`).catch(() => ''))
  }

  return lines
}
