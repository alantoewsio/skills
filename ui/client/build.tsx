// The Build stage of the flyout (Stage panels Interaction spec, on Idea #8):
// the Build run (ADR 0011) as it works, the permission prompts its harness
// raises, each a question to allow or deny, and what it built, with its pull
// request. #83 adds the dashboard of agents, lines and time above the reply.
import { Button, Markdown } from './components.tsx'
import type { HarnessId, HarnessStatus, PermissionPrompt, SkillRun, SkillRunSettings } from '../server/types.ts'

export const BUILD = 'build'

// The harnesses Build runs on (skills.ts, `build`). Kept in step by hand.
const BUILD_HARNESSES: readonly HarnessId[] = ['claude']

// The harness a new run would use, as the server picks it: the one the
// settings name, or else the only one installed. Null when it can't be told.
export const nextHarness = (settings: SkillRunSettings | null, harnesses: readonly HarnessStatus[] | null): HarnessId | null => {
  if (settings?.effective.harness != null) {
    return settings.effective.harness
  }

  const installed = (harnesses ?? []).filter(one => one.state !== 'not-installed')

  return installed.length === 1 ? (installed[0]?.id ?? null) : null
}

// Why Build can't start on that harness, or null when it can.
export const buildUnavailable = (harness: HarnessId | null): string | null =>
  harness !== null && !BUILD_HARNESSES.includes(harness)
    ? `Build isn't available on ${harness === 'codex' ? 'Codex' : harness} yet: its shell can't run there under the same guard. Choose Claude for Skill runs in Settings.`
    : null

// What the Build section says about where the run stands.
const stateLine = (run: SkillRun, who: string): string => {
  switch (run.state) {
    case 'working':
      return `${who} is building in its own worktree.`
    case 'waiting':
      return `${who} needs an answer before it goes on.`
    case 'interrupted':
      return 'The server stopped while the Build was working. Retry goes on from there.'
    case 'failed':
      return `The Build failed: ${run.turns.at(-1)?.error?.message ?? 'no reason was given'}`
    case 'finished':
      return 'The Build is finished.'
    default:
      return 'This Build was stopped.'
  }
}

// One permission prompt. Still asked while the run works: Allow and Deny.
// Answered, or left when the run stopped: what became of it.
function Prompt({ prompt, canAnswer, onAnswer }: { prompt: PermissionPrompt; canAnswer: boolean; onAnswer: (allow: boolean) => void }) {
  const label = `${prompt.tool} wants to: ${prompt.text}`

  return (
    <li className={`build-prompt ${prompt.answer === null ? 'is-asked' : 'is-answered'}`} aria-label={label}>
      <div className="build-prompt-head">
        <span className="badge">{prompt.tool}</span>
        <code className="build-prompt-text">{prompt.text}</code>
      </div>
      {prompt.answer === null ? (
        canAnswer ? (
          <div className="stage-actions">
            <Button className="btn btn-small btn-primary" onClick={() => onAnswer(true)}>
              Allow
            </Button>
            <Button className="btn btn-small btn-danger" onClick={() => onAnswer(false)}>
              Deny
            </Button>
          </div>
        ) : (
          <p className="muted small">Not answered: the run stopped first.</p>
        )
      ) : (
        <p className="muted small">{prompt.answer === 'allowed' ? '✓ Allowed' : '✗ Denied'}</p>
      )}
    </li>
  )
}

export function BuildPanel({ run, who, isPending, onPermit, onRetry }: {
  run: SkillRun
  who: string
  isPending: boolean
  onPermit: (prompt: string, allow: boolean) => void
  onRetry: () => void
}) {
  const turn = run.turns.at(-1)
  const prompts = run.turns.flatMap(one => one.prompts ?? [])
  const asked = prompts.filter(prompt => prompt.answer === null).length
  const reply = run.turns.findLast(one => one.reply !== null)?.reply ?? null

  return (
    <div className="stage stage-build">
      <p className={`muted ${run.state === 'working' ? 'loading' : ''}`} role="status">
        {stateLine(run, who)}
      </p>
      {run.worktree !== undefined && (
        <p className="muted small">
          Worktree on <code>{run.worktree.branch}</code>
        </p>
      )}
      {prompts.length > 0 && (
        <>
          <h3>
            Permissions <span className="muted small" aria-live="polite">{asked > 0 ? `${asked} waiting on you` : ''}</span>
          </h3>
          <ul className="build-prompts">
            {prompts.map(prompt => (
              <Prompt key={prompt.id} prompt={prompt} canAnswer={run.state === 'working' && !isPending} onAnswer={allow => onPermit(prompt.id, allow)} />
            ))}
          </ul>
        </>
      )}
      {reply !== null && reply.message !== '' && <Markdown text={reply.message} />}
      {reply !== null && reply.evidence.length > 0 && (
        <ul className="run-evidence">
          {reply.evidence.map((one, at) => (
            <li key={at}>{one.url === null ? one.text : <a href={one.url}>{one.text}</a>}</li>
          ))}
        </ul>
      )}
      {run.pr != null && (
        <p>
          Pull request <a href={run.pr.url}>#{run.pr.number}</a> is open: the Idea waits in <span className="badge status-uat">uat</span> for you to try it.
        </p>
      )}
      {(run.state === 'interrupted' || run.state === 'failed') && turn !== undefined && (
        <Button className="btn btn-small btn-primary" disabled={isPending} onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}
