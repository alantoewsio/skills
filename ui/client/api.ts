// The client's one way to the server: reads, and writes through the action
// registry. Pages refetch when the tab regains focus, after any write and on
// Refresh; nothing polls.
import * as React from 'react'
import { toast } from '@ui-sdk/react/toast'

import type { ActionResult, IdeaTickets, PrDetail, Project, ProjectSummary, Waiting } from '../server/types.ts'

export type { ActionResult, IdeaTickets, PrDetail, Project, ProjectSummary }

const read = async <T>(path: string): Promise<T> => {
  const answer = await fetch(path, { headers: { accept: 'application/json' } })
  const body = (await answer.json()) as T & { error?: string }

  if (!answer.ok) {
    throw new Error(body.error ?? `HTTP ${answer.status}`)
  }

  return body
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

export type Resource<T> = { data: T | null; error: string | null; isLoading: boolean }

// Reads `path`, again whenever the generation moves; the last data stays
// on screen while a refetch runs. `first` is the path for the first read.
const useResource = <T>(path: string | null, first?: string): Resource<T> => {
  const generationNow = useGeneration()
  const [state, setState] = React.useState<Resource<T> & { path: string | null }>({ data: null, error: null, isLoading: true, path })
  const seen = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (path === null) {
      return
    }

    let isCurrent = true
    const isFirst = seen.current !== path

    seen.current = path
    setState(previous => ({ ...previous, isLoading: true, ...(previous.path === path ? {} : { data: null, error: null, path }) }))
    read<T>(isFirst && first !== undefined ? first : path).then(
      data => isCurrent && setState({ data, error: null, isLoading: false, path }),
      (error: Error) => isCurrent && setState(previous => ({ ...previous, error: error.message, isLoading: false })),
    )

    return () => {
      isCurrent = false
    }
  }, [path, first, generationNow])

  return state.path === path ? state : { data: null, error: null, isLoading: true }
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
