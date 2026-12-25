// What the browser may ask of a Skill run, read strictly: each parser takes
// a request body and gives the request, or null when it is not one. Nothing
// in a request reaches the agent unchecked.

import { ANSWER_LENGTH, ATTACHMENT_MOST, attachmentType } from './shared.ts'
import { isProjectLevel, isRunnable, SKILLS } from './skills.ts'
import type { SkillRegistry } from './skills.ts'
import type { Answer, Attachment, Draft, Drafts, RunnableSkill } from './types.ts'

export type StartRequest = {
  skill: RunnableSkill
  // Null for a project-level entry, whose run is about no Idea.
  idea: number | null
  // The user has agreed to a run that is not billed to their subscription.
  isBillingAccepted: boolean
}

// Exactly these fields: a request that carries anything else, such as a
// prompt or a command, is refused rather than partly read. A project-level
// entry is started with no Idea, and every other with one.
export const parseStart = (raw: unknown, skills: SkillRegistry = SKILLS): StartRequest | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { skill, idea, isBillingAccepted = false, ...rest } = raw as Record<string, unknown>

  if (Object.keys(rest).length !== 0 || !isRunnable(skill, skills) || typeof isBillingAccepted !== 'boolean') {
    return null
  }

  if (isProjectLevel(skills[skill])) {
    return idea === undefined ? { skill, idea: null, isBillingAccepted } : null
  }

  return Number.isSafeInteger(idea) && (idea as number) > 0 ? { skill, idea: idea as number, isBillingAccepted } : null
}

// What every request about an open run names: the run, and the Round the
// user saw when they clicked, so a stale click is told apart.
export type RoundRequest = { id: string; round: number }
// A request that starts a turn. `isBillingAccepted` is as in StartRequest,
// and holds for the rest of the run.
type Billed = { isBillingAccepted: boolean }
export type BilledRequest<T = object> = RoundRequest & Billed & T
export type DraftRequest = RoundRequest & { answers: Drafts }
export type AnswerRequest = BilledRequest<{ answers: Answer[] }>
export type AsideRequest = BilledRequest<{ answers: Drafts; text: string; attachments: Attachment[] }>
export type RetryRequest = BilledRequest
// `isVisual`, on Write the spec and Break into tickets: Include architecture
// visuals, as the switch was when the user clicked. Left out, off.
export type StepRequest = BilledRequest<{ isVisual?: boolean }>

// The run and Round a request names, read strictly, and the rest of it;
// null when either is missing or of the wrong kind.
const roundRequestOf = (raw: Record<string, unknown>): { asked: RoundRequest; rest: Record<string, unknown> } | null => {
  const { id, round, ...rest } = raw

  return typeof id === 'string' && Number.isSafeInteger(round) ? { asked: { id, round: round as number }, rest } : null
}

// The user's yes to billing, and the rest of the request; null when the yes
// isn't a yes or a no.
const billedOf = (raw: unknown): { isBillingAccepted: boolean; rest: Record<string, unknown> } | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { isBillingAccepted = false, ...rest } = raw as Record<string, unknown>

  return typeof isBillingAccepted === 'boolean' ? { isBillingAccepted, rest } : null
}

// What the user typed, trimmed; null when it is empty or too long.
const parseText = (raw: unknown): string | null => (typeof raw === 'string' && raw.trim() !== '' && raw.length <= ANSWER_LENGTH ? raw.trim() : null)

// The most files one answer or aside may carry.
const ATTACHMENTS_MOST = 20

// An attachment's id is the name the server stored it under: random, with
// the extension that gave its type, so it never leads out of its folder.
export const ATTACHMENT_ID = /^[0-9a-f]{16}\.[a-z0-9]{1,12}$/

const parseAttachment = (raw: unknown): Attachment | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { id, name, type, size, ...rest } = raw as Record<string, unknown>

  return Object.keys(rest).length === 0 &&
    typeof id === 'string' &&
    ATTACHMENT_ID.test(id) &&
    type === attachmentType(id) &&
    typeof name === 'string' &&
    name !== '' &&
    name.length <= 200 &&
    Number.isSafeInteger(size) &&
    (size as number) >= 0 &&
    (size as number) <= ATTACHMENT_MOST
    ? { id, name, type: type as string, size: size as number }
    : null
}

// The files given with an answer or an aside; none when the field is left out.
const parseAttachments = (raw: unknown): Attachment[] | null => {
  if (raw === undefined) {
    return []
  }

  const all = Array.isArray(raw) && raw.length <= ATTACHMENTS_MOST ? raw.map(parseAttachment) : [null]

  return all.every(one => one !== null) ? all : null
}

// Text and files, without the field for files when there are none.
export const withFiles = <T extends object>(answer: T, attachments: Attachment[]): T & { attachments?: Attachment[] } => (attachments.length === 0 ? answer : { ...answer, attachments })

