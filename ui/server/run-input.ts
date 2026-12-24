// What a Skill run's turn is told: the user's answers, asides and accepted
// changes in words, and where a run is at. Pure: it reads the run and writes
// nothing.

import { join } from 'node:path'

import { asListed } from './commands.ts'
import type { Command } from './commands.ts'
import type { TurnRequest } from './harness.ts'
import { failing } from './merge.ts'
import type { FoundIdea } from './project.ts'
import { SETUP_WRITES } from './shared.ts'
import { skillOf, STEP_SKILLS, stepSkill } from './skills.ts'
import type { SkillEntry, SkillTarget } from './skills.ts'
import type { Answer, Attachment, Drafts, EditWritten, IdeaState, PrototypesKept, RunStage, RunTurn, Question, SkillRun, TurnStep } from './types.ts'

// What the next turn answers and may do.
export type Plan = Pick<RunTurn, 'answers' | 'aside' | 'before' | 'isOutdated' | 'change' | 'edits' | 'step' | 'revise' | 'kept' | 'setupWrites' | 'isVisual' | 'mapsFor' | 'fixes'> & { writeCommands: Command[] }

// The flyout stage a stage step's tokens count for.
const STEP_STAGE: Record<TurnStep, RunStage> = { tickets: 'tickets', 'create-tickets': 'tickets', spec: 'spec', 'create-spec': 'spec', 'uat-plan': 'uat', 'uat-failures': 'build', 'fix-checks': 'build', prototype: 'prototype', [SETUP_WRITES]: 'rounds', 'map-architecture': 'spec', 'fix-diagram': 'spec' }
// A mapping turn, or one that fixes a diagram, counts for the stage of the
// visual step it is for.
export const stageOfStep = (step: TurnStep, visual?: RunStage): RunStage => ((step === 'map-architecture' || step === 'fix-diagram') && visual !== undefined ? visual : STEP_STAGE[step])

// What the spec turn is told of the prototypes kept for it: each one's
// link, to give in the spec. Nothing when none was kept.
const keptInWords = (kept: PrototypesKept | null | undefined): string =>
  kept == null || kept.error !== null || kept.pages.length === 0
    ? ''
    : [
        '',
        '',
        `The user approved these prototypes. They are kept on the branch ${kept.branch}, which never merges. Link each one from the spec, by its title:`,
        ...kept.pages.map(page => `- ${page.title}: ${page.url}`),
      ].join('\n')

// One per question, each something that question offers.
export const isFor = (questions: readonly Question[], answers: Drafts): boolean =>
  answers.length === questions.length && answers.every((one, index) => one?.kind !== 'choice' || one.choice < (questions[index]?.choices.length ?? 0))

const inWords = ({ statuses, isOpen, linked }: IdeaState): string =>
  `status ${statuses.join(' and ') || 'none'}, ${isOpen ? 'open' : 'closed'}, linking ${linked.map(n => `#${n}`).join(', ') || 'nothing'}`

// What a turn is given: the skill's command, or the user's answers. It is
// made from what is saved with the turn, and the commands it unlocks. Those
// are named here as well as in the run tool, because Claude, continuing a
// conversation, was seen to go by the list it knew from an earlier turn. The
// agent's own questions and choices are named by number, not quoted: they may hold an
// Issue's text, and Claude Code reads a file that a message names with an @.
// A question with an id is named by it, as the agent named it.
// The files the user attached, by their path in the run's folder.
const filesLine = (attachments: readonly Attachment[] | undefined, folder: string): string =>
  attachments === undefined || attachments.length === 0
    ? ''
    : `\nFiles they attached, in ${folder}: read each with your file tools.\n${attachments.map(file => `  - ${join(folder, file.id)} (${file.name}, ${file.type})`).join('\n')}\n`

// One answer by the question it answers.
const answerLine = (answer: Answer, which: string, folder: string): string =>
  answer.kind === 'accepted'
    ? `- To ${which}: yes, to the answer you recommended.`
    : answer.kind === 'choice'
      ? `- To ${which}: not the answer you recommended, but number ${answer.choice + 1} of the other choices you gave with it.`
      : `- To ${which}, in their own words:\n\n${answer.text === '' ? '(nothing but files)' : answer.text}\n${filesLine(answer.attachments, folder)}`

