// The reply formats: what a reply of an agent holds. Each runnable skill
// names its own in skills.ts; this file holds Check's and grooming's. The server adds the
// format when it starts a turn; no skill knows about it.

import { SETUP_DRAFT_RULE, setupDraftProblem } from './setup-draft.ts'
import type { Change, PrototypePage, ProposedTicket, Question, RunReply, SetupDraft, SpecDraft, Tracker } from './types.ts'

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
  // A format whose Rounds Lookups may revise.
  lookups?: LookupFormat
}

// What a Lookup is asked to look into, as the Round's reply names it.
export type LookupRequest = { label: string; task: string }

// A Lookup's reply: only the questions it adds or revises (`replaces` names
// the id a revision replaces), and the ids it withdraws.
export type LookupReply = { info: string; questions: (Question & { replaces: string | null })[]; withdrawn: string[] }

// How a format's Rounds get their Lookups. Where the harness can branch a
// conversation, the Round's reply names them and each runs as a turn of its
// own; where it can't, the agent does its fact-finding before it replies.
export type LookupFormat = {
  // Added to the turn's instructions, and the schema with `lookups` in it,
  // where the harness branches.
  branched: string
  withLookups: (schema: Record<string, unknown>) => Record<string, unknown>
  requested: (raw: unknown) => LookupRequest[]
  // Added to the turn's instructions where it can't.
  foreground: string
  // A Lookup's own turn.
  instructions: string
  schema: Record<string, unknown>
  input: (task: string) => string
  parse: (raw: unknown) => LookupReply | string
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

// ---------------------------------------------------------------- grooming

// Grooming's questions carry an id that stays theirs across Rounds, so the
// page never parses the agent's Markdown into questions.
const QUESTION_ID = /^Q[1-9]\d*$/
const TICKET_KEY = /^T[1-9]\d*$/
// A prototype page's file name, without `.html`: never a path.
export const PAGE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PAGE_NAME_MOST = 60

const groomSchema = (change: ChangeFormat): Record<string, unknown> => ({
  type: 'object',
  properties: {
    info: { ...text, description: 'Markdown: everything you say that is not a question, such as framing, findings and recaps. Empty when there is nothing.' },
    isFinished: { type: 'boolean', description: 'True when the grooming has nothing more to ask.' },
    summary: {
      type: ['string', 'null'],
      description: 'Markdown: when grilling is done, the shared understanding in full, in place of a Round. Null in every other reply, and in a Side chat reply that revises nothing.',
    },
    layers: {
      type: ['array', 'null'],
      items: text,
      description: 'With a summary: the layers of the Layer Stack the change touches, by name, each once. Null in every reply without a summary.',
    },
    questions: {
      type: 'array',
      description: 'This Round: the questions the user must answer before you go on. Empty when it is finished.',
      items: {
        type: 'object',
        properties: {
          id: { ...text, pattern: QUESTION_ID.source, description: 'Q1, Q2 and so on, numbered on across Rounds: never reuse an earlier id for a new question.' },
          title: { ...text, description: 'A few plain words naming the question.' },
          text: { ...text, description: 'The question in full, in Markdown.' },
          recommended: { ...text, description: 'The answer you recommend, as the user would give it.' },
          choices: { type: 'array', items: text, description: 'Other answers to offer, without the recommended one.' },
          change: {
            anyOf: [{ type: 'null' }, change.schema],
            description: `${change.about} Null when accepting the recommended answer writes nothing.`,
          },
        },
        required: ['id', 'title', 'text', 'recommended', 'choices', 'change'],
        additionalProperties: false,
      },
    },
    tickets: {
      type: ['array', 'null'],
      description: 'When you break the work into tickets: the proposed tickets, blockers first, in place of a Round. Null in every other reply, and in a Side chat reply that revises nothing.',
      items: {
        type: 'object',
        properties: {
          key: { ...text, pattern: TICKET_KEY.source, description: 'T1, T2 and so on: the ticket on the board, until it is published.' },
          title: { ...text, description: 'The ticket\'s title, in plain words.' },
          body: { ...text, description: 'The ticket\'s body in full, in Markdown, as it will be published, without its blocking edges.' },
          blockedBy: { type: 'array', items: text, description: 'The keys of the tickets that block it.' },
        },
        required: ['key', 'title', 'body', 'blockedBy'],
        additionalProperties: false,
      },
    },
    spec: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            title: { ...text, description: "The spec Issue's title, in plain words, on one line." },
            body: { ...text, description: "The spec's body in full, in Markdown, as it will be published." },
          },
          required: ['title', 'body'],
          additionalProperties: false,
        },
      ],
      description: 'When you write the spec (to-spec): the draft, in place of a Round. Null in every other reply, and in a Side chat reply that revises nothing.',
    },
    prototypes: {
      type: ['array', 'null'],
      description: 'When you build prototypes, or the user asks in the Side chat for a change to one or rejects one: each page written, revised or rejected in this reply, in place of a Round. Null in every other reply.',
      items: {
        type: 'object',
        properties: {
          name: { ...text, pattern: PAGE_NAME.source, description: 'The page\'s file name without .html: lowercase words joined by hyphens, at most 60 characters. The same name revises that page.' },
          title: { ...text, description: 'A few plain words naming the page, on one line.' },
          html: { ...text, description: 'The whole page: one self-contained HTML document, its CSS and JavaScript inline. Empty to leave a page already written as it is, as when it is only rejected.' },
          isRejected: { type: 'boolean', description: 'True when the user rejected the page in the Side chat. A rejected page is not kept when the spec starts.' },
        },
        required: ['name', 'title', 'html', 'isRejected'],
        additionalProperties: false,
      },
    },
    // JSON text, not an object: the model's shape has optional parts a
    // strict schema can't leave out, and the server checks it itself.
    model: {
      type: ['string', 'null'],
      description: "When you map the architecture (map-architecture): the whole Architecture Model as one JSON document, in the shape of the architecture-visuals skill's MODEL.md. Null in every other reply.",
    },
    // JSON text too, for the same reason.
    diagram: {
      type: ['string', 'null'],
      description: "When you write a visual spec or tickets (to-spec-idea-visual, to-tickets-idea-visual), or revise one, or are asked to fix its diagram: the view's whole JSON as one JSON document (view overlay with the spec, board with the tickets), in the shape of the architecture-visuals skill's MODEL.md. Null in every other reply.",
    },
  },
  required: ['info', 'isFinished', 'summary', 'layers', 'questions', 'tickets', 'spec', 'prototypes', 'model', 'diagram'],
  additionalProperties: false,
})

