// Why a run's worktree has nothing to start from: it is made from the
// default branch on GitHub, which a new project may not have there yet.

import { step } from './problems.ts'
import type { Deps } from './deps.ts'
import type { Entry } from './registry.ts'
import type { StartProblem } from './types.ts'

const THEN = step('Then close this panel and start it again. The UI needs no restart.')

// Null when the branch is there, so the worktree failed for another reason.
export const missingStart = async (deps: Deps, entry: Entry): Promise<StartProblem | null> => {
  const main = entry.defaultBranch
  const git = (...argv: string[]) => deps.run(['git', ...argv], { cwd: entry.path }).catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) }))
  const has = async (ref: string) => (await git('rev-parse', '--verify', '--quiet', ref)).code === 0

  if (await has(`refs/remotes/origin/${main}`)) {
    return null
  }

  const problem = (error: string, ...steps: ReturnType<typeof step>[]): StartProblem => ({
    reason: 'no-base',
    error: `Nothing was started: ${error}`,
    folder: entry.path,
    steps: [...steps, THEN],
  })
  const listed = await git('ls-remote', '--heads', 'origin', main)

  if (listed.code !== 0) {
    return problem(
      `this run works on a copy of ${main} from GitHub, which couldn't be reached (${listed.stderr.trim() || 'git ls-remote failed'}).`,
      step("Check your internet connection, and that this folder's origin is the right repo:", 'git remote -v'),
    )
  }

  // It is there, but this clone doesn't keep a copy of it.
  if (listed.stdout.trim() !== '') {
    return null
  }

  if (!(await has('HEAD'))) {
    return problem(
      `this project has no commits yet. The run works on a copy of ${main} from GitHub, so it needs a first commit there.`,
      step("Add the project's files. This adds every file git doesn't ignore, so check git status first:", 'git add -A'),
      step('Commit them:', 'git commit -m "First commit"'),
      step('Push the commit to GitHub:', `git push -u origin HEAD:${main}`),
    )
  }

  return problem(
    `GitHub has no ${main} branch yet. The run works on a copy of it, so your commits have to be pushed first.`,
    (await has(`refs/heads/${main}`))
      ? step('Push the branch:', `git push -u origin ${main}`)
      : step(`There is no local ${main} branch either. To push the branch you are on as ${main}:`, `git push origin HEAD:${main}`),
  )
}
