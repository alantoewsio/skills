// Reading a saved Skill run back. The file may be cut short, edited, or from
// another version, so everything the server and the page rely on is checked.

import { IDEA_STATUSES } from './derive.ts'
import { HARNESS_IDS } from './harness-list.ts'
import { isRunnable } from './skills.ts'
import type { RunState, SkillRun } from './types.ts'

const STATES: readonly RunState[] = ['working', 'waiting', 'interrupted', 'failed', 'finished', 'declined', 'stopped']

type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText: Check = value => typeof value === 'string'
const isFlag: Check = value => typeof value === 'boolean'
const isDate: Check = value => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isStatus: Check = value => IDEA_STATUSES.some(one => one === value)
const orNull =
  (check: Check): Check =>
  value =>
    value === null || check(value)
const listOf =
  (check: Check): Check =>
  value =>
    Array.isArray(value) && value.every(check)
const shaped =
  (checks: Record<string, Check>): Check =>
  value =>
    isObject(value) && Object.entries(checks).every(([name, check]) => check(value[name]))

const isAnswer: Check = value =>
  isObject(value) && (value.kind === 'accepted' || (value.kind === 'text' && isText(value.text)) || (value.kind === 'choice' && Number.isSafeInteger(value.choice)))

const isIdeaState = shaped({ statuses: listOf(isStatus), isOpen: isFlag, linked: listOf(Number.isSafeInteger) })

const isTurnOf = (idea: number): Check => {
  const isChange = shaped({ kind: value => value === 'idea-status', idea: value => value === idea, from: orNull(isStatus), to: isStatus })

  return shaped({
    startedAt: isDate,
    endedAt: orNull(isDate),
    answers: orNull(listOf(isAnswer)),
    aside: orNull(shaped({ text: isText, round: value => Number.isSafeInteger(value) && (value as number) > 0 })),
    drafts: listOf(orNull(isAnswer)),
    before: isIdeaState,
    isOutdated: isFlag,
    change: orNull(isChange),
    written: orNull(value => isObject(value) && isFlag(value.isAsAccepted) && (value.idea === null ? isText(value.error) : isIdeaState(value.idea) && value.error === null)),
    steps: listOf(shaped({ id: isText, kind: isText, text: isText, isRefused: isFlag })),
    reply: orNull(
      shaped({
        message: isText,
        evidence: listOf(shaped({ text: isText, url: orNull(isText) })),
        isFinished: isFlag,
        questions: listOf(shaped({ text: isText, recommended: isText, choices: listOf(isText), change: orNull(isChange) })),
      }),
    ),
    error: orNull(shaped({ source: isText, message: isText })),
  })
}

// The run in a saved file's content, or null when it isn't one of `idea`.
export const parseRun = (saved: unknown, idea: number): SkillRun | null => {
  if (!isObject(saved) || saved.version !== 1 || !isObject(saved.run)) {
    return null
  }

  const { run } = saved
  const isRun = shaped({
    id: isText,
    skill: isRunnable,
    idea: value => value === idea,
    harness: value => HARNESS_IDS.some(one => one === value),
    model: orNull(isText),
    // Not in a file saved before it was kept: the user is asked again.
    isBillingAccepted: value => value === undefined || isFlag(value),
    conversation: orNull(isText),
    state: value => STATES.some(one => one === value),
    startedAt: isDate,
    endedAt: orNull(isDate),
    turns: value => Array.isArray(value) && value.length > 0 && value.every(isTurnOf(idea)),
  })

  return isRun(run) ? ({ ...run, isBillingAccepted: run.isBillingAccepted === true } as SkillRun) : null
}
