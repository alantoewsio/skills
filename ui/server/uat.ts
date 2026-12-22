// The UAT plan of a Build (Idea #8, ticket #85): the one pull request comment
// that /to-uat-plan publishes, opening with `## UAT plan`, a task-list
// checkbox and a Result line per step. The flyout reads it, and each Pass or
// Fail edits it, so the terminal and the page read the same record.

import { join } from 'node:path'

import type { Deps } from './deps.ts'
import type { Entry } from './registry.ts'
import type { UatPlan, UatRead, UatResult, UatStep } from './types.ts'

const HEADING = '## UAT plan'
const COVERED = 'Covered by automated tests'
const STEP = /^- \[( |x|X)\] \*\*(\d+)\.\s+(.*?)\*\*\s*$/
const FIELD = /^(\s+)(Expected|Checks|Result):[ \t]?(.*)$/
// A note is one line of the comment, and no longer than this.
export const NOTE_LENGTH = 2000

export type UatStepRequest = { id: string; step: number; result: UatResult; note: string }

// A step marked Pass or Fail: exactly these fields, the note one line long
// once it is in the comment.
export const parseUatStep = (raw: unknown): UatStepRequest | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { id, step, result, note, ...rest } = raw as Record<string, unknown>

  return Object.keys(rest).length === 0 &&
    typeof id === 'string' &&
    Number.isSafeInteger(step) &&
    (result === 'pass' || result === 'fail' || result === null) &&
    typeof note === 'string' &&
    note.length <= NOTE_LENGTH
    ? { id, step: step as number, result, note }
    : null
}

type Comment = { id: number; url: string; body: string }

