// The UAT stage of a Build run (ticket #85, #86): Generate test plan, Send
// failures to Build, Merge PR and Send checks to Build. Each acts on the
// Build through the run engine (`RunCore`, from createRuns), one at a time
// per Idea like every other change to a run.

import type { Deps } from './deps.ts'
import { checksOf, checksText, failing, mergeBuild } from './merge.ts'
import type { MergeEnd } from './merge.ts'
import { ideaLabels } from './project.ts'
import type { FoundIdea } from './project.ts'
import type { Entry } from './registry.ts'
import { pathOf } from './run-files.ts'
import { stateOf } from './run-input.ts'
import type { Plan } from './run-input.ts'
import type { StepRequest } from './run-requests.ts'
import { readSettings } from './settings.ts'
import { singleStatus, skillOf, statusCommands } from './skills.ts'
import type { SkillEntry, SkillTarget } from './skills.ts'
import type { IdeaState, SkillRun, StartProblem, TurnStep } from './types.ts'
import { failuresInWords, readPlan } from './uat.ts'

// What a stage needs of the run engine.
export type RunCore = {
  deps: Deps
  inOrder: <T>(path: string, work: () => Promise<T>) => Promise<T>
  find: (entry: Entry, idea: number, id: string) => Promise<SkillRun | null>
  save: (path: string, run: SkillRun) => Promise<void>
  look: (entry: Entry, idea: number) => Promise<IdeaState | string>
  isReadyFor: (run: SkillRun, isBillingAccepted: boolean) => Promise<StartProblem | null>
  startTurn: (path: string, run: SkillRun, entry: Entry, target: SkillTarget, plan: Plan) => Promise<void>
  targetOf: (entry: Entry, idea: number) => Promise<SkillTarget>
  entryOf: (run: Pick<SkillRun, 'skill'>) => SkillEntry
  now: () => string
  stepTurn: (
    entry: Entry,
    idea: number,
    request: StepRequest,
    plan: (run: SkillRun, before: FoundIdea) => Promise<Omit<Plan, 'before'> | StartProblem | 'stale'>,
    findRun?: (entry: Entry, idea: number, request: StepRequest) => Promise<SkillRun | null | 'stale'>,
  ) => Promise<SkillRun | StartProblem | null | 'stale'>
}

export const createUatStage = ({ deps, inOrder, find, save, look, isReadyFor, startTurn, targetOf, entryOf, now, stepTurn }: RunCore) => {
  // The Build at the turn `id` and `round` name, ended with its pull request
  // open or waiting on an answer. `stale` when it is not.
  const findBuild = async (entry: Entry, idea: number, { id, round }: StepRequest): Promise<SkillRun | null | 'stale'> => {
    const run = await find(entry, idea, id)

    return run === null
      ? null
      : run.skill === 'build' && (run.state === 'finished' || run.state === 'waiting') && round === run.turns.length && run.pr != null
        ? run
        : 'stale'
  }

  // Generate test plan: the Build's next turn runs /to-uat-plan-idea, which
  // publishes the plan as one comment on the Build's pull request.
  const uatPlan = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(entry, idea, request, async () => ({ answers: null, aside: null, isOutdated: false, change: null, writeCommands: [], step: 'uat-plan' as TurnStep }), findBuild)

  // Send failures to Build: the steps of the plan that failed go back to the
  // Build as a revise, and the click moves the Idea from uat to development.
  // When its turn ends with the pull request still open, it is back in uat.
  const uatFailures = (entry: Entry, idea: number, request: StepRequest) =>
    stepTurn(
      entry,
      idea,
      request,
      async (run, found) => {
        const pr = run.pr

        if (pr == null) {
          return 'stale'
        }

        const { plan, error } = await readPlan(deps, entry, pr.number)
        const revise = plan === null ? null : failuresInWords(plan, pr.number, skillOf(entryOf(run), stateOf(found)), idea)

        if (revise === null) {
          return { reason: 'idea', error: error ?? (plan === null ? `Nothing was sent: pull request #${pr.number} has no UAT plan.` : 'No step has failed, so nothing was sent.') }
        }

        if (singleStatus(found) === 'uat') {
          for (const command of statusCommands({ kind: 'idea-status', idea, from: 'uat', to: 'development' }, found, await ideaLabels(deps, entry))) {
            const ran = await deps.run(command, { cwd: entry.path })

            if (ran.code !== 0) {
              return { reason: 'idea', error: `Nothing was sent: #${idea} couldn't be moved to development (${ran.stderr.trim() || command.join(' ')}).` }
            }
          }
        }

        return { answers: null, aside: null, isOutdated: false, change: null, writeCommands: [], step: 'uat-failures' as TurnStep, revise }
      },
      findBuild,
    )

  // The Build run `id` names, once its pull request is open and not merged
  // and no turn of it works: what Merge PR and Send checks to Build act on.
  const findMergeable = async (entry: Entry, idea: number, id: string): Promise<(SkillRun & { pr: { number: number; url: string } }) | null | 'stale'> => {
    const run = await find(entry, idea, id)

    if (run === null) {
      return null
    }

    return entryOf(run).tools === 'own' && run.state !== 'working' && run.pr != null && run.pr.mergedAt === undefined ? (run as SkillRun & { pr: { number: number; url: string } }) : 'stale'
  }

  // Merge PR: merged only when its checks pass; then the run keeps when.
  const merge = (entry: Entry, idea: number, id: string): Promise<SkillRun | Exclude<MergeEnd, null> | null | 'stale'> => {
    const path = pathOf(deps.dataDir, entry, idea)

    return inOrder(path, async () => {
      const run = await findMergeable(entry, idea, id)

      if (run === null || run === 'stale') {
        return run
      }

      const problem = await mergeBuild(deps, entry, run)

      if (problem !== null) {
        return problem
      }

      run.pr = { ...run.pr, mergedAt: now() }
      await save(path, run)

      return run
    })
  }

  // Send checks to Build: a turn of the Build conversation, in its
  // worktree, with the checks that fail now, as GitHub says. `nothing` when
  // none fails.
  const sendChecks = (entry: Entry, idea: number, { id, isBillingAccepted }: { id: string; isBillingAccepted: boolean }): Promise<SkillRun | StartProblem | null | 'stale' | { reason: 'nothing'; error: string }> => {
    const path = pathOf(deps.dataDir, entry, idea)

    return inOrder(path, async () => {
      const run = await findMergeable(entry, idea, id)

      if (run === null || run === 'stale') {
        return run
      }

      if (!(await readSettings(deps, entry.path)).effective.enabled) {
        return { reason: 'off' as const, error: 'Skill runs are off. Turn them on in Settings.' }
      }

      const read = await checksOf(deps, entry, run.pr.number)
      const failed = 'error' in read ? [] : failing(read.checks)

      if (failed.length === 0) {
        return { reason: 'nothing' as const, error: 'error' in read ? `The checks couldn't be read: ${read.error}` : `No check fails on #${run.pr.number} now.` }
      }

      const before = await look(entry, idea)

      if (typeof before === 'string') {
        return { reason: 'idea' as const, error: `Nothing was sent: ${before}.` }
      }

      const unready = await isReadyFor(run, isBillingAccepted)

      if (unready !== null) {
        return unready
      }

      await startTurn(path, run, entry, await targetOf(entry, idea), {
        answers: null,
        aside: { text: checksText(run.pr.number, failed), round: run.turns.length },
        before,
        isOutdated: false,
        change: null,
        writeCommands: [],
        step: 'fix-checks',
      })

      return run
    })
  }

  return { uatPlan, uatFailures, merge, sendChecks }
}