// A Round's answers in words. When every question has an id, as a groom
// Round's do, the answers that are not a yes come by id, then the yeses in
// one line: "accept the rest" when every other question was accepted, the
// accepted ids otherwise, or "yes to all" when nothing else was given.
const answersInWords = (answers: readonly Answer[], asked: readonly Question[], folder: string): string[] => {
  const ids = answers.map((_, index) => asked[index]?.id)

  if (answers.length !== asked.length || ids.some(id => id === undefined)) {
    return answers.map((answer, index) => answerLine(answer, answers.length === 1 ? 'your question' : `question ${index + 1}`, folder))
  }

  const own = answers.flatMap((answer, index) => (answer.kind === 'text' ? [answerLine(answer, ids[index]!, folder)] : []))
  const chosen = answers.flatMap((answer, index) => (answer.kind === 'choice' ? [answerLine(answer, ids[index]!, folder)] : []))
  const accepted = ids.filter((_, index) => answers[index]?.kind === 'accepted')
  const yes =
    accepted.length === 0
      ? []
      : accepted.length === answers.length
        ? ['- The user says yes to all: the answer you recommended, for every question.']
        : chosen.length === 0
          ? ['- Then accept the rest: the answer you recommended, for every other question.']
          : [`- Yes, to the answer you recommended for ${inList(accepted as string[])}.`]

  return [...own, ...chosen, ...yes]
}

// What the server wrote of the edits the user accepted, as it found it:
// never the agent's own words.
const editsInWords = (edits: readonly EditWritten[], asked: readonly Question[]): string[] =>
  edits.map(({ at, path, error }) => {
    const which = asked[at]?.id ?? `question ${at + 1}`

    return error === null
      ? `- The edit of ${path} that ${which} proposed is written to the worktree, as you proposed it.`
      : `- The edit of ${path} that ${which} proposed could not be written: ${error}. Read the file again, and propose the edit anew if it is still wanted.`
  })

// "Q1", "Q1 and Q3", or "Q1, Q3 and Q4".
const inList = (names: readonly string[]): string => (names.length === 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`)

export const inputOf = (skill: SkillEntry, turn: RunTurn, asked: readonly Question[], target: SkillTarget, writeCommands: readonly Command[], folder: string): TurnRequest['input'] => {
  const { answers, aside, change, isOutdated, before, step, edits = [], kept } = turn

  if (step === 'tickets') {
    return { skill: stepSkill('tickets', turn.isVisual), args: String(target.idea) }
  }

  if (step === 'map-architecture') {
    return { skill: STEP_SKILLS['map-architecture'], args: '' }
  }

  if (step === 'uat-plan') {
    return { skill: STEP_SKILLS['uat-plan'], args: String(target.idea) }
  }

  if (step === 'uat-failures' || step === 'fix-diagram') {
    return { text: turn.revise ?? '' }
  }

  // Send checks to Build: the failing checks, as the server read them.
  if (step === 'fix-checks') {
    return { text: aside?.text ?? '' }
  }

  if (step === 'spec') {
    return { skill: stepSkill('spec', turn.isVisual), args: `${target.idea}${keptInWords(kept)}` }
  }

  if (step === 'prototype') {
    return { skill: STEP_SKILLS.prototype, args: `UI prototype pages for Idea #${target.idea}, from this grooming` }
  }

  if (step === 'create-spec') {
    return {
      text:
        change === null
          ? 'Nothing may be written in this turn: the Idea is no longer as it was when the spec was drafted. Publish nothing; give the draft again in spec.'
          : [
              `The user approves the spec as you drafted it, with no change. That is a yes to publishing it, then moving #${change.idea} from ${change.from ?? 'no single status'} to ${change.to} and linking it as ${STEP_SKILLS.spec} says, and this turn may make those changes and no other.`,
              "The spec's body is in the file its command names: publish it from that file, as it is. Give the Idea's Linked line the number the spec got. Where a repo has no ready-for-agent label, use the same command without it.",
              `For it, the run tool also runs these commands now, exactly as written but for that number, and no other that writes:\n\n${writeCommands.map(asListed).join('\n')}\n`,
              'You may also call the Skill tool with "set-idea-status". When the spec is published and the Idea moved, set isFinished to false and spec to null, with what was published in info, and ask nothing: the grooming goes on from there. If something fails, say what in info and publish nothing more.',
            ].join('\n'),
    }
  }

  // Approve on a setup draft: the server wrote its files; the turn runs its commands.
  if (step === SETUP_WRITES) {
    const files = (turn.setupWrites ?? []).flatMap(write => (write.kind === 'file' ? [`- ${write.path}: ${write.error === null ? 'written' : `not written, ${write.error}`}`] : []))

    return {
      text: [
        'The user approves the setup draft as you showed it, with no change. That is a yes to its writes, and this turn may make those and no other.',
        files.length === 0 ? 'It writes no file.' : `The server has written its files in the project's folder, as drafted and uncommitted:\n${files.join('\n')}`,
        writeCommands.length === 0
          ? 'It runs no command, so nothing more is run.'
          : `For its commands, the run tool also runs these now, exactly as written, and no other that writes. Run each once, in this order:\n\n${writeCommands.map(asListed).join('\n')}\n`,
        'Write no file yourself, and commit nothing: no commit, branch or pull request. When the writes are done, set isFinished to true, draft to null, and ask nothing, with what was written in info. If one fails, say what in info and go on with the rest.',
      ].join('\n'),
    }
  }

  if (step === 'create-tickets') {
    return {
      text:
        change === null
          ? 'Nothing may be written in this turn: the Idea is no longer as it was when the tickets were proposed. Publish nothing; give the tickets again in tickets.'
          : [
              `The user approves the tickets as you proposed them on the board, with no change. That is a yes to publishing them, blockers first, then moving #${change.idea} from ${change.from ?? 'no single status'} to ${change.to} and linking them as ${STEP_SKILLS.tickets} says, and this turn may make those changes and no other.`,
              "Each ticket's body is in the file its command names, by its key: publish it from that file, as it is. Give --blocked-by the numbers its blockers got when you published them, and the Idea's Linked line the numbers of every ticket you published, in the same order. Where a repo has no ready-for-agent label, use the same command without it.",
              `For it, the run tool also runs these commands now, exactly as written but for those numbers, and no other that writes:\n\n${writeCommands.map(asListed).join('\n')}\n`,
              'You may also call the Skill tool with "set-idea-status". When every ticket is published and the Idea moved, set isFinished to true, with what was published in info. If something fails, say what in info and publish nothing more.',
            ].join('\n'),
    }
  }

  if (aside !== null) {
    return {
      text: [
        `The user hasn't answered your questions yet. First they say:\n\n${aside.text}\n${filesLine(aside.attachments, folder)}`,
        'Nothing may be written in this turn, and this is never a yes to a change. Reply to it in message.',
        'Your questions stay open, and the user keeps the answers they have picked but not sent. To leave the questions as they are, set isFinished to false and questions to an empty list: in this turn that is allowed. When what they say changes what you need to ask, give every question that is still to be answered, the unchanged ones word for word.',
      ].join('\n'),
    }
  }

  if (answers === null) {
    return { skill: skillOf(skill, turn.before), args: skill.args(target) }
  }

  return {
    text: [
      "The user's answers:",
      ...answersInWords(answers, asked, folder),
      ...editsInWords(edits, asked),
      change !== null
        ? `That is a yes to moving #${change.idea} from ${change.from ?? 'no single status'} to ${change.to}, and this turn may make that one change. For it, the run tool also runs these commands now, exactly as written, and no other that writes:\n\n${writeCommands.map(asListed).join('\n')}\n\nYou may also call the Skill tool with "set-idea-status". Go on as the skill says, reading the Idea again first.`
        : isOutdated
          ? `Nothing may be written in this turn. The Idea is no longer as it was when you proposed the change. It now has: ${inWords(before)}. Judge it again, and end with a new proposal, or finish when its status is right now.`
          : 'Nothing may be written in this turn. An answer in their own words, or another choice, is never a yes to a change: if one is right, propose it, even if you proposed it before.',
    ].join('\n'),
  }
}

