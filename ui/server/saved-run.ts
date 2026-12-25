// Reading an Idea's saved chain of Skill runs back. The file may be cut
// short, edited, or from another version, so everything the server and the
// page rely on is checked.

import { IDEA_STATUSES } from './derive.ts'
import { isHarness } from './harness-list.ts'
import { PAGE_NAME, TRACKERS } from './reply.ts'
import { SETUP_WRITES } from './shared.ts'
import { setupDraftProblem } from './setup-draft.ts'
import { ideaOf, projectOf } from './run-files.ts'
import type { RunAbout } from './run-files.ts'
import { isProjectLevel, isRunnable } from './skills.ts'
import type { SkillRegistry } from './skills.ts'
import { isTokens, STAGES } from './tokens.ts'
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
// Kept only by some runs, such as a Build's.
const optional =
  (check: Check): Check =>
  value =>
    value === undefined || check(value)
const listOf =
  (check: Check): Check =>
  value =>
    Array.isArray(value) && value.every(check)
const shaped =
  (checks: Record<string, Check>): Check =>
  value =>
    isObject(value) && Object.entries(checks).every(([name, check]) => check(value[name]))

const isAttachment = shaped({ id: isText, name: isText, type: isText, size: Number.isSafeInteger })
// Files given with text; a file saved before they were kept has none.
const hasFiles: Check = value => isObject(value) && (value.attachments === undefined || listOf(isAttachment)(value.attachments))

const isAnswer: Check = value =>
  isObject(value) && (value.kind === 'accepted' || (value.kind === 'text' && isText(value.text) && hasFiles(value)) || (value.kind === 'choice' && Number.isSafeInteger(value.choice)))

// A draft may be an acceptance that keeps the text and files given before it.
const isDraft: Check = value => isAnswer(value) && (!isObject(value) || !('hidden' in value) || (value.kind === 'accepted' && isText(value.hidden) && hasFiles(value)))

const isIdeaState = shaped({ statuses: listOf(isStatus), isOpen: isFlag, linked: listOf(Number.isSafeInteger) })

const isAbsentOr =
  (check: Check): Check =>
  value =>
    value === undefined || check(value)

const isWording = shaped({ title: isAbsentOr(isText), text: isText, recommended: isText, choices: listOf(isText) })
// A setup draft holds only what one may (setup-draft.ts), and each write of an approved one is told.
const isSetupDraft: Check = value =>
  shaped({ files: listOf(shaped({ path: isText, contents: isText, before: orNull(isText) })), commands: listOf(value => Array.isArray(value) && value.length > 0 && value.every(isText)) })(value) &&
  setupDraftProblem(value as Parameters<typeof setupDraftProblem>[0]) === null
const isSetupWrite: Check = value =>
  shaped({ kind: one => one === 'file', path: isText, error: orNull(isText) })(value) ||
  shaped({ kind: one => one === 'command', argv: listOf(isText), isRun: isFlag, output: orNull(isText), error: orNull(isText) })(value) ||
  shaped({ kind: one => one === 'refused', text: isText })(value)
const isLookup = shaped({ id: isText, label: isText, task: isAbsentOr(isText), startedAt: isDate, endedAt: orNull(isDate), error: orNull(isText), changes: isAbsentOr(isText) })

