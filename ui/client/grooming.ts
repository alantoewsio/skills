// What the grooming flyout shows, worked out from a groom run's data alone:
// its Rounds, what the user has given each question so far, and the Side
// chat's groups. Nothing here parses the agent's Markdown into questions.
import type { FileDiff } from './components.tsx'
import type { Answer, Attachment, DocEdit, Draft, Lookup, Question, RunTurn, SkillRun } from '../server/types.ts'

// What the user has given one question: the accept box, and the text and
// files in its answer field, which a ticked box hides and keeps.
export type Given = { accepted: boolean; text: string; attachments?: Attachment[] }

export const NOTHING: Given = { accepted: false, text: '' }

const filesOf = (answer: Draft): Pick<Given, 'attachments'> => ('attachments' in answer && answer.attachments !== undefined ? { attachments: answer.attachments } : {})

export const givenOf = (draft: Draft | null, question: Question): Given =>
  draft === null
    ? NOTHING
    : draft.kind === 'accepted'
      ? { accepted: true, text: 'hidden' in draft ? draft.hidden : '', ...filesOf(draft) }
      : draft.kind === 'text'
        ? { accepted: false, text: draft.text, ...filesOf(draft) }
        : { accepted: false, text: question.choices[draft.choice] ?? '' }

const hasFiles = ({ attachments }: Given): boolean => (attachments?.length ?? 0) > 0

export const isAnswered = (given: Given): boolean => given.accepted || given.text.trim() !== '' || hasFiles(given)

// What is saved as the user goes: the hidden text and files too, so unticking brings them back.
export const draftOf = (given: Given): Draft | null => {
  const { accepted, text } = given
  const files = hasFiles(given) ? { attachments: given.attachments } : {}

  return accepted
    ? text === '' && !hasFiles(given)
      ? { kind: 'accepted' }
      : { kind: 'accepted', hidden: text, ...files }
    : text.trim() === '' && !hasFiles(given)
      ? null
      : { kind: 'text', text, ...files }
}

// What is sent: only what the user sees. A ticked box sends no text, and no files.
export const answerOf = (given: Given): Answer | null =>
  given.accepted ? { kind: 'accepted' } : given.text.trim() === '' && !hasFiles(given) ? null : { kind: 'text', text: given.text.trim(), ...(hasFiles(given) ? { attachments: given.attachments } : {}) }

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

// The Lookups of a turn's Round still running, which may yet change it.
export const runningLookups = (turn: RunTurn | undefined): Lookup[] => (turn?.lookups ?? []).filter(one => one.endedAt === null)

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

// The Side chat: what each reply said that is no question, and what the
// user said, grouped by the Round it belongs to. A reply that asks no Round,
// such as the last, gets a group of its own after the Round before it. What
// the user said goes with the Round open when they said it, or, said while a
// turn worked, with the Round that turn asks; `isQueued` until it is sent.
// A prototype entry names the page a turn wrote, `version` being that turn,
// and whether a later turn wrote it again; or the page it rejected.
export type ChatEntry = {
  key: string
  markdown: string
  who: 'agent' | 'you'
  isQueued: boolean
  prototype?: { name: string; title: string; version: number; isLatest: boolean; isRejected: boolean }
}

export type ChatGroup = { key: string; label: string; entries: ChatEntry[] }

export const chatGroups = (run: SkillRun): ChatGroup[] => {
  const groups: ChatGroup[] = []

  const add = (key: string, label: string, entry: ChatEntry) => {
    const group = groups.find(one => one.key === key) ?? groups[groups.push({ key, label, entries: [] }) - 1]

    group?.entries.push(entry)
  }

  const yours = (n: number, key: string, text: string, isQueued: boolean) => add(`round-${n}`, `Round ${n}`, { key, markdown: text, who: 'you', isQueued })

  run.turns.forEach((turn, at) => {
    const n = roundAt(run, at)

    if (turn.aside !== null) {
      yours(n, `you-${at}`, turn.aside.text, false)
    }

    const info = turn.reply?.info?.trim() ?? ''
    const isRound = (turn.reply?.questions.length ?? 0) > 0
    const [key, label] = isRound ? [`round-${n}`, `Round ${n}`] : [`after-${n - 1}`, n === 1 ? 'Before Round 1' : `After Round ${n - 1}`]

    if (info !== '') {
      add(key, label, { key: `${at}`, markdown: info, who: 'agent', isQueued: false })
    }

    // Each page the turn wrote, or rejected. A page that failed to be written shows nothing new.
    for (const page of turn.pages ?? []) {
      if (page.isWritten || page.isRejected) {
        const isLatest = !run.turns.slice(at + 1).some(later => (later.pages ?? []).some(one => one.name === page.name && one.isWritten))

        add(key, label, {
          key: `page-${at}-${page.name}`,
          markdown: page.isWritten ? page.title : `Rejected: ${page.title}`,
          who: 'agent',
          isQueued: false,
          prototype: { name: page.name, title: page.title, version: at, isLatest, isRejected: !page.isWritten },
        })
      }
    }
  })

  for (const [at, { text, round }] of (run.queued ?? []).entries()) {
    yours(roundAt(run, round - 1), `queued-${at}`, text, true)
  }

  return groups
}

// The shared understanding grilling ended with, as last revised: the newest
// reply's summary. A later reply without one keeps it. Null before grilling ends.
export const summaryOf = (run: SkillRun): string | null =>
  run.turns.findLast(turn => (turn.reply?.summary ?? '').trim() !== '')?.reply?.summary ?? null

// Whether the server judged the change a Cross-layer change, from the
// layers named with the latest summary. False before grilling ends.
export const isCrossLayerOf = (run: SkillRun): boolean => run.turns.findLast(turn => (turn.reply?.summary ?? '').trim() !== '')?.reply?.isCrossLayer === true

// A proposed edit as a diff: the lines it removes and the lines it adds, with
// the lines both share around them. Numbered from the start of the text it
// replaces, which is all the page has of the file.
export const editDiff = ({ path, before, after }: DocEdit): FileDiff => {
  const linesOf = (text: string) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'))
  const old = linesOf(before)
  const next = linesOf(after)
  let head = 0

  while (head < old.length && head < next.length && old[head] === next[head]) {
    head += 1
  }

  let tail = 0

  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) {
    tail += 1
  }

  const removed = old.slice(head, old.length - tail)
  const added = next.slice(head, next.length - tail)
  const shared = (texts: string[], oldFrom: number, newFrom: number) => texts.map((text, index) => ({ kind: 'ctx' as const, text, oldNo: oldFrom + index, newNo: newFrom + index }))

  return {
    path,
    lines: [
      ...shared(old.slice(0, head), 1, 1),
      ...removed.map((text, index) => ({ kind: 'del' as const, text, oldNo: head + 1 + index })),
      ...added.map((text, index) => ({ kind: 'add' as const, text, newNo: head + 1 + index })),
      ...shared(old.slice(old.length - tail), old.length - tail + 1, next.length - tail + 1),
    ],
    additions: added.length,
    deletions: removed.length,
  }
}
