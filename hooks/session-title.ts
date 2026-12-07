// Pure logic for naming a session after the Idea it works on: no `$`, so
// tests run it directly. The skills never ask for this (ADR 0006): the mod
// reads the slash command the person typed and names the session for it.

import type { IdeaStatus } from '../types'

// What a session running an Idea skill is doing, by skill.
const VERBS: Record<string, string> = {
  'groom-idea': 'Grooming',
  'groom-idea-visual': 'Grooming',
  'groom-next-idea': 'Grooming',
  'groom-next-idea-visual': 'Grooming',
  'to-spec-idea': 'Writing spec for',
  'to-spec-idea-visual': 'Writing spec for',
  'to-tickets-idea': 'Writing tickets for',
  'to-tickets-idea-visual': 'Writing tickets for',
  'implement-idea': 'Implementing',
  'implement-spec-idea': 'Implementing',
}

// The skills that pick their own Idea: the top-scored `new` one.
const PICKS_NEXT = new Set(['groom-next-idea', 'groom-next-idea-visual'])

// The grooming statuses, with `planning`, the legacy status they replace.
const GROOMING: readonly IdeaStatus[] = ['planning', 'grooming', 'has-spec', 'has-tickets']

// The statuses an Idea can be in when each kind of skill names it by id.
const STATUSES_FOR: Record<string, readonly IdeaStatus[]> = {
  Grooming: ['new', ...GROOMING, 'rejected'],
  'Writing spec for': ['new', ...GROOMING],
  'Writing tickets for': ['new', ...GROOMING],
  Implementing: ['new', ...GROOMING, 'development'],
}

export type IdeaCommand =
  | { kind: 'id'; verb: string; id: number; statuses: readonly IdeaStatus[] }
  | { kind: 'next'; verb: string }

// The Idea skill a typed prompt runs, and the Idea it names: `/groom-idea 42`,
// `/dev-skills:implement-idea #42`, `/groom-next-idea`. Null for any other
// prompt, and for an Idea skill not given an Idea's id (a spec, a ticket's
// path, or nothing), whose Idea only the skill can resolve.
export const parseIdeaCommand = (prompt: string): IdeaCommand | null => {
  const match = prompt.trim().match(/^\/(?:[\w.-]+:)?([\w-]+)(?:\s+(.*))?$/s)
  const skill = match?.[1]
  const verb = skill === undefined ? undefined : VERBS[skill]

  if (skill === undefined || verb === undefined) {
    return null
  }

  if (PICKS_NEXT.has(skill)) {
    return { kind: 'next', verb }
  }

  const id = (match?.[2] ?? '').trim().match(/^#?(\d+)(?:\s|$)/)?.[1]

  return id === undefined
    ? null
    : { kind: 'id', verb, id: Number(id), statuses: STATUSES_FOR[verb] ?? [] }
}

export const titleFor = (verb: string, id: number, name?: string): string => {
  const trimmed = name?.trim() ?? ''

  return trimmed === '' ? `${verb} idea #${id}` : `${verb} idea #${id} - ${trimmed}`
}

// True when the session has no name of its own, or one this mod gave it, so
// a session that moves from grooming to implementing is renamed, and a name
// the person chose is never replaced.
export const mayRename = (current: string | undefined): boolean =>
  current === undefined ||
  current.trim() === '' ||
  new RegExp(`^(${[...new Set(Object.values(VERBS))].join('|')}) idea #\\d+( - |$)`).test(current)
