// The client's one way to the server: reads, and writes through the action
// registry. Pages refetch when the tab regains focus, after any write and on
// Refresh; only a Skill run that is working, or whose Lookups are, is read
// again and again.
import * as React from 'react'
import { toast } from '@ui-sdk/react/toast'

import type { ActionResult, Answer, Attachment, Drafts, HarnessId, HarnessStatus, IdeaTickets, LaunchConfig, LaunchView, MergeProblem, PermissionModeId, PrDetail, Problem, Project, ProjectSummary, RunnableSkill, RunsOverview, ServerSettings, SkillRun, SkillRunSettings, StageTokens, StartProblem, Tokens, TurnStep, UatRead, UatResult, UnfinishedRun, Waiting } from '../server/types.ts'

export type { ActionResult, IdeaTickets, PrDetail, Project, ProjectSummary }

// A read that failed, with what to do about it.
class ReadError extends Error {
  readonly problem: Problem

  constructor(message: string, problem: Problem) {
    super(message)
    this.problem = problem
  }
}

const NO_SERVER = "The dev-skills UI's server isn't answering."

const noServer = (): ReadError =>
  new ReadError(NO_SERVER, {
    title: "The UI's server isn't running",
    detail: null,
    folder: null,
    steps: [{ text: "It was stopped, or it ended after its idle time. In a Claude Code session in the project's folder, run:", command: '/dev-skills-ui' }],
    restart: null,
  })

// An error that came without a problem, as from an older server.
const unexplained = (detail: string): Problem => ({
  title: "The UI couldn't read this",
  detail,
  folder: null,
  steps: [
    { text: 'Choose Try again: a passing problem is gone the next time.', command: null },
    { text: 'If it stays, choose Restart the UI. That starts its server afresh.', command: null },
  ],
  restart: 'button',
})

const read = async <T>(path: string): Promise<T> => {
  const answer = await fetch(path, { headers: { accept: 'application/json' } }).catch((error: unknown) => {
    // What fetch throws when nothing answers.
    throw error instanceof TypeError ? noServer() : error
  })
  const body = (await answer.json()) as T & { error?: string; problem?: Problem }

  if (!answer.ok) {
    const message = body.error ?? `HTTP ${answer.status}`

    throw new ReadError(message, body.problem ?? unexplained(message))
  }

  return body
}

// Which server process answers; null when none does.
const serverInstance = async (): Promise<string | null> => {
  try {
    const answer = await fetch('/_/health', { cache: 'no-store', signal: AbortSignal.timeout(2_000) })

    return answer.ok ? (((await answer.json()) as { instance?: string }).instance ?? 'unnamed') : null
  } catch {
    return null
  }
}

const SERVER_POLL_MS = 300
const SERVER_WAIT_MS = 20_000

const waitFor = async (isDone: (instance: string | null) => boolean): Promise<boolean> => {
  for (const end = Date.now() + SERVER_WAIT_MS; Date.now() < end; ) {
    if (isDone(await serverInstance())) {
      return true
    }

    await new Promise(resolve => setTimeout(resolve, SERVER_POLL_MS))
  }

  return false
}

