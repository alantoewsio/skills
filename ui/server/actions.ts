// The action registry: every write the UI makes is a named action with an
// input check and a runner (ADR 0008). `tracker` fills the tracker doc's own
// Idea commands (ADR 0007), `gh` writes GitHub, `git` the local repo. A
// `skill` or `ai` runner slots in here later without reshaping the UI.
// Status changes and merges of Ideas are never actions: the UI offers their
// skill commands to copy.

import { join } from 'node:path'

import { composeBody, fillArgv, findCreateCommand, findRecordCommands, parseRecord } from '../../hooks/backlog.ts'
import type { RecordCommands } from '../../hooks/backlog.ts'
import type { Deps } from './deps.ts'
import { fetchProject, TRACKER_DOC } from './project.ts'
import type { Entry } from './registry.ts'
import type { ActionResult } from './types.ts'

export type RunnerKind = 'tracker' | 'gh' | 'git'

type Context = { deps: Deps; entry: Entry }

type Action<I> = {
  runner: RunnerKind
  // The input, checked; or why it can't run.
  parse: (raw: unknown) => I | string
  run: (context: Context, input: I) => Promise<ActionResult>
}

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

class Refused extends Error {}

const exec = async ({ deps, entry }: Context, argv: string[]): Promise<string> => {
  const result = await deps.run(argv, { cwd: entry.path })

  if (result.code !== 0) {
    throw new Refused(firstLine(result.stderr) || firstLine(result.stdout) || `exit code ${result.code}`)
  }

  return result.stdout
}

const record = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

// The tracker doc's commands, read from the project each time so an edit to
// the doc takes effect at once.
const trackerCommands = async ({ deps, entry }: Context): Promise<RecordCommands & { create: string }> => {
  let doc: string

  try {
    doc = await deps.files.read(join(entry.path, TRACKER_DOC))
  } catch {
    throw new Refused(`No ${TRACKER_DOC} in this project. Set up dev skills on the project's Status page.`)
  }

  const commands = findRecordCommands(doc)
  const create = findCreateCommand(doc)

  if (commands === null || create === null) {
    throw new Refused("The tracker doc's Read, Edit and Create lines aren't single commands. Re-run setup on the project's Status page.")
  }

  return { ...commands, create }
}

const readIdea = async (context: Context, commands: RecordCommands, id: number) =>
  parseRecord(await exec(context, fillArgv(commands.read, { n: String(id) })))

const writeIdea = (context: Context, commands: RecordCommands, id: number, name: string, body: string) =>
  exec(context, fillArgv(commands.edit, { n: String(id), name, body }))

const VOTES = new Set([1, 2, 5, 10, -1, -2, -5, -10])

const setScore = async (context: Context, id: number, score: (current: number) => number): Promise<number> => {
  const commands = await trackerCommands(context)
  const idea = await readIdea(context, commands, id)
  const next = Math.max(0, score(idea.score))

  await writeIdea(context, commands, id, idea.title, composeBody(idea.body, next, idea.description))

  return next
}