export const GROOM_INSTRUCTIONS = [
  'You are running a skill for a page that shows the user your structured reply. They see nothing else you write, so put everything they need in it, and end every turn with it.',
  '- Each Round of questions goes in questions, one item per question, never in info. Give each an id (Q1, Q2 and so on, numbered on across Rounds), a short title, its full text in Markdown, the answer you recommend and the other choices. The user answers each one in a later message, by its id.',
  '- Put everything else you would say to the user in info, as Markdown: framing, what you found in the code or the tracker, recaps of what is settled, glossary and ADR notes, and your answer to what they say in the Side chat. Leave info empty when there is nothing to say.',
  '- Never write, in info or anywhere else: tool narration (what you are about to read, run or check), sub-agent hand-backs and their ids, harness notices and system reminders, permission retries or refused commands, and filler such as greetings, thanks or offers to help. Say what you found, not how you found it.',
  '- When grilling is done, put the shared understanding in summary, in place of a Round: the whole picture, settled point by point, in Markdown, with no questions and isFinished false. The user revises it through the Side chat; when they do, reply with the whole revised summary. In every other reply, summary is null.',
  "- With every summary, put in layers the layers of the Layer Stack the change touches, each named once: from the Architecture Model when the repo has one, or else from the code. In every other reply, layers is null.",
  '- When you break the work into tickets (to-tickets), put the proposed tickets in tickets, in place of quizzing the user in a Round: each with a key (T1, T2 and so on), its title, its whole body as it will be published, and the keys of the tickets that block it. Ask no questions with it, and set isFinished false. The page shows them as a board; the user revises it through the Side chat, and then you reply with the whole revised list. Publish nothing until a message says the user approved them. In every other reply, tickets is null.',
  '- When you write the spec (to-spec), put the draft in spec, in place of quizzing the user in a Round: the title of its Issue and its whole body as it will be published. Ask no questions with it, and set isFinished false. The page shows it rendered; the user revises it through the Side chat, and then you reply with the whole revised draft. Publish nothing until a message says the user approved it. In every other reply, spec is null.',
  '- When you build prototypes (prototype), put the pages in prototypes, in place of quizzing the user in a Round: each one self-contained HTML document, its CSS and JavaScript inline, that loads nothing from anywhere else and needs no server, no build and no shell. Each has a name (lowercase words joined by hyphens, which names its file) and a title. Ask no questions with them, and set isFinished false. The page shows each one as a live thumbnail and a link; the server writes the files, so write none yourself. The user asks for changes in the Side chat: reply with the whole revised page under the same name. When they reject one, give it again with isRejected true and empty html. Starting the spec keeps every page not rejected. In every other reply, prototypes is null.',
  "- When you map the architecture (map-architecture), the page has no one to confirm the layers with: settle them yourself, from the glossary, the ADRs and the code. Put the whole Architecture Model in model, as JSON text, with mappedAt the current commit, in place of a Round: ask no questions, and set isFinished false. Render no page and write no file: the server checks the model, writes it and commits it with the grooming. In every other reply, model is null.",
  "- When you write a visual spec or tickets (to-spec-idea-visual, to-tickets-idea-visual), where architecture-visuals says to render a page, put the view's JSON in diagram instead, as JSON text: the overlay with the spec, the board with the tickets. Render no page and write no file: the server puts it in the template, writes the page and shows it beside the draft. When you revise the spec or the tickets, give the revised diagram with them. When a message says the diagram has problems, fix the JSON and give the whole diagram again, with spec and tickets null and no questions. In every other reply, diagram is null.",
  '- When the grooming is finished, set isFinished to true and ask no questions. Otherwise set isFinished to false and ask at least one, or give a summary.',
  "- Write only what a message or the run tool's commands allow in that turn. When the run's first turn lists commands that change the Idea's status, the user's click on Groom allowed that one move: make it with set-idea-status, as the skill says.",
  '- To change a glossary (GLOSSARY.md) or an ADR, propose the edit as the change of a question: the path of the file from the project root, the exact text it replaces, which must be in the file once (empty for a new file), and the text that replaces it. The user sees it as a diff; accepting it writes it, and the next message says so. Read the file again before proposing another edit of it. Write no file yourself; where the skill says to write anything else, go on without it.',
  "- Commands run only through the run tool, and only the ones it lists. When one is refused, don't look for another way: go on without it, or say what is missing.",
  "- The project's issue tracker doc is docs/agents/issue-tracker.md.",
].join('\n')

