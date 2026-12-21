// Skill runs: starting one, following its turns, and ending it. Each Idea has
// one saved run, its latest, in a file of its own in the data folder. A run is
// saved after every change, so a reload or a second tab reads the same one.

import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type { Deps } from './deps.ts'
import type { RunningTurn, TurnEnd, TurnRequest } from './harness.ts'
import { harnessOf } from './harnesses.ts'
import { loadIdea, releasesRepo } from './project.ts'
import type { Entry } from './registry.ts'
import { INSTRUCTIONS, parseReply, replySchema } from './reply.ts'
import { readSettings } from './settings.ts'
import { isRunnable, SKILLS } from './skills.ts'
import type { SkillTarget } from './skills.ts'
import type { RunnableSkill, RunState, RunStep, RunTurn, SkillRun, StartProblem } from './types.ts'

const FINAL: readonly RunState[] = ['finished', 'declined', 'stopped']
const STEPS_KEPT = 500
const STEP_TEXT_KEPT = 1_000

export const isEnded = (run: SkillRun): boolean => FINAL.includes(run.state)

export type StartRequest = {
  skill: RunnableSkill
  idea: number
  // The user has agreed to a run that is not billed to their subscription.
  isBillingAccepted: boolean
}

// Exactly these fields: a request that carries anything else, such as a
// prompt or a command, is refused rather than partly read.
export const parseStart = (raw: unknown): StartRequest | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { skill, idea, isBillingAccepted = false, ...rest } = raw as Record<string, unknown>

  return Object.keys(rest).length === 0 && isRunnable(skill) && Number.isSafeInteger(idea) && (idea as number) > 0 && typeof isBillingAccepted === 'boolean'
    ? { skill, idea: idea as number, isBillingAccepted }
    : null
}

// Projects are kept by folder, as in settings.ts: a slug is given out again.
const pathOf = (dataDir: string, entry: Entry, idea: number): string => {
  const folder = entry.path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

  return join(dataDir, 'skill-runs', createHash('sha256').update(folder).digest('hex').slice(0, 16), `idea-${idea}.json`)
}

// `turn` is null for the moment between saving the turn and starting it.
type Live = { run: SkillRun; turn: RunningTurn | null }

