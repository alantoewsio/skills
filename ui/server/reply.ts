// The reply formats: what a reply of an agent holds. Each runnable skill
// names its own in skills.ts; this file holds Check's. The server adds the
// format when it starts a turn; no skill knows about it.

import type { Change, Question, RunReply } from './types.ts'

// What a skill's proposals look like as data, and how to check one.
export type ChangeFormat = {
  // In words, for the agent.
  about: string
  schema: Record<string, unknown>
  parse: (raw: Record<string, unknown>) => Change | null
}

// What a skill's agent is told to reply with, and how a reply is checked.
// `parse` takes what the harness handed back and the skill's change format;
// with `isRoundOpen`, asking nothing may leave the open Round as it is.
export type ReplyFormat = {
  instructions: string
  schema: (change: ChangeFormat) => Record<string, unknown>
  parse: (raw: unknown, change: ChangeFormat, isRoundOpen: boolean) => RunReply | string
}

const text = { type: 'string' } as const

export const replySchema = (change: ChangeFormat): Record<string, unknown> => ({
  type: 'object',
  properties: {
    message: { ...text, description: 'What you found or did, in a few plain sentences.' },
    evidence: {
      type: 'array',
      description: 'The facts the message rests on, one per item.',
      items: {
        type: 'object',
        properties: { text, url: { type: ['string', 'null'], description: 'Where it can be seen, or null.' } },
        required: ['text', 'url'],
        additionalProperties: false,
      },
    },
    isFinished: { type: 'boolean', description: 'True when the skill has nothing more to do or ask.' },
    questions: {
      type: 'array',
      description: 'What the user must answer before the skill can go on. Empty when it is finished.',
      items: {
        type: 'object',
        properties: {
          text,
          recommended: { ...text, description: 'The answer you recommend, as the user would give it.' },
          choices: { type: 'array', items: text, description: 'Other answers to offer, without the recommended one.' },
          change: {
            anyOf: [{ type: 'null' }, change.schema],
            description: `${change.about} Null when accepting the recommended answer writes nothing.`,
          },
        },
        required: ['text', 'recommended', 'choices', 'change'],
        additionalProperties: false,
      },
    },
  },
  required: ['message', 'evidence', 'isFinished', 'questions'],
  additionalProperties: false,
})

export const INSTRUCTIONS = [
  'You are running a skill for a page that shows the user your structured reply. They see nothing else you write, so put everything they need in it, and end every turn with it.',
  '- When the skill is finished, set isFinished to true and ask no questions. When it needs an answer, set isFinished to false and put each question in questions. The user answers in a later message. Never do both, or neither.',
  '- Put each fact the skill gives as evidence in evidence, not in message. message may use Markdown; everything else is plain text, without backticks.',
  '- When a question proposes a change, describe that exact change in its change field as well, and propose no more than one change per turn. Accepting is a yes to the recommended answer.',
  "- Commands run only through the run tool, and only the ones it lists. When one is refused, don't look for another way: go on without it, or say what is missing.",
  "- The project's issue tracker doc is docs/agents/issue-tracker.md.",
].join('\n')

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'

const parseQuestion = (raw: unknown, format: ChangeFormat): Question | string => {
  if (!isObject(raw) || !isText(raw.text) || raw.text.trim() === '' || !isText(raw.recommended) || !Array.isArray(raw.choices) || !raw.choices.every(isText)) {
    return 'one of its questions is incomplete'
  }

  const { text: asked, recommended, choices } = raw
  const change = isObject(raw.change) ? format.parse(raw.change) : null

  return change === null && raw.change !== null ? 'it proposes a change that this skill may not make' : { text: asked, recommended, choices, change }
}

// The reply, checked; or what is wrong with it. The harness was given the
// schema, but what it hands back is still only what an agent wrote. With
// `isRoundOpen`, asking nothing leaves the Round that is open as it is.
export const parseReply = (raw: unknown, format: ChangeFormat, isRoundOpen = false): RunReply | string => {
  if (!isObject(raw) || !isText(raw.message) || typeof raw.isFinished !== 'boolean' || !Array.isArray(raw.evidence) || !Array.isArray(raw.questions)) {
    return 'it is not in the format the page can show'
  }

  const evidence = raw.evidence.map(one =>
    isObject(one) && isText(one.text)
      ? // Only a web address becomes a link.
        { text: one.text, url: isText(one.url) && /^https?:\/\//i.test(one.url) ? one.url : null }
      : null,
  )

  if (evidence.some(one => one === null)) {
    return 'its evidence is incomplete'
  }

  const questions = raw.questions.map(one => parseQuestion(one, format))
  const problem = questions.find(isText)

  if (problem !== undefined) {
    return problem
  }

  // One acceptance allows one change, so a Round has room for one.
  if ((questions as Question[]).filter(question => question.change !== null).length > 1) {
    return 'it proposes more than one change at once'
  }

  if (raw.isFinished === questions.length > 0 && !(isRoundOpen && !raw.isFinished)) {
    return raw.isFinished ? 'it says it is finished and still asks something' : 'it is neither finished nor asking anything'
  }

  return {
    message: raw.message,
    evidence: evidence as RunReply['evidence'],
    isFinished: raw.isFinished,
    questions: questions as Question[],
  }
}

// Check's reply format.
export const CHECK_REPLY: ReplyFormat = { instructions: INSTRUCTIONS, schema: replySchema, parse: parseReply }
