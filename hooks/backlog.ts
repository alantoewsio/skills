// Pure logic for the dev-skills pane: no `$`, so tests run it directly.

import type { GroomingStatus, IdeaRow, IdeaStatus, ListedStatus, SkillRow } from '../types'

export type SkillEntry = SkillRow & { isUserInvoked: boolean }

// The grooming statuses, with `planning`, the legacy status they replace:
// the one runtime list, which the pane's list and the session title's status
// sets derive from. `satisfies` holds it to the GroomingStatus type, every
// member once and nothing else, so the two cannot drift.
const GROOMING = { planning: true, grooming: true, 'has-spec': true, 'has-tickets': true } satisfies Record<GroomingStatus, true>

export const GROOMING_STATUSES = Object.keys(GROOMING) as GroomingStatus[]

// The statuses the pane lists: `new`, every grooming status, and `uat`, where
// the built work waits on the person.
export const LISTED_STATUSES: readonly ListedStatus[] = ['new', ...GROOMING_STATUSES, 'uat']

// Whether an Idea can still be groomed or rejected: built work (`uat`) can't.
export const isGroomable = (idea: IdeaRow): boolean => idea.status !== 'uat'

// The tracker doc's "List by status" operation, when it is one runnable
// command: the text in its first backticks, with `<status>` still in it.
// A pipe, redirect or subshell means it needs a shell, which the pane
// doesn't run, so the pane falls back to its Refresh button.
export const findListCommand = (trackerDoc: string): string | null =>
  findCommand(trackerDoc, 'List by status', ['status'])

// The command in the first backticks of the operation labelled `label`, when
// it holds every placeholder and needs no shell once they are taken out.
const findCommand = (trackerDoc: string, label: string, placeholders: readonly string[]): string | null => {
  const line = trackerDoc
    .split(/\r?\n/)
    .find(one => one.includes(`**${label}**`))
  const command = line?.match(/`([^`]+)`/)?.[1]?.trim()

  if (command === undefined || placeholders.some(name => !command.includes(`<${name}>`))) {
    return null
  }

  const bare = placeholders.reduce((text, name) => text.replaceAll(`<${name}>`, ''), command)

  return /[|<>;&$`]/.test(bare) ? null : command
}

export type RecordCommands = { read: string; edit: string }

// The tracker's Read and Edit operations, when both are single commands the
// pane can fill in (ADR 0007). A local-files tracker has neither.
export const findRecordCommands = (trackerDoc: string): RecordCommands | null => {
  const read = findCommand(trackerDoc, 'Read', ['n'])
  const edit = findCommand(trackerDoc, 'Edit name, description, score or links', ['n', 'name', 'body'])

  return read === null || edit === null ? null : { read, edit }
}

// The tracker's Create operation, when it is one command with the name and
// body to fill in (the dev-skills UI's Add Idea, ADR 0008).
export const findCreateCommand = (trackerDoc: string): string | null => findCommand(trackerDoc, 'Create', ['name', 'body'])

// Splits the command first, then swaps each `<placeholder>` inside a token,
// so a value is always whole arguments' text and never parsed as a command.
export const fillArgv = (command: string, values: Record<string, string>): string[] =>
  splitArgv(command).map(token =>
    token.replace(/<(\w+)>/g, (whole, name: string) => values[name] ?? whole),
  )

export type IdeaRecord = {
  id: number
  name: string
  description: string
  score: number
  // The title and body as read, to tell whether they changed before a write.
  title: string
  body: string
}

const RECORD_LINE = /^(Score|Linked|Added):/

// The record lines (`Score:`, `Linked:`, `Added:`) the body opens with, and
// the description after them. A body that opens with anything else (an issue
// written outside the skills) is all description.
const splitBody = (body: string): { head: string[]; description: string } => {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const end = lines.findIndex(line => !RECORD_LINE.test(line))
  const head = end === -1 ? lines : lines.slice(0, end)

  return { head, description: lines.slice(head.length).join('\n').trim() }
}

// Reads the tracker's Read output (GitHub's or GitLab's field names).
export const parseRecord = (json: string): IdeaRecord => {
  const issue = JSON.parse(json) as RawIssue
  const body = issue.body ?? issue.description ?? ''
  const title = issue.title ?? ''

  return {
    id: issue.number ?? issue.iid ?? 0,
    name: title,
    description: splitBody(body).description,
    score: scoreOf(body),
    title,
    body,
  }
}

// The body to write: the new Score and description, every other record line
// kept as it was, in its place. A body with no record lines gets the Record
// format's own.
export const composeBody = (body: string, score: number, description: string): string => {
  const { head } = splitBody(body)
  const scoreLine = `Score: ${score}`
  const lines = head.length === 0 ? [scoreLine, 'Linked: none'] : head.map(line => (/^Score:/.test(line) ? scoreLine : line))

  return [...(lines.some(line => line === scoreLine) ? lines : [scoreLine, ...lines]), '', description.trim()].join('\n')
}

export type Draft = { name: string; description: string; score: string }

// Why a draft can't be saved, or null when it can.
export const draftProblem = (draft: Draft): string | null => {
  if (draft.name.trim() === '') {
    return 'The name is empty.'
  }

  if (/[\r\n]/.test(draft.name.trim())) {
    return 'The name must be one line.'
  }

  return /^\d+$/.test(draft.score.trim()) ? null : 'The Score must be a whole number, 0 or more.'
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

// Whether the `Linked:` line names a spec. to-spec-idea links the one spec,
// and to-tickets-idea links tickets only to an Idea that links no spec, so
// a single link is the spec and several are tickets. Links are `#<n>` refs
// (GitHub, GitLab) or paths (a local tracker), so the count holds whatever
// separates them: commas, spaces, semicolons or words.
const linksSpec = (body: string): boolean => {
  const linked = body.match(/^Linked:(.*)$/m)?.[1] ?? ''
  const refs = linked.match(/#\d+/g)
  const links = refs ?? linked.split(/[\s,;]+/).filter(token => /[/.]/.test(token))

  return links.length === 1
}

// Reads a tracker's JSON list (GitHub's or GitLab's field names) as Ideas.
export const parseIdeas = (json: string, status: IdeaStatus): IdeaRow[] => {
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
      hasSpec: linksSpec(body),
    }
  })
}

// The skill that builds an Idea: through the spec it links, else from the
// Idea alone.
const implementSkill = (idea: IdeaRow): string => (idea.hasSpec ? 'implement-spec-idea' : 'implement-idea')

const GROOMING_STEPS = ['to-spec-idea', 'to-spec-idea-visual', 'to-tickets-idea', 'to-tickets-idea-visual', 'implement-idea']

// The skills that come next for an Idea, by its status: the pane offers each
// as a button.
export const nextSkills = (idea: IdeaRow): readonly string[] => {
  switch (idea.status) {
    case 'planning':
    case 'grooming':
      return GROOMING_STEPS
    case 'has-spec':
      return ['to-tickets-idea', 'to-tickets-idea-visual', 'implement-idea']
    case 'has-tickets':
      // Tickets made from a spec are built through it.
      return [implementSkill(idea)]
    case 'uat':
      // Plan the acceptance test, or build again: that takes the Idea back
      // to `development` to fix what acceptance found.
      return ['to-uat-plan-idea', implementSkill(idea)]
    default:
      return []
  }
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