const parseAnswer = (raw: unknown): Answer | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { kind, ...rest } = raw as Record<string, unknown>
  const fields = Object.keys(rest).join()

  if (kind === 'accepted') {
    return fields === '' ? { kind } : null
  }

  if (kind === 'choice') {
    return fields === 'choice' && Number.isSafeInteger(rest.choice) && (rest.choice as number) >= 0 ? { kind, choice: rest.choice as number } : null
  }

  const { text: typed, attachments: files, ...other } = rest
  const attachments = parseAttachments(files)
  // Files alone are an answer too.
  const text = attachments !== null && attachments.length > 0 && typeof typed === 'string' && typed.trim() === '' ? '' : parseText(typed)

  return kind === 'text' && Object.keys(other).length === 0 && text !== null && attachments !== null ? withFiles({ kind: 'text' as const, text }, attachments) : null
}

// The same, or an acceptance that keeps the text and files given before it, hidden.
const parseDraft = (raw: unknown): Draft | null => {
  if (typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>).kind === 'accepted' && 'hidden' in raw) {
    const { kind, hidden, attachments: files, ...rest } = raw as Record<string, unknown>
    const attachments = parseAttachments(files)

    return Object.keys(rest).length === 0 && typeof hidden === 'string' && hidden.length <= ANSWER_LENGTH && attachments !== null ? withFiles({ kind: 'accepted' as const, hidden }, attachments) : null
  }

  return parseAnswer(raw)
}

// The Round it is about, and what is given for each question so far. What an
// acceptance means is read from the saved question, never from the request.
export const parseDrafts = (raw: unknown): DraftRequest | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const named = roundRequestOf(raw as Record<string, unknown>)
  const { answers, ...rest } = named?.rest ?? {}

  if (named === null || Object.keys(rest).length > 0 || !Array.isArray(answers)) {
    return null
  }

  const drafts = answers.map(parseDraft)

  return drafts.some((draft, index) => draft === null && answers[index] !== null) ? null : { ...named.asked, answers: drafts }
}

const isSendable = (draft: Draft | null): draft is Answer => draft !== null && !('hidden' in draft)

// The same, with no question left out, and no hidden text: what is sent is
// only what the user sees.
export const parseAnswers = (raw: unknown): AnswerRequest | null => {
  const billed = billedOf(raw)
  const given = billed === null ? null : parseDrafts(billed.rest)

  return billed === null || given === null || !given.answers.every(isSendable) ? null : { ...given, answers: given.answers, isBillingAccepted: billed.isBillingAccepted }
}

// The same as drafts, with what the user says instead of finishing.
export const parseAside = (raw: unknown): AsideRequest | null => {
  const billed = billedOf(raw)

  if (billed === null) {
    return null
  }

  const { text: typed, attachments: files, ...rest } = billed.rest
  const attachments = parseAttachments(files)
  const text = attachments !== null && attachments.length > 0 && typeof typed === 'string' && typed.trim() === '' ? '' : parseText(typed)
  const given = parseDrafts(rest)

  return text === null || given === null || attachments === null ? null : { ...given, text, attachments, isBillingAccepted: billed.isBillingAccepted }
}

// The turn to try again. Loosely read, as stop and decline are: it names a
// run and a Round, and nothing in it reaches the agent.
export const parseRetry = (raw: unknown): RetryRequest | null => {
  const billed = billedOf(raw ?? {})

  return billed === null ? null : { id: String(billed.rest.id), round: Number(billed.rest.round), isBillingAccepted: billed.isBillingAccepted }
}

// A stage step of a groom run, such as Break into tickets or Approve: the
// run and the Round it was clicked at, and Include architecture visuals.
export const parseStep = (raw: unknown): StepRequest | null => {
  const billed = billedOf(raw)

  if (billed === null) {
    return null
  }

  const named = roundRequestOf(billed.rest)
  const { isVisual, ...rest } = named?.rest ?? {}

  if (named === null || Object.keys(rest).length !== 0 || (isVisual !== undefined && typeof isVisual !== 'boolean')) {
    return null
  }

  return { ...named.asked, isBillingAccepted: billed.isBillingAccepted, ...(isVisual === undefined ? {} : { isVisual }) }
}


export type PermitRequest = { id: string; prompt: string; isAllowed: boolean }

// Exactly a run, one of its prompts and a yes or a no.
export const parsePermit = (raw: unknown): PermitRequest | null => {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }

  const { id, prompt, allow, ...rest } = raw as Record<string, unknown>

  return Object.keys(rest).length === 0 && typeof id === 'string' && typeof prompt === 'string' && typeof allow === 'boolean' ? { id, prompt, isAllowed: allow } : null
}
