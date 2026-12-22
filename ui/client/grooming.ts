// What the grooming flyout shows, worked out from a groom run's data alone:
// its Rounds, what the user has given each question so far, and the Side
// chat's groups. Nothing here parses the agent's Markdown into questions.
import type { Answer, Draft, Question, RunTurn, SkillRun } from '../server/types.ts'

// What the user has given one question: the accept box, and the text in its
// answer field, which a ticked box hides and keeps.
export type Given = { accepted: boolean; text: string }

export const NOTHING: Given = { accepted: false, text: '' }

export const givenOf = (draft: Draft | null, question: Question): Given =>
  draft === null
    ? NOTHING
    : draft.kind === 'accepted'
      ? { accepted: true, text: 'hidden' in draft ? draft.hidden : '' }
      : draft.kind === 'text'
        ? { accepted: false, text: draft.text }
        : { accepted: false, text: question.choices[draft.choice] ?? '' }

export const isAnswered = ({ accepted, text }: Given): boolean => accepted || text.trim() !== ''

// What is saved as the user goes: the hidden text too, so unticking brings it back.
export const draftOf = ({ accepted, text }: Given): Draft | null =>
  accepted ? (text === '' ? { kind: 'accepted' } : { kind: 'accepted', hidden: text }) : text.trim() === '' ? null : { kind: 'text', text }

// What is sent: only what the user sees. A ticked box sends no text.
export const answerOf = ({ accepted, text }: Given): Answer | null => (accepted ? { kind: 'accepted' } : text.trim() === '' ? null : { kind: 'text', text: text.trim() })

// One Round: the turn that asked it, its number from 1, and the answers it
// was sent with, or null while it is open.
export type Round = { n: number; turn: RunTurn; questions: Question[]; sent: Answer[] | null }

// A turn's Round number: a turn started from answers starts the next one.
const roundAt = (run: SkillRun, at: number): number => 1 + run.turns.slice(1, at + 1).filter(turn => turn.answers !== null).length

// Every Round of the run, oldest first. A Round that a later reply, without
// answers, asked again in full is shown once, as that later one.
export const roundsOf = (run: SkillRun): Round[] =>
  run.turns.flatMap((turn, at) => {
    const next = run.turns[at + 1]
    const questions = turn.reply?.questions ?? []

    return questions.length === 0 || (next !== undefined && next.answers === null) ? [] : [{ n: roundAt(run, at), turn, questions, sent: next?.answers ?? null }]
  })

export const openRound = (run: SkillRun): Round | undefined => (run.state === 'waiting' ? roundsOf(run).find(round => round.sent === null) : undefined)

const some = (count: number, what: string): string => `${count} ${what}${count === 1 ? '' : 's'}`

// A submitted Round in one line: "Round 2: 7 questions, 5 accepted, 2 answered".
export const roundLine = ({ n, questions, sent }: Round): string => {
  const accepted = (sent ?? []).filter(answer => answer.kind === 'accepted').length

  return `Round ${n}: ${some(questions.length, 'question')}, ${accepted} accepted, ${(sent ?? []).length - accepted} answered`
}

// The words of an answer that was sent.
export const answerText = (answer: Answer | undefined, question: Question): string =>
  answer === undefined ? '' : answer.kind === 'accepted' ? question.recommended : answer.kind === 'text' ? answer.text : (question.choices[answer.choice] ?? '')

// Markdown flattened to plain text for a compact row, tables left out.
export const plain = (markdown: string): string =>
  markdown
    .replace(/^\s*\|.*\|\s*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#+|>)\s*/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/^\s*([-+]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()

// The Side chat: what each reply said that is no question, grouped by the
// Round it belongs to. A reply that asks no Round, such as the last, gets a
// group of its own after the Round before it.
export type ChatGroup = { key: string; label: string; entries: { key: string; markdown: string }[] }

export const chatGroups = (run: SkillRun): ChatGroup[] => {
  const groups: ChatGroup[] = []

  run.turns.forEach((turn, at) => {
    const info = turn.reply?.info?.trim() ?? ''

    if (info === '') {
      return
    }

    const n = roundAt(run, at)
    const isRound = (turn.reply?.questions.length ?? 0) > 0
    const key = isRound ? `round-${n}` : `after-${n - 1}`
    const label = isRound ? `Round ${n}` : n === 1 ? 'Before Round 1' : `After Round ${n - 1}`
    const group = groups.find(one => one.key === key) ?? groups[groups.push({ key, label, entries: [] }) - 1]

    group?.entries.push({ key: `${at}`, markdown: info })
  })

  return groups
}

// The shared understanding grilling ended with, as last revised: the newest
// reply's summary. A later reply without one keeps it. Null before grilling ends.
export const summaryOf = (run: SkillRun): string | null =>
  run.turns.findLast(turn => (turn.reply?.summary ?? '').trim() !== '')?.reply?.summary ?? null