export const createRuns = (deps: Deps) => {
  // The turns this server has a program working on, by the run's file.
  const live = new Map<string, Live>()
  const starting = new Map<string, Promise<SkillRun | StartProblem>>()
  const saves = new Map<string, Promise<unknown>>()
  const now = () => deps.now().toISOString()

  // Saves of one run go out in order, so the newest is what stays.
  const save = (path: string, run: SkillRun): Promise<void> => {
    const text = `${JSON.stringify({ version: 1, run }, null, 2)}\n`
    const mine = (saves.get(path) ?? Promise.resolve()).then(() => deps.files.write(path, text))

    saves.set(
      path,
      mine.catch(() => undefined),
    )

    return mine
  }

  const readSaved = async (path: string): Promise<SkillRun | null> => {
    try {
      const saved = JSON.parse(await deps.files.read(path)) as { version?: unknown; run?: SkillRun }

      return saved.version === 1 && saved.run !== undefined ? saved.run : null
    } catch {
      return null
    }
  }

  const read = async (entry: Entry, idea: number): Promise<SkillRun | null> => {
    const path = pathOf(deps.dataDir, entry, idea)
    const working = live.get(path)

    if (working !== undefined) {
      return working.run
    }

    await saves.get(path)
    const run = await readSaved(path)

    // Its program ended with the server that started it.
    return run?.state === 'working' && !live.has(path) ? { ...run, state: 'interrupted' } : run
  }

  const endTurn = (run: SkillRun, turn: RunTurn, state: RunState) => {
    turn.endedAt = now()
    run.state = state
    run.endedAt = FINAL.includes(state) ? turn.endedAt : null
  }

  const settle = (run: SkillRun, turn: RunTurn, end: TurnEnd, target: SkillTarget) => {
    if ('error' in end) {
      turn.error = { source: 'harness', message: end.error }

      return endTurn(run, turn, 'failed')
    }

    const reply = parseReply(end.reply, SKILLS[run.skill].change(target))

    if (typeof reply === 'string') {
      turn.error = { source: 'reply', message: `The agent's reply can't be used: ${reply}.` }

      return endTurn(run, turn, 'failed')
    }

    turn.reply = reply
    endTurn(run, turn, reply.isFinished ? 'finished' : 'waiting')
  }

  // Starts the run's next turn and returns once it is saved as working.
  const startTurn = async (path: string, run: SkillRun, entry: Entry, target: SkillTarget, input: TurnRequest['input']): Promise<void> => {
    const skill = SKILLS[run.skill]
    const turn: RunTurn = { startedAt: now(), endedAt: null, steps: [], reply: null, error: null }

    const working: Live = { run, turn: null }

    run.turns.push(turn)
    run.state = 'working'
    live.set(path, working)

    const release = () => {
      if (live.get(path) === working) {
        live.delete(path)
      }
    }

    try {
      await save(path, run)
    } catch (error) {
      release()

      throw error
    }

    // Stopped while it was being saved.
    if (run.state !== 'working') {
      return release()
    }

    const onStep = (step: RunStep) => {
      const text = step.text.length > STEP_TEXT_KEPT ? `${step.text.slice(0, STEP_TEXT_KEPT)}…` : step.text
      const at = turn.steps.findIndex(one => one.id === step.id)

      if (at !== -1) {
        turn.steps[at] = { ...step, text }
      } else if (turn.steps.length < STEPS_KEPT) {
        turn.steps.push({ ...step, text })
      }

      void save(path, run).catch(() => undefined)
    }

    working.turn = harnessOf(run.harness).turn(
      deps,
      {
        cwd: entry.path,
        model: run.model,
        conversation: run.conversation,
        input,
        instructions: INSTRUCTIONS,
        schema: replySchema(skill.change(target)),
        commands: skill.readCommands(target),
      },
      {
        onConversation: id => {
          run.conversation = id
          void save(path, run).catch(() => undefined)
        },
        onStep,
      },
    )

    void working.turn.done
      .catch((error: unknown): TurnEnd => ({ error: error instanceof Error ? error.message : String(error) }))
      .then(async end => {
        // When it was stopped meanwhile, `stop` has saved it as that.
        if (run.state === 'working') {
          settle(run, turn, end, target)
          await save(path, run).catch(() => undefined)
        }

        release()
      })
  }

  const begin = async (path: string, entry: Entry, { skill, idea, isBillingAccepted }: StartRequest): Promise<SkillRun | StartProblem> => {
    const known = await read(entry, idea)

    if (known !== null && !isEnded(known)) {
      return known
    }

    const { effective } = await readSettings(deps, entry.path)

    if (!effective.enabled) {
      return { reason: 'off', error: 'Skill runs are off. Turn them on in Settings.' }
    }

    const harness = harnessOf('claude')
    const status = await harness.status(deps)

    if (status.state === 'not-installed') {
      return { reason: 'not-ready', error: `There is no ${status.name} program on this machine's PATH. Settings says what to do.` }
    }

    if (status.state === 'signed-out') {
      return { reason: 'not-ready', error: `${status.name} isn't signed in. Run ${status.loginCommand} in a terminal, then try again.` }
    }

    if (!isBillingAccepted && status.billing === 'api-key') {
      return { reason: 'billing', error: `${status.name} has an API key, so this run would be billed to it and not to your subscription.` }
    }

    if (!isBillingAccepted && status.state === 'unknown') {
      return { reason: 'billing', error: `${status.name} didn't say how it is signed in, so this run may be billed to an API key.` }
    }

    const found = await loadIdea(deps, entry, idea)

    if (found === null) {
      return { reason: 'idea', error: `#${idea} isn't an Idea.` }
    }

    if (found.isMergedAway) {
      return { reason: 'idea', error: `#${idea} was merged into another Idea, so it has no status to check.` }
    }

    const run: SkillRun = {
      id: randomUUID(),
      skill,
      idea,
      harness: harness.id,
      model: effective.models[harness.id],
      conversation: null,
      state: 'working',
      startedAt: now(),
      endedAt: null,
      turns: [],
    }
    const target: SkillTarget = {
      idea,
      repo: `${entry.owner}/${entry.repo}`,
      releasesRepo: await releasesRepo(deps, entry.path),
      pluginRoot: deps.pluginRoot,
    }

    await startTurn(path, run, entry, target, { skill: SKILLS[skill].skill, args: SKILLS[skill].args(target) })

    return run
  }

  // The Idea's unfinished run, or a new one. Two starts at once get the same.
  const start = (entry: Entry, request: StartRequest): Promise<SkillRun | StartProblem> => {
    const path = pathOf(deps.dataDir, entry, request.idea)
    const already = starting.get(path)

    if (already !== undefined) {
      return already
    }

    const mine = begin(path, entry, request).finally(() => starting.delete(path))

    starting.set(path, mine)

    return mine
  }

  // The run, when `id` is still the Idea's latest.
  const find = async (entry: Entry, idea: number, id: string): Promise<SkillRun | null> => {
    const run = await read(entry, idea)

    return run?.id === id ? run : null
  }

  // Ends an unfinished run, and its program with everything it started. An
  // ended run stays as it is.
  const stop = async (entry: Entry, idea: number, id: string): Promise<SkillRun | null> => {
    const path = pathOf(deps.dataDir, entry, idea)
    const run = await find(entry, idea, id)

    if (run === null || isEnded(run)) {
      return run
    }

    const working = live.get(path)
    const turn = run.turns.at(-1)

    run.state = 'stopped'
    run.endedAt = now()

    if (turn !== undefined) {
      turn.endedAt ??= run.endedAt
    }

    await working?.turn?.stop()
    await save(path, run)

    return run
  }

  // Ends a run at the Round the user is looking at, with no further turn.
  // `stale` when that Round is no longer the one waiting.
  const decline = async (entry: Entry, idea: number, id: string, round: number): Promise<SkillRun | null | 'stale'> => {
    const run = await find(entry, idea, id)

    if (run === null) {
      return null
    }

    if (run.state !== 'waiting' || round !== run.turns.length) {
      return 'stale'
    }

    run.state = 'declined'
    run.endedAt = now()
    await save(pathOf(deps.dataDir, entry, idea), run)

    return run
  }

  return { read, start, stop, decline }
}