const parseGroomQuestion = (raw: unknown, format: ChangeFormat): Question | string => {
  if (!isObject(raw) || !isText(raw.id) || !QUESTION_ID.test(raw.id) || !isText(raw.title) || raw.title.trim() === '') {
    return 'one of its questions has no id or title'
  }

  const { id, title, text: asked, recommended, choices } = raw
  const change = isObject(raw.change) ? format.parse(raw.change) : null

  if (!isText(asked) || asked.trim() === '' || !isText(recommended) || !Array.isArray(choices) || !choices.every(isText)) {
    return 'one of its questions is incomplete'
  }

  // A reply from before grooming proposed edits has no change at all.
  return change === null && raw.change !== null && raw.change !== undefined
    ? `${id} proposes a change that grooming may not make`
    : { id, title: title.trim(), text: asked, recommended, choices, change }
}

// The proposed tickets with their waves; or what is wrong with them. A
// blocker must be on the board, and no ticket may wait on itself, however
// far round.
const parseTickets = (raw: unknown): ProposedTicket[] | string => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return 'its tickets are not a list of tickets'
  }

  const given = raw.map(one =>
    isObject(one) && isText(one.key) && TICKET_KEY.test(one.key) && isText(one.title) && one.title.trim() !== '' && !/[\r\n]/.test(one.title) && isText(one.body) && Array.isArray(one.blockedBy) && one.blockedBy.every(isText)
      ? { key: one.key, title: one.title.trim(), body: one.body, blockedBy: [...new Set(one.blockedBy as string[])] }
      : null,
  )

  if (given.some(one => one === null)) {
    return 'one of its tickets is incomplete'
  }

  const tickets = given as Omit<ProposedTicket, 'wave'>[]
  const keys = tickets.map(one => one.key)

  if (new Set(keys).size !== keys.length) {
    return 'it gives two tickets the same key'
  }

  if (tickets.some(one => one.blockedBy.some(key => !keys.includes(key)))) {
    return 'a ticket is blocked by one that is not on the board'
  }

  const waves = new Map<string, number>()
  const waveOf = (key: string, seen: readonly string[]): number | null => {
    if (seen.includes(key)) {
      return null
    }

    const known = waves.get(key)

    if (known !== undefined) {
      return known
    }

    const blockers = tickets.find(one => one.key === key)?.blockedBy ?? []
    const before = blockers.map(blocker => waveOf(blocker, [...seen, key]))

    if (before.some(wave => wave === null)) {
      return null
    }

    const wave = 1 + Math.max(0, ...(before as number[]))

    waves.set(key, wave)

    return wave
  }

  const placed = tickets.map(one => ({ ...one, wave: waveOf(one.key, []) }))

  return placed.some(one => one.wave === null) ? 'its tickets block each other in a cycle' : (placed as ProposedTicket[])
}