// Why the server refused `verb`, or null when it is on its way.
const askServer = async (verb: 'restart' | 'stop'): Promise<string | null> => {
  try {
    const answer = await fetch(`/_/api/${verb}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })

    if (answer.ok) {
      return null
    }

    // An older server has no restart.
    return answer.status === 404 ? `The running server can't ${verb} itself.` : (((await answer.json()) as { error?: string }).error ?? `HTTP ${answer.status}`)
  } catch {
    return NO_SERVER
  }
}

// 'back' once a new server answers in place of this one, 'lost' when none
// does, or why the running one stays.
export const restartServer = async (): Promise<'back' | 'lost' | { why: string }> => {
  const before = await serverInstance()

  if (before === null) {
    return 'lost'
  }

  const why = await askServer('restart')

  return why !== null ? { why } : (await waitFor(now => now !== null && now !== before)) ? 'back' : 'lost'
}

// Null once no server answers, or why it still does.
export const stopServer = async (): Promise<string | null> => {
  const why = await askServer('stop')

  return why === NO_SERVER ? null : (why ?? ((await waitFor(now => now === null)) ? null : 'The server is still running.'))
}

// Bumped after every write, on focus and on Refresh: every resource refetches.
let generation = 0
const listeners = new Set<() => void>()

export const invalidate = () => {
  generation += 1
  listeners.forEach(listener => listener())
}

window.addEventListener('focus', invalidate)

const useGeneration = () =>
  React.useSyncExternalStore(
    listener => (listeners.add(listener), () => void listeners.delete(listener)),
    () => generation,
  )

// `problem` explains `error`, for a page that couldn't load.
export type Resource<T> = { data: T | null; error: string | null; problem: Problem | null; isLoading: boolean }

// Reads `path`, again whenever the generation moves; the last data stays
// on screen while a refetch runs. `first` is the path for the first read.
const useResource = <T>(path: string | null, first?: string): Resource<T> => {
  const generationNow = useGeneration()
  const [state, setState] = React.useState<Resource<T> & { path: string | null }>({ data: null, error: null, problem: null, isLoading: true, path })
  const seen = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (path === null) {
      return
    }

    let isCurrent = true
    const isFirst = seen.current !== path

    seen.current = path
    setState(previous => ({ ...previous, isLoading: true, ...(previous.path === path ? {} : { data: null, error: null, problem: null, path }) }))
    read<T>(isFirst && first !== undefined ? first : path).then(
      data => isCurrent && setState({ data, error: null, problem: null, isLoading: false, path }),
      (error: Error) =>
        isCurrent &&
        setState(previous => ({ ...previous, error: error.message, problem: error instanceof ReadError ? error.problem : unexplained(error.message), isLoading: false })),
    )

    return () => {
      isCurrent = false
    }
  }, [path, first, generationNow])

  return state.path === path ? state : { data: null, error: null, problem: null, isLoading: true }
}

export const useProjects = () => useResource<ProjectSummary[]>('/_/api/projects')

// Opening a project fetches from GitHub first; later reads don't.
export const useProject = (slug: string | null) =>
  useResource<Project>(
    slug === null ? null : `/_/api/projects/${encodeURIComponent(slug)}`,
    slug === null ? undefined : `/_/api/projects/${encodeURIComponent(slug)}?fetch=1`,
  )

export const usePrDetail = (slug: string, number: number | null) =>
  useResource<PrDetail>(number === null ? null : `/_/api/projects/${encodeURIComponent(slug)}/prs/${number}`)

// An Idea's tickets, read when its page opens.
export const useIdeaTickets = (slug: string, id: number) =>
  useResource<IdeaTickets>(`/_/api/projects/${encodeURIComponent(slug)}/ideas/${id}/tickets`)

// How much work is waiting to be marked done or shipped. Read apart from the
// project, which would otherwise wait for it.
export const useWaiting = (slug: string) => useResource<Waiting>(`/_/api/projects/${encodeURIComponent(slug)}/waiting`)

// Which harnesses are installed and signed in. Read again on focus, so
// signing in from a terminal shows up on the way back.
export const useHarnesses = () => useResource<HarnessStatus[]>('/_/api/harnesses')

export type SettingsChange = {
  scope: 'machine' | 'project'
  enabled?: boolean | null
  harness?: HarnessId | null
  models?: Partial<Record<HarnessId, string | null>>
  permissionModes?: Partial<Record<HarnessId, PermissionModeId | null>>
}

// The Skill run settings, and a way to change them. A change shows at once
// and goes out after the ones before it, so quick arrow keys end on the
// choice they stopped at.
export const useSettings = (slug: string) => {
  const path = `/_/api/projects/${encodeURIComponent(slug)}/settings`
  const { data, error } = useResource<SkillRunSettings>(path)
  const [local, setLocal] = React.useState<SkillRunSettings | null>(null)
  const pending = React.useRef(0)
  const last = React.useRef<Promise<unknown>>(Promise.resolve())

  // A fresh read replaces what was shown for a save, unless one is under way.
  React.useEffect(() => {
    if (pending.current === 0) {
      setLocal(null)
    }
  }, [data])

  const send = async (change: SettingsChange, done: string) => {
    let saved: SkillRunSettings | null = null

    try {
      const answer = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) })
      const body = (await answer.json()) as SkillRunSettings & { error?: string }

      if (!answer.ok) {
        throw new Error(body.error ?? `HTTP ${answer.status}`)
      }

      saved = body
      toast.success(done)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    }

    pending.current -= 1

    if (pending.current === 0) {
      setLocal(saved)

      if (saved === null) {
        invalidate()
      }
    }

    return saved !== null
  }

  // Whether it was saved; a refusal is toasted.
  const change = (next: SettingsChange, done: string): Promise<boolean> => {
    pending.current += 1
    setLocal(shown => {
      const before = shown ?? data

      return before === null
        ? null
        : {
            ...before,
            [next.scope]: {
              ...before[next.scope],
              enabled: next.enabled === undefined ? before[next.scope].enabled : next.enabled,
              models: { ...before[next.scope].models, ...next.models },
              permissionModes: { ...before[next.scope].permissionModes, ...next.permissionModes },
            },
            // A Permission mode shows at once; the rest waits for the save.
            effective: {
              ...before.effective,
              permissionModes: Object.fromEntries(
                Object.entries(before.effective.permissionModes).map(([id, mode]) => [id, next.permissionModes?.[id as HarnessId] ?? mode]),
              ) as Record<HarnessId, PermissionModeId>,
            },
          }
    })
    const mine = last.current.then(() => send(next, done))

    last.current = mine

    return mine
  }

  return { data: local ?? data, error, change }
}

