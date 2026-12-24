// The guidance around a Setup run (#98): the notes its modal shows before
// setup writes anything, and the Ideas pages' way to the setup button.
import { href } from './router.ts'
import type { Project, SkillRun, Tracker } from '../server/types.ts'

const files = (n: number) => (n === 1 ? '1 uncommitted file' : `${n} uncommitted files`)

// The tracker the user chose, as the latest reply that names one says; null
// before they have chosen.
const trackerOf = (run: SkillRun | null): Tracker | null =>
  run?.turns.findLast(turn => (turn.reply?.tracker ?? null) !== null)?.reply?.tracker ?? null

// What the Setup modal says up front: setup's writes land beside the
// project's uncommitted files; and, once the user picks a tracker other than
// GitHub, what the UI can't do with it.
export function SetupNotes({ project, run }: { project: Project; run: SkillRun | null }) {
  const dirty = project.local.dirtyFiles
  const tracker = trackerOf(run)

  return (
    <>
      {dirty > 0 && <p className="notice">This project has {files(dirty)}. Setup writes its files beside them, uncommitted too.</p>}
      {tracker !== null && tracker !== 'github' && <p className="notice">The UI's Ideas, PRs and Issues pages need GitHub. With this tracker they won't work for this project.</p>}
    </>
  )
}

// The Status page's setup button, which a link lands on.
export const SETUP_BUTTON = 'setup-button'

// The project's tracker problem, for the Ideas pages, with a link to the
// Status page's setup button that fixes it.
export function TrackerProblem({ project }: { project: Project }) {
  return project.trackerProblem === null ? null : (
    <p className="notice">
      {project.trackerProblem} <a href={`${href(project.slug)}#${SETUP_BUTTON}`}>Set up dev skills on the Status page</a>.
    </p>
  )
}