// The spec draft; or what is wrong with it. Its title is one line.
const parseSpec = (raw: unknown): SpecDraft | string =>
  isObject(raw) && isText(raw.title) && raw.title.trim() !== '' && !/[\r\n]/.test(raw.title.trim()) && isText(raw.body) && raw.body.trim() !== ''
    ? { title: raw.title.trim(), body: raw.body }
    : 'its spec draft has no title or no body'

// The prototype pages; or what is wrong with them.
const parsePrototypes = (raw: unknown): PrototypePage[] | string => {
  if (!Array.isArray(raw) || raw.length === 0) {
    return 'its prototypes are not a list of pages'
  }

  const pages: PrototypePage[] = []

  for (const one of raw) {
    if (!isObject(one) || !isText(one.name) || !PAGE_NAME.test(one.name) || one.name.length > PAGE_NAME_MOST) {
      return 'one of its prototype pages has no name, or one that is not lowercase words joined by hyphens'
    }

    if (!isText(one.title) || one.title.trim() === '' || /[\r\n]/.test(one.title.trim()) || !isText(one.html) || typeof one.isRejected !== 'boolean') {
      return `its prototype page ${one.name} is incomplete`
    }

    pages.push({ name: one.name, title: one.title.trim(), html: one.html, isRejected: one.isRejected })
  }

  return new Set(pages.map(page => page.name)).size === pages.length ? pages : 'it gives two prototype pages the same name'
}

// The layers a summary names, trimmed, each once whatever its case; none
// when it names none. Or what is wrong with them.
const layersOf = (raw: unknown): string[] | string => {
  if (raw === undefined || raw === null) {
    return []
  }

  if (!Array.isArray(raw) || !raw.every(isText)) {
    return 'its layers are not a list of names'
  }

  const named = raw.map(one => one.trim()).filter(one => one !== '')

  return named.filter((one, at) => named.findIndex(other => other.toLowerCase() === one.toLowerCase()) === at)
}