// The server's own settings, for every project, and a way to change them.
// Whether it was saved; a refusal is toasted.
export const useServerSettings = () => {
  const { data, error } = useResource<ServerSettings>('/_/api/server-settings')

  const change = async (next: ServerSettings, done: string): Promise<boolean> => {
    let isSaved = false

    try {
      const answer = await fetch('/_/api/server-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next) })
      const body = (await answer.json()) as { error?: string }

      if (!answer.ok) {
        throw new Error(body.error ?? `HTTP ${answer.status}`)
      }

      isSaved = true
      toast.success(done)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    }

    invalidate()

    return isSaved
  }

  return { data, error, change }
}

const POLL_MS = 1000
const OVERVIEW_POLL_MS = 3000

// Called whenever a run on this page starts, answers or ends.
const runListeners = new Set<() => void>()
const runChanged = () => runListeners.forEach(listener => listener())

// The project's unfinished runs, by Idea, and the Ideas with a run that
// waits for an answer. It is read again while any run works, wherever in the
// project the user is, and once a turn that could write has ended, the
// project is read again as well.
export type RunsAtAGlance = { waiting: ReadonlySet<number>; unfinished: ReadonlyMap<number, UnfinishedRun> }

export const useRunsOverview = (slug: string): RunsAtAGlance => {
  const path = `/_/api/projects/${encodeURIComponent(slug)}/runs`
  const { data } = useResource<RunsOverview>(path)
  const [shown, setShown] = React.useState<RunsOverview | null>(null)
  const lastWrite = React.useRef<string | null | undefined>(undefined)

  React.useEffect(() => {
    if (data !== null) {
      setShown(data)
    }
  }, [data])

  React.useEffect(() => {
    const reread = () => void read<RunsOverview>(path).then(setShown, () => undefined)

    runListeners.add(reread)

    return () => void runListeners.delete(reread)
  }, [path])

  const isWorking = shown?.unfinished.some(run => run.state === 'working') ?? false

  React.useEffect(() => {
    if (!isWorking) {
      return
    }

    const timer = setInterval(runChanged, OVERVIEW_POLL_MS)

    return () => clearInterval(timer)
  }, [isWorking])

  React.useEffect(() => {
    if (shown === null) {
      return
    }

    const before = lastWrite.current

    lastWrite.current = shown.lastWriteAt

    if (before !== undefined && shown.lastWriteAt !== null && shown.lastWriteAt > (before ?? '')) {
      invalidate()
    }
  }, [shown])

  return React.useMemo(
    () => ({
      // Waiting on the user: a Round, or a Build's permission prompt.
      waiting: new Set(shown?.unfinished.filter(run => run.state === 'waiting' || run.unanswered > 0).map(run => run.idea)),
      unfinished: new Map(shown?.unfinished.map(run => [run.idea, run])),
    }),
    [shown],
  )
}

// The UAT plan of the Idea's Build, from its pull request comment, read
// again whenever `at` changes (the Build's turn and state), and `mark`, which
// edits a step of that comment and shows the plan as it then is.
export const useUatPlan = (slug: string, idea: number, at: string | null) => {
  const path = `/_/api/projects/${encodeURIComponent(slug)}/ideas/${idea}/run/uat`
  const { data, error, isLoading } = useResource<UatRead>(at === null ? null : `${path}?at=${encodeURIComponent(at)}`)
  const [marked, setMarked] = React.useState<UatRead | null>(null)

  React.useEffect(() => setMarked(null), [data])

  const shown = marked ?? data

  return {
    plan: shown?.plan ?? null,
    error: error ?? shown?.error ?? null,
    isLoading,
    // Whether GitHub took it.
    mark: async (run: SkillRun, step: number, result: UatResult, note: string): Promise<boolean> => {
      try {
        const answer = await fetch(`${path.slice(0, -'/uat'.length)}/uat-step`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: run.id, step, result, note }),
        })
        const body = (await answer.json()) as UatRead & { error?: string | null }

        if (body.plan !== undefined) {
          setMarked({ plan: body.plan ?? shown?.plan ?? null, error: body.error ?? null })
        }

        if (!answer.ok) {
          toast.error(body.error ?? `HTTP ${answer.status}`)
        }

        return answer.ok
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : String(failure))

        return false
      }
    },
  }
}

