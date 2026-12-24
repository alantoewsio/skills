// The Build stage of the flyout (Stage panels Interaction spec, on Idea #8):
// the Build run (ADR 0011) as it works, the permission prompts its harness
// raises, each a question to allow or deny, and what it built, with its pull
// request. Above them, its dashboard (#83): the agents at work, the lines of
// its change and how long it has taken, kept on the finished Build; while it
// runs and another stage is shown, the same numbers sit in a band above the
// token footer. Both follow the Agent indicator Interaction spec.
import * as React from 'react'

import { Button, DiffView, Markdown } from './components.tsx'
import { editDiff, runningLookups } from './grooming.ts'
import { AgentIndicator } from './questions.tsx'
import type { HarnessId, HarnessStatus, ModeFallback, PermissionModes, PermissionPrompt, SkillRun, SkillRunSettings } from '../server/types.ts'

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

// What a prompt asks, in a few words: run a command, write a file, or the
// path or address the tool touches.
const askedOf = (prompt: PermissionPrompt): string =>
  prompt.edits !== undefined ? `write: ${prompt.text}` : prompt.said !== undefined || prompt.tool === 'Bash' ? `run: ${prompt.text}` : `use: ${prompt.text}`

// One permission prompt, the command or path first, the agent's own words
// for it apart and marked as its words, and a file write as the diff it
// would make. Still asked while the run works: Allow and Deny. Answered, or
// left when the run stopped: what became of it.
function Prompt({ prompt, canAnswer, onAnswer }: { prompt: PermissionPrompt; canAnswer: boolean; onAnswer: (allow: boolean) => void }) {
  const label = `${prompt.tool} wants to ${askedOf(prompt)}`

  return (
    <li className={`build-prompt ${prompt.answer === null ? 'is-asked' : 'is-answered'}`} aria-label={label}>
      <div className="build-prompt-head">
        <span className="badge">{prompt.tool}</span>
        <code className="build-prompt-text" aria-label={prompt.edits === undefined ? 'Command' : 'Path'}>
          {prompt.text}
        </code>
      </div>
      {prompt.said !== undefined && <p className="muted small build-prompt-said">The agent says: {prompt.said}</p>}
      {(prompt.edits ?? []).map((edit, at) => (
        <DiffView key={at} file={editDiff({ kind: 'doc-edit', ...edit })} mode="unified" comments={[]} label={`${prompt.tool} to ${edit.path}`} />
      ))}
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

// A Build still under way: at work, or waiting on the user's answer.
export const isBuildGoing = (run: SkillRun): boolean => run.state === 'working' || run.state === 'waiting'

// 0:42, 12:05, 1:02:03.
export const duration = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const mm = Math.floor((seconds % 3600) / 60)
  const ss = String(seconds % 60).padStart(2, '0')

  return hours > 0 ? `${hours}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}

// How long the Build has taken, from its start to its end (or now), and how
// much of that it spent waiting on the user: a permission prompt asked and
// not yet answered, or a question of its reply between two turns. Overlaps
// count once.
export const buildTime = (run: SkillRun, now: number): { total: number; waiting: number } => {
  const start = Date.parse(run.startedAt)
  const last = run.turns.at(-1)
  const ended = run.endedAt ?? (isBuildGoing(run) ? null : (last?.endedAt ?? null))
  const end = ended === null ? now : Date.parse(ended)
  const spans: [number, number][] = [
    ...run.turns.flatMap(turn => turn.prompts ?? []).map((prompt): [number, number] => [Date.parse(prompt.askedAt), prompt.answeredAt === null ? end : Date.parse(prompt.answeredAt)]),
    ...run.turns.slice(1).map((turn, at): [number, number] => [Date.parse(run.turns[at]?.endedAt ?? turn.startedAt), Date.parse(turn.startedAt)]),
    ...(run.state === 'waiting' && last?.endedAt != null ? [[Date.parse(last.endedAt), end] as [number, number]] : []),
  ]
  let waiting = 0
  let reached = start

  for (const [from, to] of spans.map(([from, to]): [number, number] => [Math.max(from, start), Math.min(to, end)]).sort((a, b) => a[0] - b[0])) {
    waiting += Math.max(0, to - Math.max(from, reached))
    reached = Math.max(reached, to)
  }

  return { total: Math.max(0, end - start), waiting }
}

// The agents at work on the Build: its harness while a turn works, with
// each sub-agent it started that still runs, and any Lookup of its turns
// still running.
const agentsOf = (run: SkillRun, who: string) => {
  const turn = run.turns.at(-1)
  const isWorking = run.state === 'working' && turn !== undefined

  return [
    ...(isWorking ? [{ id: run.id, label: who, startedAt: turn.startedAt }] : []),
    ...(isWorking ? (turn.agents ?? []).filter(agent => agent.endedAt === null) : []),
    ...run.turns.flatMap(one => runningLookups(one)),
  ]
}

// The time now, every second while `isTicking`.
const useNow = (isTicking: boolean): number => {
  const [now, setNow] = React.useState(() => Date.now())

  React.useEffect(() => {
    setNow(Date.now())

    if (!isTicking) {
      return
    }

    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [isTicking])

  return now
}

// The numbers, one tile each. Not interactive and never focused.
function Numbers({ run }: { run: SkillRun }) {
  const now = useNow(isBuildGoing(run))
  const { total, waiting } = buildTime(run, now)
  const lines = run.lines

  return (
    <div className="stats" role="group" aria-label="Build numbers">
      {lines !== undefined && (
        <>
          <span className="stat">
            <span className="stat-n add">+{lines.added}</span> <span className="stat-l">added</span>
          </span>
          <span className="stat">
            <span className="stat-n del">-{lines.removed}</span> <span className="stat-l">removed</span>
          </span>
          <span className="stat">
            <span className="stat-n">~{lines.changed}</span> <span className="stat-l">changed</span>
          </span>
          <span className="stat">
            <span className="stat-n">{lines.files}</span> <span className="stat-l">{lines.files === 1 ? 'file' : 'files'}</span>
          </span>
        </>
      )}
      <span className="stat">
        <span className="stat-n">{duration(total)}</span> <span className="stat-l">total</span>
      </span>
      {waiting > 0 && (
        <span className="stat">
          <span className="stat-n">{duration(waiting)}</span> <span className="stat-l">waiting on you</span>
        </span>
      )}
    </div>
  )
}

// Build's band, above the token footer while another stage is shown: the
// count of agents at work and the same numbers, in one line.
export function BuildBand({ run, who, onShow }: { run: SkillRun; who: string; onShow: () => void }) {
  const now = useNow(true)
  const agents = agentsOf(run, who)
  const { total, waiting } = buildTime(run, now)
  const lines = run.lines

  return (
    <div className="fly-band" role="region" aria-label="Build progress">
      <span className="fly-band-title">Build</span>
      <span className="agents-count" aria-live="polite">
        {agents.length > 0 && <span className="pulse" aria-hidden="true" />} {agents.length === 0 ? 'Waiting on you' : `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'} running`}
      </span>
      {lines !== undefined && (
        <span className="num">
          <span className="add">+{lines.added}</span> <span className="del">-{lines.removed}</span> ~{lines.changed} in {lines.files} {lines.files === 1 ? 'file' : 'files'}
        </span>
      )}
      <span className="num">
        {duration(total)}
        {waiting > 0 && <span className="muted"> ({duration(waiting)} waiting on you)</span>}
      </span>
      <Button className="btn btn-ghost btn-small" onClick={onShow}>
        Show
      </Button>
    </div>
  )
}

// What a turn that couldn't run in its Permission mode says, by the labels
// of the harness's choices (or the harness's own name for a mode it lists
// none of).
export const fallbackNote = (fallback: ModeFallback, modes: PermissionModes | null): string => {
  const label = (id: string) => modes?.choices.find(one => one.id === id)?.label ?? id

  return `${label(fallback.mode)} is off for this turn: ${fallback.reason} It runs in ${label(fallback.used)} instead.`
}

export function BuildPanel({ run, who, modes, isPending, onPermit, onRetry }: {
  run: SkillRun
  who: string
  // The Permission modes of the run's harness, for the fallback note.
  modes: PermissionModes | null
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
      <Numbers run={run} />
      <AgentIndicator agents={agentsOf(run, who)} idle="Idle" />
      {run.worktree !== undefined && (
        <p className="muted small">
          Worktree on <code>{run.worktree.branch}</code>
        </p>
      )}
      {turn?.fallback !== undefined && (
        <p className="notice" role="note">
          {fallbackNote(turn.fallback, modes)}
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
