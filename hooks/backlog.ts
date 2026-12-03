// Pure logic for the dev-skills pane: no `$`, so tests run it directly.

import type { IdeaRow, ListedStatus, SkillRow } from '../types'

export type SkillEntry = SkillRow & { isUserInvoked: boolean }

// The tracker doc's "List by status" operation, when it is one runnable
// command: the text in its first backticks, with `<status>` still in it.
// A pipe, redirect or subshell means it needs a shell, which the pane
// doesn't run, so the pane falls back to its Refresh button.
export const findListCommand = (trackerDoc: string): string | null => {
  const line = trackerDoc
    .split(/\r?\n/)
    .find(one => /\*\*List by status\*\*/.test(one))
  const command = line?.match(/`([^`]+)`/)?.[1]?.trim()

  if (command === undefined || !command.includes('<status>')) {
    return null
  }

  return /[|<>;&$`]/.test(command.replace('<status>', '')) ? null : command
}

// Splits a command line into argv, honouring single and double quotes.
export const splitArgv = (command: string): string[] => {
  const argv: string[] = []
  let current = ''
  let quote: string | null = null
  let hasToken = false

  for (const char of command) {
    if (quote !== null) {
      if (char === quote) {
        quote = null
      } else {
        current += char
      }
    } else if (char === '"' || char === "'") {
      quote = char
      hasToken = true
    } else if (/\s/.test(char)) {
      if (hasToken) {
        argv.push(current)
        current = ''
        hasToken = false
      }
    } else {
      current += char
      hasToken = true
    }
  }

  if (hasToken) {
    argv.push(current)
  }

  return argv
}

export const listArgv = (command: string, status: string): string[] =>
  splitArgv(command.replaceAll('<status>', status))

type RawIssue = {
  number?: number
  iid?: number
  title?: string
  body?: string | null
  description?: string | null
  createdAt?: string
  created_at?: string
}

const scoreOf = (body: string): number => {
  const match = body.match(/^Score:\s*(\d+)/m)

  return match?.[1] === undefined ? 0 : Number(match[1])
}

const addedOf = (body: string, createdAt: string): string =>
  body.match(/^Added:\s*(\d{4}-\d{2}-\d{2})/m)?.[1] ?? createdAt.slice(0, 10)

// Reads a tracker's JSON list (GitHub's or GitLab's field names) as Ideas.
export const parseIdeas = (json: string, status: ListedStatus): IdeaRow[] => {
  const raw: unknown = JSON.parse(json)

  if (!Array.isArray(raw)) {
    throw new Error('expected a JSON array of issues')
  }

  return (raw as RawIssue[]).map(issue => {
    const body = issue.body ?? issue.description ?? ''

    return {
      id: issue.number ?? issue.iid ?? 0,
      name: issue.title ?? '',
      status,
      score: scoreOf(body),
      added: addedOf(body, issue.createdAt ?? issue.created_at ?? ''),
    }
  })
}

// Highest Score first; on a tie, the oldest first: /view-ideas's order.
export const sortIdeas = (ideas: IdeaRow[]): IdeaRow[] =>
  [...ideas].sort(
    (a, b) => b.score - a.score || a.added.localeCompare(b.added) || a.id - b.id,
  )

// The plugin manifest's skill paths, as `./skills/<bucket>/<name>`.
export const skillPaths = (pluginJson: string): string[] => {
  const manifest = JSON.parse(pluginJson) as { skills?: unknown }

  return Array.isArray(manifest.skills)
    ? manifest.skills.filter((one): one is string => typeof one === 'string')
    : []
}

const unquote = (value: string): string => {
  const trimmed = value.trim()

  return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed
}

// A SKILL.md's frontmatter: its name, description and whether only the
// person can invoke it (`disable-model-invocation: true`).
export const parseSkill = (skillMd: string): SkillEntry | null => {
  const front = skillMd.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]

  if (front === undefined) {
    return null
  }

  const field = (key: string): string | undefined =>
    front.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]

  const name = field('name')

  if (name === undefined) {
    return null
  }

  return {
    name: unquote(name),
    description: unquote(field('description') ?? ''),
    isUserInvoked: unquote(field('disable-model-invocation') ?? '') === 'true',
  }
}

// The command to run for a skill: the plugin's namespaced one when the
// session has it, else the bare name (a skills.sh or linked install).
export const commandFor = (
  skill: string,
  available: string[],
  plugin: string,
): string | null => {
  const namespaced = `${plugin}:${skill}`

  if (available.includes(namespaced)) {
    return namespaced
  }

  return available.includes(skill) ? skill : null
}
