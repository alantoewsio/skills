// What a Lookup's reply does to the open Round: it revises questions, adds
// new ones and withdraws others, and the user's answers so far follow. A
// revised question keeps its earlier wordings; a revision never keeps an
// acceptance, since what was accepted has changed, but keeps any text the user
// typed. A withdrawn question leaves the Round, so it is never sent.

import type { LookupReply } from './reply.ts'
import type { Draft, Question, RunTurn, Wording } from './types.ts'

const wordingOf = ({ title, text, recommended, choices }: Question): Wording => ({ ...(title === undefined ? {} : { title }), text, recommended, choices })

// What a revised question keeps of its answer: the words the user gave, if any.
const keptOf = (draft: Draft | null, was: Question): Draft | null =>
  draft === null
    ? null
    : draft.kind === 'accepted'
      ? 'hidden' in draft && draft.hidden.trim() !== ''
        ? { kind: 'text', text: draft.hidden }
        : null
      : draft.kind === 'choice'
        ? { kind: 'text', text: was.choices[draft.choice] ?? '' }
        : draft

// Applies `reply` to the Round `turn` asked. Returns what changed, in words
// for the main conversation, or null when nothing did.
export const revise = (turn: RunTurn, reply: LookupReply): string | null => {
  const round = turn.reply

  if (round === null) {
    return null
  }

  const said: string[] = []

  for (const { replaces, ...asked } of reply.questions) {
    const target = replaces ?? asked.id
    const at = round.questions.findIndex(one => one.id === target)
    const was = round.questions[at]

    if (was !== undefined) {
      // Its id may be new, but not one another question has.
      const id = round.questions.some((one, index) => index !== at && one.id === asked.id) ? was.id : asked.id

      round.questions[at] = { ...asked, id, mark: was.mark === 'new' ? 'new' : 'updated', earlier: [...(was.earlier ?? []), wordingOf(was)] }
      turn.drafts[at] = keptOf(turn.drafts[at] ?? null, was)
      said.push(`revised ${target}${id === target ? '' : ` as ${id}`}: ${JSON.stringify(wordingOf(asked))}`)
    } else if (!round.questions.some(one => one.id === asked.id) && !(turn.withdrawn ?? []).some(one => one.id === asked.id)) {
      round.questions.push({ ...asked, mark: 'new' })
      turn.drafts.push(null)
      said.push(`added ${asked.id}: ${JSON.stringify(wordingOf(asked))}`)
    }
  }

  for (const id of reply.withdrawn) {
    const at = round.questions.findIndex(one => one.id === id)
    const [gone] = at === -1 ? [] : round.questions.splice(at, 1)

    if (gone !== undefined) {
      turn.drafts.splice(at, 1)
      turn.withdrawn = [...(turn.withdrawn ?? []), gone]
      said.push(`withdrew ${id}`)
    }
  }

  const info = reply.info.trim()

  if (info !== '') {
    round.info = [round.info?.trim() ?? '', info].filter(one => one !== '').join('\n\n')
  }

  return said.length === 0 ? null : said.join('\n')
}

// What the main conversation is told about its Lookups with the answers: it
// never saw their branches. The questions are quoted as JSON with every @
// escaped, so no word of them reads as a file to attach.
export const changesOf = (turn: RunTurn | undefined): string | null => {
  const changes = (turn?.lookups ?? []).flatMap(one => (one.changes === undefined ? [] : [one.changes]))

  return changes.length === 0 ? null : `While the user answered, your Lookups changed the Round. They:\n${changes.join('\n').replaceAll('@', '\\u0040')}\n`
}