// "Neither A nor B", or "None of A, B and C", of the harnesses by name.
export const noneOf = (names: readonly string[]): string =>
  names.length === 2 ? `Neither ${names[0]} nor ${names[1]}` : `None of ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`

export const isSameIdea = (one: IdeaState, other: IdeaState): boolean =>
  one.isOpen === other.isOpen && String([...one.statuses].sort()) === String([...other.statuses].sort()) && String([...one.linked].sort()) === String([...other.linked].sort())

// The Idea's state alone, as a turn saves it.
export const stateOf = ({ statuses, isOpen, linked }: FoundIdea): IdeaState => ({ statuses, isOpen, linked })

// The answer that a question keeps from the Round a reply left open: only the
// very same question does, so an acceptance never moves to another change.
export const draftFor = (question: Question, open: RunTurn | undefined): Answer | null => {
  const at = open?.reply?.questions.findIndex(one => JSON.stringify(one) === JSON.stringify(question)) ?? -1

  return open?.drafts[at] ?? null
}

// The Round a run is at, and how much of it has no answer yet: questions
// while it waits, permission prompts while it works. A turn that starts from
// answers starts the next Round; a reply without finishing keeps the same one.
export const whereAt = (run: SkillRun): { round: number; unanswered: number } => {
  const round = 1 + run.turns.slice(1).filter(turn => turn.answers !== null).length
  const last = run.turns.at(-1)
  const unanswered =
    run.state === 'waiting'
      ? (last?.drafts ?? []).filter(draft => draft === null).length
      : run.state === 'working'
        ? (last?.prompts ?? []).filter(prompt => prompt.answer === null).length
        : 0

  return { round, unanswered }
}
