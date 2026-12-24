// What the server and the browser client both go by. The client bundles this
// file, so it imports types only, the command wording, which imports
// nothing, and what a setup draft may hold, which imports only that.

import { shown } from './commands.ts'
import { labelOf } from './setup-draft.ts'
import type { DiagramView, DiagramWritten, IdeaStatus, ProposedTicket, SetupDraft, SkillRun, SpecDraft, TurnStep } from './types.ts'

// The longest answer, or reply, the user may type in a Skill run.
export const ANSWER_LENGTH = 10_000

// The statuses an Idea's Issue is closed in.
export const isClosingStatus = (status: IdeaStatus): boolean => status === 'done' || status === 'shipped'

// The largest file the user may attach to an answer or the Side chat.
export const ATTACHMENT_MOST = 10 * 1024 * 1024

// What a run can read, by extension: images, which Claude reads and Codex
// takes as image input, and documents, which both read as files.
const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const DOCUMENTS: Record<string, string> = { pdf: 'application/pdf', md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json' }
// Source code, read as plain text.
const CODE = 'ts tsx js jsx mjs cjs mts cts py rb go rs java kt kts swift c h cc cpp hpp cs fs php sh bash zsh ps1 bat cmd sql yaml yml toml ini cfg conf xml css scss sass less vue svelte lua r scala dart ex exs erl hs ml clj pl dockerfile gradle tf proto graphql diff patch log'.split(' ')

// The type an attachment named `name` is kept as, or null when a run can't read it.
export const attachmentType = (name: string): string | null => {
  const extension = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

  return IMAGES[extension] ?? DOCUMENTS[extension] ?? (CODE.includes(extension) ? 'text/plain' : null)
}

export const isImageType = (type: string): boolean => type.startsWith('image/')

// Why a file can't be attached, or null when it can.
export const attachmentProblem = (name: string, size: number): string | null =>
  attachmentType(name) === null
    ? `${name} can't be attached: only images (png, jpg, gif, webp) and documents (pdf, md, txt, csv, json and code files).`
    : size > ATTACHMENT_MOST
      ? `${name} is over 10 MB, so it wasn't attached.`
      : null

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

// The turn step that makes a Setup run's approved writes: the server writes
// the drafted files, and the turn runs the drafted commands. Also the verb
// Approve posts.
export const SETUP_WRITES = 'setup-writes' satisfies TurnStep

// A Setup run's draft as last revised, the turn that gave it, and whether
// it was approved: a SETUP_WRITES turn came after it. A later Round of
// questions sets it aside. Null when there is none.
export const setupDraftOf = (run: SkillRun): { draft: SetupDraft; at: number; isApproved: boolean } | null => {
  for (let at = run.turns.length - 1; at >= 0; at -= 1) {
    const reply = run.turns[at]?.reply

    if (reply?.setupDraft != null) {
      return { draft: reply.setupDraft, at, isApproved: run.turns.slice(at + 1).some(turn => turn.step === SETUP_WRITES) }
    }

    if ((reply?.questions.length ?? 0) > 0) {
      return null
    }
  }

  return null
}

// What a Setup run's approved writes came to, for the list the modal ends
// on: each file written (or why not), each label created (by `gh label
// create` or `glab label create --name`), each other drafted command, and
// each command the turn tried that the draft didn't hold, refused. A drafted
// command the turn never ran is a failure too. Null until the writes turn
// has ended.
export type SetupEnd = {
  files: { path: string; error: string | null }[]
  labels: { name: string; text: string; isRun: boolean; error: string | null }[]
  commands: { text: string; isRun: boolean; error: string | null }[]
  refused: string[]
  failures: number
}

export const setupEndOf = (run: SkillRun): SetupEnd | null => {
  const turn = run.turns.findLast(one => one.step === SETUP_WRITES)

  if (turn?.setupWrites === undefined || turn.endedAt === null) {
    return null
  }

  const end: SetupEnd = { files: [], labels: [], commands: [], refused: [], failures: 0 }

  for (const write of turn.setupWrites) {
    if (write.kind === 'file') {
      end.files.push({ path: write.path, error: write.error })
      end.failures += write.error === null ? 0 : 1
    } else if (write.kind === 'refused') {
      end.refused.push(write.text)
      end.failures += 1
    } else {
      const name = labelOf(write.argv)
      const outcome = { text: shown(write.argv), isRun: write.isRun, error: write.error }

      if (name === null) {
        end.commands.push(outcome)
      } else {
        end.labels.push({ name, ...outcome })
      }

      end.failures += write.isRun && write.error === null ? 0 : 1
    }
  }

  return end
}

// Where a groom run writes its prototype pages, from the worktree's root,
// and the branch the kept ones are committed to. That branch never merges.
export const prototypeFolder = (idea: number): string => `.scratch/prototypes/idea-${idea}`
export const prototypeBranch = (idea: number): string => `prototype/idea-${idea}`

// Where a groom run writes its diagram pages, one per view, from the
// worktree's root. They are never committed.
export const diagramPath = (idea: number, view: DiagramView): string => `.scratch/diagrams/idea-${idea}/${view}.html`

// A groom run's diagram of `view` as last written for the current draft
// (the spec draft for the overlay, the board for the Issue board): `at` the
// turn that wrote its page, the draft's own turn or a later one that fixed
// it, and the problems the page reports on its data. Null when the draft
// came from a turn that wrote no page of that view, as a plain re-run after
// a visual one does: the page left from before is not the draft's.
export const diagramOf = (run: SkillRun, view: DiagramView): (DiagramWritten & { at: number }) | null => {
  const from = (view === 'board' ? boardOf(run) : specOf(run))?.at

  if (from === undefined) {
    return null
  }

  const at = run.turns.findLastIndex((turn, index) => index >= from && turn.diagram?.view === view && turn.diagram.error === null)
  const diagram = run.turns[at]?.diagram

  return diagram === undefined ? null : { ...diagram, at }
}

// One prototype page of a groom run, as last given: its title, whether the
// user rejected it, `at` the turn that last wrote its file (null when none
// could be), and why the last write failed, if it did.
export type Prototype = { name: string; title: string; path: string; isRejected: boolean; at: number | null; error: string | null }

// Every prototype page of a groom run, in the order first given.
export const prototypesOf = (run: SkillRun): Prototype[] => {
  const pages = new Map<string, Prototype>()

  run.turns.forEach((turn, at) => {
    for (const page of turn.pages ?? []) {
      const earlier = pages.get(page.name)

      pages.set(page.name, {
        name: page.name,
        title: page.title,
        path: page.path,
        isRejected: page.isRejected,
        at: page.isWritten && page.error === null ? at : (earlier?.at ?? null),
        error: page.error,
      })
    }
  })

  return [...pages.values()]
}