// With `isRoundOpen` (a reply to the Side chat), asking nothing leaves the
// open Round, or the shared understanding, as it is.
const parseGroomReply = (raw: unknown, format: ChangeFormat, isRoundOpen: boolean): RunReply | string => {
  if (!isObject(raw) || !isText(raw.info) || typeof raw.isFinished !== 'boolean' || !Array.isArray(raw.questions)) {
    return 'it is not in the format the page can show'
  }

  // The model as JSON text, or an object given in its place; the server
  // checks it, and drops it from any reply but a mapping turn's.
  const model = isText(raw.model) ? raw.model : isObject(raw.model) ? JSON.stringify(raw.model) : null
  // The diagram the same way; the server checks it as the page does.
  const diagram = isText(raw.diagram) ? raw.diagram : isObject(raw.diagram) ? JSON.stringify(raw.diagram) : null

  if (raw.summary !== undefined && raw.summary !== null && !isText(raw.summary)) {
    return 'its summary is not text'
  }

  const summary = isText(raw.summary) ? raw.summary : null
  const layers = summary === null ? null : layersOf(raw.layers)

  if (isText(layers)) {
    return layers
  }
  const tickets = raw.tickets === undefined || raw.tickets === null ? null : parseTickets(raw.tickets)

  if (isText(tickets)) {
    return tickets
  }

  const spec = raw.spec === undefined || raw.spec === null ? null : parseSpec(raw.spec)

  if (isText(spec)) {
    return spec
  }

  const prototypes = raw.prototypes === undefined || raw.prototypes === null ? null : parsePrototypes(raw.prototypes)

  if (isText(prototypes)) {
    return prototypes
  }

  if (prototypes !== null && (summary !== null || tickets !== null || spec !== null || raw.isFinished || raw.questions.length > 0)) {
    return 'it gives prototype pages and still asks something, sums up, gives tickets or a spec, or is finished'
  }

  if (spec !== null && (summary !== null || tickets !== null || raw.isFinished || raw.questions.length > 0)) {
    return 'it gives a spec draft and still asks something, sums up, gives tickets, or is finished'
  }

  if (tickets !== null && (summary !== null || raw.isFinished || raw.questions.length > 0)) {
    return 'it gives tickets and still asks something, sums up, or is finished'
  }

  if (summary !== null && (summary.trim() === '' || raw.isFinished || raw.questions.length > 0)) {
    return summary.trim() === '' ? 'its summary is empty' : 'it gives a summary and still asks something, or is finished'
  }

  const questions = raw.questions.map(one => parseGroomQuestion(one, format))
  const problem = questions.find(isText)

  if (problem !== undefined) {
    return problem
  }

  const ids = (questions as Question[]).map(question => question.id)

  if (new Set(ids).size !== ids.length) {
    return 'it gives two questions the same id'
  }

  if (summary === null && tickets === null && spec === null && prototypes === null && raw.isFinished === questions.length > 0 && !(isRoundOpen && !raw.isFinished)) {
    return raw.isFinished ? 'it says it is finished and still asks something' : 'it is neither finished nor asking anything'
  }

  return {
    message: '',
    evidence: [],
    isFinished: raw.isFinished,
    questions: questions as Question[],
    info: raw.info,
    summary,
    // The server's judgement: more than one layer is a Cross-layer change.
    ...(layers === null ? {} : { layers, isCrossLayer: layers.length > 1 }),
    tickets,
    ...(spec === null ? {} : { spec }),
    ...(prototypes === null ? {} : { prototypes }),
    ...(model === null ? {} : { model }),
    ...(diagram === null ? {} : { diagram }),
  }
}

// ---------------------------------------------------------------- Lookups

type Schema = { properties: Record<string, Record<string, unknown>>; required: string[] }

// A Lookup only reads, so its questions propose no change.
const NO_CHANGE: ChangeFormat = { about: 'A Lookup proposes no change.', schema: { type: 'null' }, parse: () => null }

// A grooming question as its Round's schema has it.
const groomQuestion = (): Record<string, unknown> & Schema => (groomSchema(NO_CHANGE) as unknown as Schema).properties.questions?.items as Record<string, unknown> & Schema

const LOOKUPS_SCHEMA = {
  type: 'array',
  description:
    'Fact-finding still to do after this Round is asked, such as reading files, past Issues or ADRs: one item per Lookup. Each runs on its own copy of this conversation once the Round is shown, and may revise it. Empty when there is none.',
  items: {
    type: 'object',
    properties: {
      label: { ...text, description: 'A few plain words the user sees while it runs.' },
      task: { ...text, description: 'What to find out, and which questions it may change, for the copy of you that runs it.' },
    },
    required: ['label', 'task'],
    additionalProperties: false,
  },
}