// An Idea's latest Skill run, whatever its skill, read every second while it
// is working, and the ways to start one of `skill`, answer it and end it.
export const useIdeaRun = (slug: string, idea: number, skill: RunnableSkill = 'check') =>
  useSkillRun<StageTokens>(slug, `/_/api/projects/${encodeURIComponent(slug)}/ideas/${idea}/run`, other => ({ skill: other, idea }), skill)

// The project's saved run of a project-level entry (`setup`), the same way:
// started with no Idea, and its tokens one total.
export const useProjectRun = (slug: string, entry: RunnableSkill) =>
  useSkillRun<Tokens>(slug, `/_/api/projects/${encodeURIComponent(slug)}/project/${encodeURIComponent(entry)}/run`, other => ({ skill: other }), entry)

// A Skill run read at `path`, whose verbs are under it; `startBody` names
// what a start of `skill` (or another) is for. `T` is what its read says it used.
const useSkillRun = <T>(slug: string, path: string, startBody: (skill: RunnableSkill) => Record<string, unknown>, skill: RunnableSkill) => {
  const base = `/_/api/projects/${encodeURIComponent(slug)}`
  const { data, error } = useResource<{ run: SkillRun | null; earlier?: SkillRun[]; problem: string | null; tokens?: T }>(path)
  const [shown, setShown] = React.useState<SkillRun | null>(null)
  // What the runs used, as last read: per stage for an Idea's.
  const [tokens, setTokens] = React.useState<T | null>(null)
  // The ended runs of its chain before it, oldest first, as last read.
  const [earlier, setEarlier] = React.useState<SkillRun[]>([])
  // Whether the first read is shown: set with it, so a caller never sees it
  // read before the run it read is there.
  const [isRead, setRead] = React.useState(false)
  // Counts what was shown, so an answer that took longer than the next one
  // is dropped.
  const version = React.useRef(0)

  const show = (run: SkillRun | null) => {
    version.current += 1
    setShown(run)
  }

  React.useEffect(() => {
    if (data !== null) {
      show(data.run)
      setEarlier(data.earlier ?? [])
      setTokens(data.tokens ?? null)
      setRead(true)
    }
  }, [data])

  // The project's overview of its runs follows what this one does.
  React.useEffect(() => {
    if (shown !== null) {
      runChanged()
    }
  }, [shown?.id, shown?.state])

  // Read again while it works, and while Lookups may still change its Round.
  const isBusy = shown?.state === 'working' || (shown?.turns.at(-1)?.lookups ?? []).some(one => one.endedAt === null)

  React.useEffect(() => {
    if (!isBusy) {
      return
    }

    const timer = setInterval(() => {
      const asked = version.current

      read<{ run: SkillRun | null; earlier?: SkillRun[]; tokens?: T }>(path).then(
        ({ run, earlier: before, tokens: used }) => {
          setTokens(used ?? null)

          if (version.current === asked) {
            show(run)
            setEarlier(before ?? [])
          }
        },
        // The server may be restarting: the next read tells.
        () => undefined,
      )
    }, POLL_MS)

    return () => clearInterval(timer)
  }, [path, shown?.id, shown?.state, isBusy])

  const send = async (to: string, body: unknown): Promise<{ run?: SkillRun; problem?: StartProblem | { error: string } }> => {
    try {
      const answer = await fetch(to, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const result = (await answer.json()) as { run: SkillRun } & StartProblem

      if (!answer.ok) {
        return { problem: result }
      }

      show(result.run)

      return { run: result.run }
    } catch (failure) {
      return { problem: { error: failure instanceof Error ? failure.message : String(failure) } }
    }
  }

  const tell = async (verb: 'stop' | 'decline' | 'permit' | 'merge-docs', body: Record<string, unknown>): Promise<boolean> => {
    const { problem } = await send(`${path}/${verb}`, body)

    if (problem !== undefined) {
      // Another tab was quicker, or the server is gone: show what is so now.
      toast.error(problem.error)
      invalidate()
    }

    return problem === undefined
  }

  // Starts the run's next turn. The problem when the server asks the user
  // about billing first; any other is shown at once, as `tell` does.
  const next = async (verb: 'answer' | 'reply' | 'send-checks' | Exclude<TurnStep, 'fix-checks'>, body: Record<string, unknown>): Promise<StartProblem | null> => {
    const { problem } = await send(`${path}/${verb}`, body)

    if (problem !== undefined && 'reason' in problem && problem.reason === 'billing') {
      return problem
    }

    if (problem !== undefined) {
      toast.error(problem.error)
      invalidate()
    }

    return null
  }

  return {
    run: shown,
    tokens,
    isLoaded: isRead,
    error,
    // Why the Idea's saved run can't be shown.
    problem: shown === null ? (data?.problem ?? null) : null,
    earlier,
    // The problem, when it didn't start. `other` starts that skill instead,
    // as Build it does from a groom run; the run it ended joins `earlier`.
    start: async (isBillingAccepted: boolean, other: RunnableSkill = skill) => {
      const before = shown
      const { problem } = await send(`${base}/runs`, { ...startBody(other), isBillingAccepted })

      if (problem === undefined && before !== null && before.skill !== other) {
        invalidate()
      }

      return problem ?? null
    },
    // Allows or denies a permission prompt of the turn at work.
    permit: (run: SkillRun, prompt: string, allow: boolean) => tell('permit', { id: run.id, prompt, allow }),
    stop: (run: SkillRun) => tell('stop', { id: run.id }),
    // Tries a turn that was cut off or failed again. The problem, when nothing was started.
    retry: async (run: SkillRun, isBillingAccepted: boolean) => (await send(`${path}/retry`, { id: run.id, round: run.turns.length, isBillingAccepted })).problem ?? null,
    decline: (run: SkillRun) => tell('decline', { id: run.id, round: run.turns.length }),
    // Retry merge on a published spec's glossary and ADR pull request.
    mergeDocs: (run: SkillRun) => tell('merge-docs', { id: run.id, round: run.turns.length }),
    // One answer per question of the Round on screen. The billing question,
    // when the server asks it first.
    answer: (run: SkillRun, answers: Answer[], isBillingAccepted: boolean) => next('answer', { id: run.id, round: run.turns.length, answers, isBillingAccepted }),
    // What the user says instead, with the answers given so far.
    reply: (run: SkillRun, text: string, answers: Drafts, isBillingAccepted: boolean) => next('reply', { id: run.id, round: run.turns.length, text, answers, isBillingAccepted }),
    // Keeps a file the user pasted or dropped with the run. The attachment,
    // or why it wasn't kept, in words.
    attach: async (run: SkillRun, file: File): Promise<Attachment | { error: string }> => {
      try {
        const answer = await fetch(`${path}/attachments/${run.id}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) }, body: file })
        const result = (await answer.json()) as { attachment: Attachment } | { error: string }

        return 'attachment' in result ? result.attachment : { error: result.error }
      } catch (failure) {
        return { error: `${file.name} wasn't attached: ${failure instanceof Error ? failure.message : String(failure)}` }
      }
    },
    // Where an attachment of the run opens.
    attachmentHref: (run: SkillRun, attachment: Attachment) => `${path}/attachments/${run.id}/${attachment.id}`,
    // Where a prototype page of the groom run opens, read-only.
    prototypeHref: (name: string) => `${path}/prototypes/${encodeURIComponent(name)}`,
    // A groom run's stage step at the Round on screen: Write the spec or
    // Break into tickets, or Approve on the draft or the board. The billing
    // question, when the server asks it first. A Build's Generate test plan
    // and Send failures to Build are the same kind of step.
    step: (run: SkillRun, verb: Exclude<TurnStep, 'fix-checks'>, isBillingAccepted: boolean) => next(verb, { id: run.id, round: run.turns.length, isBillingAccepted }),
    // Merge PR on a Build's pull request. Why it merged nothing, such as
    // its failing checks; null once merged.
    merge: async (run: SkillRun): Promise<MergeProblem | null> => {
      const { problem } = await send(`${path}/merge`, { id: run.id })

      return problem === undefined ? null : ('reason' in problem ? (problem as unknown as MergeProblem) : { reason: 'merge', error: problem.error })
    },
    // Send checks to Build: a Build turn that fixes the checks failing now.
    sendChecks: (run: SkillRun, isBillingAccepted: boolean) => next('send-checks', { id: run.id, isBillingAccepted }),
    // What the user says in the Side chat: sent at once with the open
    // Round's drafts, or queued by the server while a turn works. Whether it
    // was taken, or the billing question when the server asks it first.
    say: async (run: SkillRun, text: string, answers: Drafts, isBillingAccepted: boolean, attachments: Attachment[] = []): Promise<StartProblem | boolean> => {
      const { problem } = await send(`${path}/reply`, { id: run.id, round: run.turns.length, text, answers, isBillingAccepted, ...(attachments.length === 0 ? {} : { attachments }) })

      if (problem === undefined) {
        return true
      }

      if ('reason' in problem && problem.reason === 'billing') {
        return problem
      }

      toast.error(problem.error)
      invalidate()

      return false
    },
    // Keeps the answers given so far. Whether it is settled: saved, or no
    // longer wanted because the Round was answered or ended elsewhere.
    draft: async (run: SkillRun, answers: Drafts): Promise<boolean> => {
      const body = JSON.stringify({ id: run.id, round: run.turns.length, answers })

      try {
        // It outlives the page, except when it is too long for that.
        const { ok, status } = await fetch(`${path}/draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 20_000 })
        const isGone = status === 409 || status === 404

        if (isGone) {
          invalidate()
        }

        return ok || isGone
      } catch {
        return false
      }
    },
  }
}

// Build and launch for an Idea's Build (#86): what the project declares,
// the program launched, read every second while it runs, and the ways to
// launch, stop it and save a launch command for the project.
export const useLaunch = (slug: string, idea: number) => {
  const base = `/_/api/projects/${encodeURIComponent(slug)}`
  const path = `${base}/ideas/${idea}/launch`
  const { data } = useResource<LaunchView>(path)
  const [view, setView] = React.useState<LaunchView | null>(null)

  React.useEffect(() => {
    if (data !== null) {
      setView(data)
    }
  }, [data])

  const isRunning = view?.launch?.state === 'running'

  React.useEffect(() => {
    if (!isRunning) {
      return
    }

    const timer = setInterval(() => {
      read<LaunchView>(path).then(setView, () => undefined)
    }, POLL_MS)

    return () => clearInterval(timer)
  }, [path, isRunning])

  // Whether it was done; why not is toasted.
  const post = async (to: string, body: unknown): Promise<boolean> => {
    try {
      const answer = await fetch(to, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const result = (await answer.json()) as LaunchView & { error?: string }

      if (!answer.ok) {
        toast.error(result.error ?? `HTTP ${answer.status}`)

        return false
      }

      if ('config' in result) {
        setView(result)
      }

      return true
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))

      return false
    }
  }

  return {
    view,
    // Launches the words of `config` the user was shown; the server refuses
    // other words, and a Build's own config unless `isConfirmed`.
    launch: (run: SkillRun, config: LaunchConfig, isConfirmed = false) => post(path, { id: run.id, argv: config.argv, isConfirmed }),
    stop: () => post(`${path}/stop`, {}),
    // Saves the project's launch command, then reads what it now declares:
    // that config, or null when saving failed.
    saveCommand: async (command: string | null): Promise<LaunchConfig | null> => {
      if (!(await post(`${base}/launch-command`, { command }))) {
        return null
      }

      const next = await read<LaunchView>(path).catch(() => null)

      if (next !== null) {
        setView(next)
      }

      return next?.config ?? null
    },
  }
}

// Runs a named action, toasts what happened or why it failed, and refetches.
export const act = async (slug: string, name: string, input: unknown): Promise<ActionResult> => {
  let result: ActionResult

  try {
    const answer = await fetch(`/_/api/projects/${encodeURIComponent(slug)}/actions/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })

    result = (await answer.json()) as ActionResult
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  if (result.ok) {
    toast.success(result.message)
  } else {
    toast.error(result.error)
  }

  invalidate()

  return result
}

export const relTime = (iso: string): string => {
  const seconds = (Date.now() - new Date(iso).getTime()) / 1000

  if (!Number.isFinite(seconds)) {
    return ''
  }

  if (seconds < 60) {
    return 'just now'
  }

  if (seconds < 3600) {
    return `${Math.round(seconds / 60)}m ago`
  }

  if (seconds < 86400) {
    return `${Math.round(seconds / 3600)}h ago`
  }

  return `${Math.round(seconds / 86400)}d ago`
}
