// Where a Skill run keeps what it keeps: its saved chain, its worktree and
// the files the user attaches, all in the data folder, by project.

import { join } from 'node:path'

import { projectKey } from './build.ts'
import type { Entry } from './registry.ts'
import type { Attachment, DocEdit, RunTurn, Question, SkillRun, StatusChange } from './types.ts'

// Projects are kept by folder, as in build.ts: a slug is given out again.
const keyOf = projectKey

export const folderOf = (dataDir: string, entry: Entry): string => join(dataDir, 'skill-runs', keyOf(entry))

// What a run is about, and so which saved file it is in: an Idea, by its
// number, or the project, for the project-level registry entry named.
export type RunAbout = number | { project: string }

export const aboutOf = (run: Pick<SkillRun, 'idea' | 'skill'>): RunAbout => run.idea ?? { project: run.skill }

// The Idea a run is about; null for one about the project.
export const ideaOf = (about: RunAbout): number | null => (typeof about === 'number' ? about : null)

// The project-level registry entry a run is about; null for one about an Idea.
export const projectOf = (about: RunAbout): string | null => (typeof about === 'number' ? null : about.project)

// An Idea's file is `idea-<n>`, which the overview lists; a project-level
// run's is `project-<entry>`, which it never does.
const nameOf = (about: RunAbout): string => (typeof about === 'number' ? `idea-${about}` : `project-${about.project}`)

export const pathOf = (dataDir: string, entry: Entry, about: RunAbout): string => join(folderOf(dataDir, entry), `${nameOf(about)}.json`)

// A run's worktree on `branch`, kept apart from the saved runs: the same for
// every run of the project on that branch, so a later run goes on in it.
export const worktreeOf = (dataDir: string, entry: Entry, branch: string): string => join(dataDir, 'worktrees', keyOf(entry), branch.replaceAll('/', '-'))

// `text` with the line endings of `file`: git on Windows (core.autocrlf)
// checks a file out with CRLF, while the agent writes `\n`.
export const withEndings = (text: string, file: string): string => {
  const lines = text.replaceAll('\r\n', '\n')

  return file.includes('\r\n') ? lines.replaceAll('\n', '\r\n') : lines
}

// The file as `edit` leaves it, from the file as it is (null: there is
// none); or why the edit doesn't fit it. The edit is matched and written in
// the file's own line endings.
export const edited = (text: string | null, edit: DocEdit): { text: string } | { error: string } => {
  const { path } = edit

  if (edit.before === '') {
    return text === null ? { text: edit.after } : { error: `${path} is there already, and the edit is for a new file` }
  }

  if (text === null) {
    return { error: `there is no ${path}` }
  }

  const before = withEndings(edit.before, text)
  const after = withEndings(edit.after, text)
  const at = text.indexOf(before)

  return at === -1 || text.indexOf(before, at + 1) !== -1
    ? { error: `${path} doesn't hold the text it replaces once` }
    : { text: `${text.slice(0, at)}${after}${text.slice(at + before.length)}` }
}

export const isStatusChange = (change: Question['change']): change is StatusChange => change?.kind === 'idea-status'
export const isDocEdit = (change: Question['change']): change is DocEdit => change?.kind === 'doc-edit'

// A run's own folder for the files the user attaches: in the data folder,
// never the project. The run reads it, and nothing else of the data folder.
export const filesOf = (dataDir: string, entry: Entry, about: RunAbout, run: string): string => join(folderOf(dataDir, entry), 'attachments', nameOf(about), run)

// Every file a turn is sent with.
export const sentFiles = (turn: Pick<RunTurn, 'answers' | 'aside'>): Attachment[] => [
  ...(turn.answers ?? []).flatMap(answer => (answer.kind === 'text' ? (answer.attachments ?? []) : [])),
  ...(turn.aside?.attachments ?? []),
]

// A run's id, as the browser names it in a path.
export const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
