// What the server and the browser client both go by. The client bundles this
// file, so it imports types only.

import type { IdeaStatus, ProposedTicket, SkillRun, SpecDraft } from './types.ts'

// The longest answer, or reply, the user may type in a Skill run.
export const ANSWER_LENGTH = 10_000

// The statuses an Idea's Issue is closed in.
export const isClosingStatus = (status: IdeaStatus): boolean => status === 'done' || status === 'shipped'

// A groom run's board of proposed tickets as last revised, and the turn that
// gave it: the newest reply's tickets. A later Round of questions sets it
// aside, as does nothing else. Null when there is none.
export const boardOf = (run: SkillRun): { tickets: ProposedTicket[]; at: number } | null => {
  for (let at = run.turns.length - 1; at >= 0; at -= 1) {
    const reply = run.turns[at]?.reply

    if (reply?.tickets != null && reply.tickets.length > 0) {
      return { tickets: reply.tickets, at }
    }

    if ((reply?.questions.length ?? 0) > 0) {
      return null
    }
  }

  return null
}

// A groom run's spec draft as last revised, and the turn that gave it: the
// newest reply's draft. A later Round of questions sets it aside, as does
// nothing else. Null when there is none.
export const specOf = (run: SkillRun): { spec: SpecDraft; at: number } | null => {
  for (let at = run.turns.length - 1; at >= 0; at -= 1) {
    const reply = run.turns[at]?.reply

    if (reply?.spec != null) {
      return { spec: reply.spec, at }
    }

    if ((reply?.questions.length ?? 0) > 0) {
      return null
    }
  }

  return null
}