// The plan in a comment's body, or null when it holds none.
export const parsePlan = ({ id, url, body }: Comment): UatPlan | null => {
  if (!body.startsWith(HEADING)) {
    return null
  }

  const steps: UatStep[] = []
  const covered: string[] = []
  let area = ''
  let current: UatStep | null = null

  for (const line of body.split(/\r?\n/)) {
    const heading = line.match(/^###\s+(.*)$/)
    const step = line.match(STEP)
    const field = line.match(FIELD)

    if (heading !== null) {
      area = heading[1]?.trim() ?? ''
      current = null
    } else if (step !== null) {
      current = { n: Number(step[2]), area, action: step[3] ?? '', expected: '', checks: '', result: step[1] === ' ' ? null : 'pass', note: '' }
      steps.push(current)
    } else if (field !== null && current !== null) {
      const text = field[3]?.trim() ?? ''

      if (field[2] === 'Expected') {
        current.expected = text
      } else if (field[2] === 'Checks') {
        current.checks = text
      } else {
        current.note = current.result === 'pass' ? '' : text
        current.result = current.result === 'pass' ? 'pass' : text === '' ? null : 'fail'
      }
    } else if (area === COVERED && line.startsWith('- ')) {
      covered.push(line.slice(2).trim())
    }
  }

  return { comment: id, url, steps, covered }
}

// The body with step `n` marked: ticked when it passed, its Result line the
// note when it failed, and both cleared when it is still to try. Every other
// line stays as it was. Null when the body has no such step.
export const markStep = (body: string, n: number, result: UatResult, note: string): string | null => {
  const lines = body.split('\n')
  const at = lines.findIndex(line => line.replace(/\r$/, '').match(STEP)?.[2] === String(n))

  if (at === -1) {
    return null
  }

  const said = result === 'fail' ? oneLine(note) || 'Failed' : ''

  lines[at] = (lines[at] ?? '').replace(/^- \[( |x|X)\]/, result === 'pass' ? '- [x]' : '- [ ]')

  let end = at + 1
  let resultAt = -1
  let indent = '  '

  while (end < lines.length) {
    const field = (lines[end] ?? '').replace(/\r$/, '').match(FIELD)

    if (field === null) {
      break
    }

    indent = field[1] ?? indent

    if (field[2] === 'Result') {
      resultAt = end
    }

    end += 1
  }

  const line = `${indent}Result:${said === '' ? '' : ` ${said}`}`

  if (resultAt === -1) {
    lines.splice(end, 0, line)
  } else {
    lines[resultAt] = (lines[resultAt] ?? '').endsWith('\r') ? `${line}\r` : line
  }

  return lines.join('\n')
}

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

const repoOf = (entry: Entry): string => `${entry.owner}/${entry.repo}`

const failed = (stderr: string, what: string): string => `${what} (${stderr.trim() || 'gh failed'})`

// The plan comment of pull request `pr`: the last that opens with the heading.
export const readPlan = async (deps: Deps, entry: Entry, pr: number): Promise<UatRead> => {
  const listed = await deps.run(['gh', 'api', `repos/${repoOf(entry)}/issues/${pr}/comments`, '--paginate', '--jq', '.[] | {id, html_url, body}'], { cwd: entry.path })

  if (listed.code !== 0) {
    return { plan: null, error: failed(listed.stderr, `The comments of pull request #${pr} couldn't be read`) }
  }

  const found = listed.stdout
    .split('\n')
    .flatMap(line => {
      try {
        const raw = JSON.parse(line) as { id?: unknown; html_url?: unknown; body?: unknown }

        return typeof raw.id === 'number' && typeof raw.body === 'string' ? [{ id: raw.id, url: typeof raw.html_url === 'string' ? raw.html_url : '', body: raw.body }] : []
      } catch {
        return []
      }
    })
    .map(parsePlan)
    .filter(plan => plan !== null)

  return { plan: found.at(-1) ?? null, error: null }
}

// One edit of a plan comment at a time, so two clicks never lose one.
const editing = new Map<number, Promise<unknown>>()

// Marks step `n` of the plan comment `comment` as GitHub has it now, and
// saves it. The plan as it then is, `missing` when the step isn't in it, or
// why it couldn't be saved.
export const writeStep = (deps: Deps, entry: Entry, comment: number, n: number, result: UatResult, note: string): Promise<UatRead | 'missing'> => {
  const work = async (): Promise<UatRead | 'missing'> => {
    const path = `repos/${repoOf(entry)}/issues/comments/${comment}`
    const got = await deps.run(['gh', 'api', path], { cwd: entry.path })

    if (got.code !== 0) {
      return { plan: null, error: failed(got.stderr, "The UAT plan couldn't be read") }
    }

    let now: Comment

    try {
      const raw = JSON.parse(got.stdout) as { id: number; html_url: string; body: string }

      now = { id: raw.id, url: raw.html_url, body: raw.body }
    } catch {
      return { plan: null, error: "The UAT plan couldn't be read: GitHub's answer wasn't JSON." }
    }

    const body = parsePlan(now) === null ? null : markStep(now.body, n, result, note)

    if (body === null) {
      return 'missing'
    }

    const file = join(deps.dataDir, `uat-comment-${comment}.json`).replaceAll('\\', '/')

    await deps.files.write(file, JSON.stringify({ body }))
    const saved = await deps.run(['gh', 'api', path, '--method', 'PATCH', '--input', file], { cwd: entry.path })

    if (saved.code !== 0) {
      return { plan: parsePlan(now), error: failed(saved.stderr, "The UAT plan couldn't be saved") }
    }

    return { plan: parsePlan({ ...now, body }), error: null }
  }

  const mine = (editing.get(comment) ?? Promise.resolve()).then(work, work)

  editing.set(comment, mine.catch(() => undefined))

  return mine
}

// The failed steps in words, as a revise for the Build.
export const failuresInWords = (plan: UatPlan, pr: number, skill: string, idea: number): string | null => {
  const failing = plan.steps.filter(step => step.result === 'fail')

  if (failing.length === 0) {
    return null
  }

  return [
    `The user tried the UAT plan on pull request #${pr}, and ${failing.length === 1 ? 'this step' : 'these steps'} failed:`,
    '',
    ...failing.flatMap(step => [`- ${step.n}. ${step.action}`, `  Expected: ${step.expected}`, `  Checks: ${step.checks}`, `  What happened: ${step.note}`]),
    '',
    `Fix them, as /${skill} ${idea} does with failed steps, on the same branch, and push to the same pull request: open no other. The Idea is in development until you are done.`,
  ].join('\n')
}