const withLookups = (schema: Record<string, unknown>): Record<string, unknown> => {
  const { properties, required } = schema as unknown as Schema

  return { ...schema, properties: { ...properties, lookups: LOOKUPS_SCHEMA }, required: [...required, 'lookups'] }
}

const requested = (raw: unknown): LookupRequest[] =>
  isObject(raw) && Array.isArray(raw.lookups)
    ? raw.lookups.flatMap(one => (isObject(one) && isText(one.label) && isText(one.task) && one.label.trim() !== '' && one.task.trim() !== '' ? [{ label: one.label.trim(), task: one.task.trim() }] : []))
    : []

const lookupSchema = (): Record<string, unknown> => {
  const question = groomQuestion()

  return {
    type: 'object',
    properties: {
      info: { ...text, description: 'Markdown: what you found, for the user. Empty when there is nothing to say.' },
      questions: {
        type: 'array',
        description: 'Only the questions you add or revise. Empty when the Round stays as it is.',
        items: {
          ...question,
          properties: {
            ...question.properties,
            replaces: { type: ['string', 'null'], description: 'The id of the question this one revises, or null for a new question.' },
          },
          required: [...question.required, 'replaces'],
        },
      },
      withdrawn: { type: 'array', items: text, description: 'The ids of the questions that no longer need asking.' },
    },
    required: ['info', 'questions', 'withdrawn'],
    additionalProperties: false,
  }
}

const LOOKUP_INSTRUCTIONS = [
  'You are a Lookup: a copy of the grooming conversation, branched off once its Round was shown to the user. You do one piece of fact-finding, and your structured reply revises that open Round. The user sees nothing else you write.',
  '- Reply with only what your findings change: a question you revise, with replaces set to its id, worded in full again; a new question, with replaces null and the next id after every id asked so far; and in withdrawn, the ids of questions that no longer need asking. Leave everything else out. When nothing changes, give no questions and nothing withdrawn.',
  '- Put what you found in info, as Markdown. Never narrate your tools, and start no Lookups or sub-agents of your own.',
  '- Nothing may be written in this run: no status change, no file edit.',
  "- Commands run only through the run tool, and only the ones it lists. When one is refused, don't look for another way: go on without it.",
].join('\n')

const parseLookupReply = (raw: unknown): LookupReply | string => {
  if (!isObject(raw) || !isText(raw.info) || !Array.isArray(raw.questions) || !Array.isArray(raw.withdrawn) || !raw.withdrawn.every(isText)) {
    return 'it is not in the format of a Lookup'
  }

  const questions = raw.questions.map(one => {
    const question = parseGroomQuestion(one, NO_CHANGE)
    const replaces = isObject(one) ? one.replaces : undefined

    return isText(question) ? question : replaces === null || (isText(replaces) && QUESTION_ID.test(replaces)) ? { ...question, replaces } : 'one of its questions replaces no id'
  })
  const problem = questions.find(isText)

  return problem ?? { info: raw.info, questions: questions as LookupReply['questions'], withdrawn: raw.withdrawn as string[] }
}

const GROOM_LOOKUPS: LookupFormat = {
  branched:
    "- Ask the Round as soon as you have it. Fact-finding that can wait (reading more files, past Issues, ADRs) goes in lookups, one item each: every Lookup runs on its own copy of this conversation while the user answers, and may revise the Round. Do it yourself only when the Round can't be asked without it. You will be told what they changed with the answers.",
  withLookups,
  requested,
  foreground: '- Do all your fact-finding (reading files, past Issues, ADRs) before you reply: the Round you give is final until the user answers it.',
  instructions: LOOKUP_INSTRUCTIONS,
  schema: lookupSchema(),
  input: task => `Your Lookup: ${task}\n\nReply with only what it changes in the open Round.`,
  parse: parseLookupReply,
}

// Grooming's reply format. Its changes are glossary and ADR edits, any number to a Round.
export const GROOM_REPLY: ReplyFormat = { instructions: GROOM_INSTRUCTIONS, schema: groomSchema, parse: parseGroomReply, lookups: GROOM_LOOKUPS }

// ---------------------------------------------------------------- setup