const actions = {
  'idea.add': {
    runner: 'tracker',
    parse: raw => {
      const input = record(raw)
      const name = text(input?.name).trim()

      if (name === '' || /[\r\n]/.test(name)) {
        return 'An Idea needs a one-line name.'
      }

      return { name, description: text(input?.description).trim() }
    },
    run: async (context, { name, description }) => {
      const { create } = await trackerCommands(context)
      const out = await exec(context, fillArgv(create, { name, body: `Score: 0\nLinked: none\n\n${description}` }))
      const id = out.match(/\/issues\/(\d+)/)?.[1]

      return { ok: true, message: id === undefined ? `Added ${name}.` : `Added Idea #${id}.` }
    },
  } satisfies Action<{ name: string; description: string }>,

  'idea.edit': {
    runner: 'tracker',
    parse: raw => {
      const input = record(raw)
      const name = text(input?.name).trim()
      const base = record(input?.base)

      if (!isWhole(input?.id)) {
        return 'Which Idea?'
      }

      if (name === '' || /[\r\n]/.test(name)) {
        return 'The name must be one line, not empty.'
      }

      if (!isWhole(input.score) || input.score < 0) {
        return 'The Score must be a whole number, 0 or more.'
      }

      if (base === null) {
        return 'The edit has no base to check it against.'
      }

      return {
        id: input.id,
        name,
        description: text(input.description),
        score: input.score,
        base: { title: text(base.title), body: text(base.body) },
      }
    },
    // Reads the Idea again first: changed since the form opened, the save is
    // refused once and the current record returned, so the form keeps the
    // person's text and a second save, against that record, overwrites it.
    run: async (context, { id, name, description, score, base }) => {
      const commands = await trackerCommands(context)
      const latest = await readIdea(context, commands, id)

      if (latest.title !== base.title || latest.body !== base.body) {
        return {
          ok: false,
          error: `#${id} changed since you opened it (now "${latest.name}", ${latest.score} pts). Save again to write your text over it.`,
          stale: { title: latest.title, body: latest.body, name: latest.name, score: latest.score },
        }
      }

      await writeIdea(context, commands, id, name, composeBody(latest.body, score, description))

      return { ok: true, message: `Saved #${id}.` }
    },
  } satisfies Action<{ id: number; name: string; description: string; score: number; base: { title: string; body: string } }>,

  'idea.vote': {
    runner: 'tracker',
    parse: raw => {
      const input = record(raw)

      return isWhole(input?.id) && isWhole(input.delta) && VOTES.has(input.delta)
        ? { id: input.id, delta: input.delta }
        : 'A vote is 1, 2, 5 or 10, up or down.'
    },
    run: async (context, { id, delta }) => {
      const score = await setScore(context, id, current => current + delta)

      return { ok: true, message: `#${id}: ${score} pts.` }
    },
  } satisfies Action<{ id: number; delta: number }>,

  'idea.setScore': {
    runner: 'tracker',
    parse: raw => {
      const input = record(raw)

      return isWhole(input?.id) && isWhole(input.score) && input.score >= 0
        ? { id: input.id, score: input.score }
        : 'The Score must be a whole number, 0 or more.'
    },
    run: async (context, { id, score }) => {
      await setScore(context, id, () => score)

      return { ok: true, message: `#${id}: Score set to ${score}.` }
    },
  } satisfies Action<{ id: number; score: number }>,

  // Files an Issue with only the labels chosen: no triage labels, which
  // /triage decides.
  'issue.file': {
    runner: 'gh',
    parse: raw => {
      const input = record(raw)
      const title = text(input?.title).trim()
      const labels = Array.isArray(input?.labels) ? input.labels.filter(label => typeof label === 'string' && label !== '') : []

      return title === '' ? 'An Issue needs a title.' : { title, body: text(input?.body), labels: labels as string[] }
    },
    run: async (context, { title, body, labels }) => {
      const out = await exec(context, [
        'gh',
        'issue',
        'create',
        '--title',
        title,
        '--body',
        body,
        ...labels.flatMap(label => ['--label', label]),
      ])
      const id = out.match(/\/issues\/(\d+)/)?.[1]

      return { ok: true, message: id === undefined ? 'Filed the Issue.' : `Filed #${id}.` }
    },
  } satisfies Action<{ title: string; body: string; labels: string[] }>,

  'pr.approve': {
    runner: 'gh',
    parse: raw => {
      const input = record(raw)

      return isWhole(input?.number) ? { number: input.number, body: text(input.body).trim() } : 'Which pull request?'
    },
    run: async (context, { number, body }) => {
      await exec(context, ['gh', 'pr', 'review', String(number), '--approve', ...(body === '' ? [] : ['--body', body])])

      return { ok: true, message: `Approved #${number}.` }
    },
  } satisfies Action<{ number: number; body: string }>,

  'pr.requestChanges': {
    runner: 'gh',
    parse: raw => {
      const input = record(raw)
      const body = text(input?.body).trim()

      if (!isWhole(input?.number)) {
        return 'Which pull request?'
      }

      return body === '' ? 'Say what needs to change.' : { number: input.number, body }
    },
    run: async (context, { number, body }) => {
      await exec(context, ['gh', 'pr', 'review', String(number), '--request-changes', '--body', body])

      return { ok: true, message: `Requested changes on #${number}.` }
    },
  } satisfies Action<{ number: number; body: string }>,

  // Fast-forwards the local default branch to GitHub's. Refused on a dirty
  // tree or a diverged branch; it never merges anything but a fast-forward,
  // and never rebases.
  'repo.fastForward': {
    runner: 'git',
    parse: () => ({}),
    run: async context => {
      const main = context.entry.defaultBranch
      const dirty = (await exec(context, ['git', 'status', '--porcelain'])).split(/\r?\n/).filter(Boolean).length

      if (dirty > 0) {
        return { ok: false, error: `Can't update ${main}: ${dirty} uncommitted file${dirty === 1 ? '' : 's'}. Commit or stash them first.` }
      }

      const [behind = 0, ahead = 0] = (await exec(context, ['git', 'rev-list', '--left-right', '--count', `origin/${main}...${main}`]))
        .trim()
        .split(/\s+/)
        .map(Number)

      if (ahead > 0 && behind > 0) {
        return { ok: false, error: `Can't update ${main}: it has diverged (${ahead} local, ${behind} on GitHub). Merge or rebase it yourself.` }
      }

      if (behind === 0) {
        return { ok: true, message: `${main} is already up to date.` }
      }

      const current = (await exec(context, ['git', 'rev-parse', '--abbrev-ref', 'HEAD'])).trim()

      await exec(
        context,
        current === main ? ['git', 'merge', '--ff-only', `origin/${main}`] : ['git', 'fetch', 'origin', `${main}:${main}`],
      )

      return { ok: true, message: `Fast-forwarded ${main} by ${behind} commit${behind === 1 ? '' : 's'}.` }
    },
  } satisfies Action<Record<string, never>>,

  'project.refresh': {
    runner: 'git',
    parse: () => ({}),
    run: async ({ deps, entry }) => {
      await fetchProject(deps, entry.path)

      return { ok: true, message: 'Refreshed.' }
    },
  } satisfies Action<Record<string, never>>,
} as const

export type ActionName = keyof typeof actions

export const ACTION_NAMES = Object.keys(actions) as ActionName[]

export const runnerOf = (name: ActionName): RunnerKind => actions[name].runner

const isAction = (name: string): name is ActionName => Object.hasOwn(actions, name)

// Runs a named action; null when there is no such action.
export const runAction = async (context: Context, name: string, raw: unknown): Promise<ActionResult | null> => {
  if (!isAction(name)) {
    return null
  }

  const action = actions[name] as Action<unknown>
  const input = action.parse(raw)

  if (typeof input === 'string') {
    return { ok: false, error: input }
  }

  try {
    return await action.run(context, input)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