// `idea` is null for a project-level run: no status change is about it.
const isTurnOf = (idea: number | null): Check => {
  const isStatusChange = shaped({ kind: value => value === 'idea-status', idea: value => value === idea, from: orNull(isStatus), to: isStatus })
  const isDocEdit = shaped({ kind: value => value === 'doc-edit', path: isText, before: isText, after: isText })
  const isQuestion = shaped({
    id: isAbsentOr(isText),
    title: isAbsentOr(isText),
    text: isText,
    recommended: isText,
    choices: listOf(isText),
    change: orNull(value => isStatusChange(value) || isDocEdit(value)),
    mark: isAbsentOr(value => value === 'new' || value === 'updated'),
    earlier: isAbsentOr(listOf(isWording)),
  })

  return shaped({
    lookups: isAbsentOr(listOf(isLookup)),
    agents: isAbsentOr(listOf(shaped({ id: isText, label: isText, startedAt: isDate, endedAt: orNull(isDate) }))),
    withdrawn: isAbsentOr(listOf(isQuestion)),
    startedAt: isDate,
    endedAt: orNull(isDate),
    answers: orNull(listOf(isAnswer)),
    aside: orNull(value => shaped({ text: isText, round: one => Number.isSafeInteger(one) && (one as number) > 0 })(value) && hasFiles(value)),
    drafts: listOf(orNull(isDraft)),
    before: isIdeaState,
    isOutdated: isFlag,
    change: orNull(isStatusChange),
    // Not in a file saved before edits were kept.
    edits: value => value === undefined || listOf(shaped({ at: Number.isSafeInteger, path: isText, error: orNull(isText) }))(value),
    written: orNull(value => isObject(value) && isFlag(value.isAsAccepted) && (value.idea === null ? isText(value.error) : isIdeaState(value.idea) && value.error === null)),
    steps: listOf(shaped({ id: isText, kind: isText, text: isText, isRefused: isFlag, output: optional(shaped({ text: isText, isError: isFlag })) })),
    reply: orNull(
      shaped({
        message: isText,
        evidence: listOf(shaped({ text: isText, url: orNull(isText) })),
        isFinished: isFlag,
        info: value => value === undefined || isText(value),
        summary: value => value === undefined || value === null || isText(value),
        layers: optional(listOf(isText)),
        isCrossLayer: optional(isFlag),
        tickets: value =>
          value === undefined ||
          value === null ||
          listOf(shaped({ key: isText, title: isText, body: isText, blockedBy: listOf(isText), wave: value => Number.isSafeInteger(value) && (value as number) > 0 }))(value),
        spec: value => value === undefined || value === null || shaped({ title: isText, body: isText })(value),
        setupDraft: value => value === undefined || value === null || isSetupDraft(value),
        questions: listOf(isQuestion),
        tracker: value => value === undefined || value === null || TRACKERS.some(one => one === value),
      }),
    ),
    error: orNull(shaped({ source: isText, message: isText })),
    prompts: optional(listOf(shaped({ id: isText, tool: isText, text: isText, said: optional(isText), edits: optional(listOf(shaped({ path: isText, before: isText, after: isText }))), askedAt: isDate, answer: value => value === null || value === 'allowed' || value === 'denied', answeredAt: orNull(isDate) }))),
    step: value => value === undefined || value === 'tickets' || value === 'create-tickets' || value === 'spec' || value === 'create-spec' || value === 'uat-plan' || value === 'uat-failures' || value === 'fix-checks' || value === 'prototype' || value === SETUP_WRITES || value === 'map-architecture' || value === 'fix-diagram',
    revise: optional(isText),
    isVisual: optional(isFlag),
    mapsFor: value => value === undefined || value === 'spec' || value === 'tickets',
    mapped: optional(shaped({ path: isText, problems: listOf(isText) })),
    diagram: optional(shaped({ view: value => value === 'overlay' || value === 'board', problems: listOf(isText), error: orNull(isText) })),
    fixes: value => value === undefined || value === 'spec' || value === 'tickets',
    // A page's path is read from the worktree, so it is never anything but a page there.
    pages: optional(
      listOf(
        shaped({
          name: value => typeof value === 'string' && PAGE_NAME.test(value),
          title: isText,
          path: value => typeof value === 'string' && /^\.scratch\/prototypes\/idea-\d+\/[a-z0-9]+(?:-[a-z0-9]+)*\.html$/.test(value),
          isRejected: isFlag,
          isWritten: isFlag,
          error: orNull(isText),
        }),
      ),
    ),
    kept: value =>
      value === undefined ||
      value === null ||
      shaped({ branch: isText, pages: listOf(shaped({ name: isText, title: isText, url: isText })), commit: orNull(isText), error: orNull(isText) })(value),
    docs: value =>
      value === undefined ||
      value === null ||
      shaped({ files: listOf(isText), pr: orNull(shaped({ number: Number.isSafeInteger, url: isText })), isMerged: isFlag, error: orNull(isText) })(value),
    // Neither is in a file saved before they were kept.
    tokens: value => value === undefined || isTokens(value),
    stage: value => value === undefined || STAGES.some(one => one === value),
    setupWrites: optional(listOf(isSetupWrite)),
  })
}

const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0

const parseRun = (run: unknown, about: RunAbout, skills: SkillRegistry): SkillRun | null => {
  const idea = ideaOf(about)
  const project = projectOf(about)
  // An Idea's file holds runs of Idea entries; a project-level one's, runs of that entry alone.
  const isSkill: Check = name => isRunnable(name, skills) && (project === null ? !isProjectLevel(skills[name]) : name === project && isProjectLevel(skills[name]))
  const isRun = shaped({
    id: isText,
    skill: isSkill,
    idea: value => value === idea,
    harness: isHarness,
    model: orNull(isText),
    // Not in a file saved before it was kept: the user is asked again.
    isBillingAccepted: value => value === undefined || isFlag(value),
    conversation: orNull(isText),
    state: value => STATES.some(one => one === value),
    startedAt: isDate,
    endedAt: orNull(isDate),
    turns: value => Array.isArray(value) && value.length > 0 && value.every(isTurnOf(idea)),
    worktree: optional(shaped({ path: isText, branch: isText, base: isText })),
    pr: optional(orNull(shaped({ number: Number.isSafeInteger, url: isText, mergedAt: optional(isDate) }))),
    lines: optional(shaped({ added: isCount, removed: isCount, changed: isCount, files: isCount, at: isDate })),
    queued: value => value === undefined || listOf(one => shaped({ text: isText, round: round => Number.isSafeInteger(round) && (round as number) > 0 })(one) && hasFiles(one))(value),
  })

  return isRun(run) && isObject(run) ? ({ ...run, isBillingAccepted: run.isBillingAccepted === true } as SkillRun) : null
}

const FINAL: readonly RunState[] = ['finished', 'declined', 'stopped']

// An Idea's chain in a saved file's content: its latest run, and the ended
// runs before it, oldest first. Null when it isn't a chain of what `about`
// names with at most one unfinished run, its latest. A file saved before
// chains were kept holds the latest run alone, and so does a project-level
// run's, which has no chain.
export const parseChain = (saved: unknown, about: RunAbout, skills: SkillRegistry): { run: SkillRun; earlier: SkillRun[] } | null => {
  if (!isObject(saved) || saved.version !== 1 || !isObject(saved.run)) {
    return null
  }

  const given = saved.earlier ?? []
  const run = parseRun(saved.run, about, skills)
  const earlier = Array.isArray(given) && (ideaOf(about) !== null || given.length === 0) ? given.map(one => parseRun(one, about, skills)) : [null]
  const isEarlierEnded = earlier.every(one => one !== null && FINAL.includes(one.state))

  return run === null || !isEarlierEnded ? null : { run, earlier: earlier as SkillRun[] }
}