// A Setup run's reply (/setup-dev-skills, for the project): the skill's
// findings in info, for the Side chat, and each section it asks about as a
// question of a Round, with the recommended answer first. Its questions are
// grooming's, and propose no change. Until the user approves a draft, its
// turns only read.
//
// The setup draft (#97) is the file writes and commands it shows in place of
// a Round: what the user approves, or revises through the Side chat. Beside
// it, the tracker the user chose (#98): the page notes that its Ideas, PRs
// and Issues pages need GitHub. The skill's questions pass through as it
// words them, so the model names the choice.

// The issue trackers /setup-dev-skills offers, in its order.
export const TRACKERS: readonly Tracker[] = ['github', 'gitlab', 'local', 'other']

const setupSchema = (change: ChangeFormat): Record<string, unknown> => {
  const { properties } = groomSchema(change) as unknown as Schema

  return {
    type: 'object',
    properties: {
      info: { ...text, description: 'Markdown: what you found in the project (its remote, existing docs, CLAUDE.md or AGENTS.md, glossary and ADR folders, release workflow) and everything else you say that is not a question. Empty when there is nothing.' },
      isFinished: { type: 'boolean', description: 'True when the setup has nothing more to ask.' },
      questions: { ...properties.questions, description: 'This Round: the questions the user must answer before you go on, one per section or question the skill asks. Empty when it is finished, and when you give a draft.' },
      draft: {
        anyOf: [
          { type: 'null' },
          {
            type: 'object',
            description: 'The draft the skill shows before it writes: every file it would write and every command it would run. Null when you ask questions or are finished.',
            properties: {
              files: {
                type: 'array',
                description: 'Each file to write: its path from the project root, with forward slashes, and its full new contents.',
                items: { type: 'object', properties: { path: text, contents: text }, required: ['path', 'contents'], additionalProperties: false },
              },
              commands: {
                type: 'array',
                description: 'Each command to run, in order, one word per item, without quotes.',
                items: { type: 'array', items: text },
              },
            },
            required: ['files', 'commands'],
            additionalProperties: false,
          },
        ],
      },
      tracker: { type: ['string', 'null'], enum: [...TRACKERS, null], description: 'The issue tracker the user chose for this setup: github, gitlab, local (local markdown) or other. null until they have answered the issue-tracker question.' },
    },
    required: ['info', 'isFinished', 'questions', 'tracker', 'draft'],
    additionalProperties: false,
  }
}

export const SETUP_INSTRUCTIONS = [
  'You are running a skill for a page that shows the user your structured reply. They see nothing else you write, so put everything they need in it, and end every turn with it.',
  '- Put what you found while exploring, and everything else you would say that is not a question, in info, as Markdown. Leave info empty when there is nothing to say.',
  '- Each question the skill asks goes in questions, one item per question, never in info: each section it presents, and any other question it asks, such as which file to create or the URL of a missing remote. Give each an id (Q1, Q2 and so on, numbered on across Rounds), a short title, its full text in Markdown, the answer you recommend and every other choice the skill offers. Ask only what the skill asks: skip the sections it says to skip. The user answers each one in a later message, by its id.',
  '- Never write, in info or anywhere else: tool narration, sub-agent hand-backs, harness notices, refused commands, and filler such as greetings or offers to help. Say what you found, not how you found it.',
  '- When the setup is finished, set isFinished to true and ask no questions. Otherwise set isFinished to false and ask at least one.',
  '- Once the user has answered the issue-tracker question, set tracker in every reply to the tracker they chose: github, gitlab, local for local markdown, or other. Until then set it to null.',
  '- Write nothing yourself: no file, no label, no git command that changes anything. Where the skill says to show a draft, give it in draft, in place of a Round: set isFinished to false, ask no questions, and say in info what it does. Give every file in full, as it will be, never a part or a diff, and every command word for word. Leave draft null otherwise.',
  `- ${SETUP_DRAFT_RULE}`,
  '- When the user asks for changes to the draft, give the whole draft again, revised. The user approves it on the page; then you are told what was written and which commands to run.',
  "- Commands run only through the run tool, and only the ones it lists. When one is refused, don't look for another way: go on without it, or say what is missing.",
].join('\n')

const parseSetupReply = (raw: unknown, format: ChangeFormat, isRoundOpen: boolean): RunReply | string => {
  if (!isObject(raw) || !isText(raw.info) || typeof raw.isFinished !== 'boolean' || !Array.isArray(raw.questions)) {
    return 'it is not in the format the page can show'
  }

  const questions = raw.questions.map(one => parseGroomQuestion(one, format))
  const problem = questions.find(isText)

  if (problem !== undefined) {
    return problem
  }

  const ids = (questions as Question[]).map(question => question.id)

  if (new Set(ids).size !== ids.length) {
    return 'it gives two questions the same id'
  }

  const draft = parseSetupDraft(raw.draft)

  if (typeof draft === 'string') {
    return draft
  }

  if (draft !== null && (questions.length > 0 || raw.isFinished)) {
    return questions.length > 0 ? 'it gives a draft and questions together' : 'it gives a draft and says it is finished'
  }

  if (draft === null && raw.isFinished === questions.length > 0 && !(isRoundOpen && !raw.isFinished)) {
    return raw.isFinished ? 'it says it is finished and still asks something' : 'it is neither finished nor asking anything'
  }

  // The schema asks for a tracker; a reply without one has none yet.
  const tracker = raw.tracker ?? null

  if (tracker !== null && !TRACKERS.some(one => one === tracker)) {
    return `it names a tracker the skill doesn't offer: ${String(tracker)}`
  }

  return { message: '', evidence: [], isFinished: raw.isFinished, questions: questions as Question[], info: raw.info, tracker: tracker as Tracker | null, ...(draft === null ? {} : { setupDraft: draft }) }
}

// A reply's setup draft, checked against what a draft may hold; its files'
// `before` is read by the server afterwards. Null when it gives none.
const parseSetupDraft = (raw: unknown): SetupDraft | null | string => {
  if (raw === null || raw === undefined) {
    return null
  }

  const isFile = (one: unknown): one is { path: string; contents: string } => isObject(one) && isText(one.path) && isText(one.contents)
  const isCommand = (one: unknown): one is string[] => Array.isArray(one) && one.length > 0 && one.every(isText)

  if (!isObject(raw) || !Array.isArray(raw.files) || !Array.isArray(raw.commands) || !raw.files.every(isFile) || !raw.commands.every(isCommand)) {
    return 'its draft is not in the format the page can show'
  }

  const files = raw.files.map(({ path, contents }) => ({ path, contents: contents.replaceAll('\r\n', '\n'), before: null }))
  const commands = raw.commands.map(command => [...command])

  return setupDraftProblem({ files, commands }) ?? { files, commands }
}

export const SETUP_REPLY: ReplyFormat = { instructions: SETUP_INSTRUCTIONS, schema: setupSchema, parse: parseSetupReply }

// ---------------------------------------------------------------- Build

// Build's turns (ADR 0011) keep the harness's own tools, in a worktree of
// their own. Their reply is Check's, with no change to propose: what Build
// writes, it writes itself, as the user's own permission rules let it.
export const BUILD_INSTRUCTIONS = [
  'You are running a skill for a page that shows the user your structured reply. They see nothing else you write, so put everything they need in it, and end every turn with it.',
  "- You work in a git worktree of your own, made for this Build from the project's default branch. Make every change there, on its branch or on branches you make from it; never touch the project's own folder.",
  "- You have your own tools, shell and sub-agents included. Each permission prompt goes to the user in the page, who approves or denies it. When one is denied, don't look for another way: go on without it, or say what is missing.",
  '- When the skill is finished, set isFinished to true and ask no questions. When it needs an answer, set isFinished to false and put each question in questions. The user answers in a later message. Never do both, or neither.',
  '- Put the pull request you opened, the branches you made and each fact the user needs in evidence, not in message. message may use Markdown; everything else is plain text, without backticks. Never write tool narration, sub-agent hand-backs and their ids, harness notices or filler.',
  "- The project's issue tracker doc is docs/agents/issue-tracker.md.",
].join('\n')

export const BUILD_REPLY: ReplyFormat = { instructions: BUILD_INSTRUCTIONS, schema: replySchema, parse: parseReply }
