// The page shown in place of one that couldn't load: what went wrong, what
// to do about it, and, when a new server may help, a button that restarts
// it. When the restart can't be done from here, it offers to stop the
// server and says how to start it again.
import * as React from 'react'

import { invalidate, restartServer, stopServer } from './api.ts'
import { Button, CopyCommand } from './components.tsx'
import type { Problem, ProblemStep } from '../server/types.ts'

type Phase =
  | { kind: 'shown' }
  | { kind: 'restarting' }
  | { kind: 'stopping' }
  // The server is still there, but wouldn't restart or stop.
  | { kind: 'refused'; why: string }
  | { kind: 'lost' }
  | { kind: 'stopped' }

function StartAgain({ children }: { children: React.ReactNode }) {
  return (
    <div role="status">
      <p>
        {children} To start it again, run this in a Claude Code session in the project's folder. It opens this page again.
      </p>
      <CopyCommand command="/dev-skills-ui" />
    </div>
  )
}

// What to do about a problem, with each command to copy.
export function ProblemSteps({ steps, folder }: { steps: readonly ProblemStep[]; folder: string | null }) {
  return (
    <>
      {folder !== null && steps.some(step => step.command !== null) && (
        <p className="muted">
          Run the commands in a terminal in <code>{folder}</code>.
        </p>
      )}
      <ol className="problem-steps">
        {steps.map(step => (
          <li key={step.text}>
            {step.text}
            {step.command !== null && (
              <div>
                <CopyCommand command={step.command} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

export function ProblemPage({ problem }: { problem: Problem }) {
  const [phase, setPhase] = React.useState<Phase>({ kind: 'shown' })
  const isBusy = phase.kind === 'restarting' || phase.kind === 'stopping'
  const titleId = React.useId()

  const restart = async () => {
    setPhase({ kind: 'restarting' })
    const result = await restartServer()

    if (result === 'back') {
      // The page itself may be newer too.
      location.reload()

      return
    }

    setPhase(result === 'lost' ? { kind: 'lost' } : { kind: 'refused', why: result.why })
  }

  const stop = async () => {
    setPhase({ kind: 'stopping' })
    const why = await stopServer()

    setPhase(why === null ? { kind: 'stopped' } : { kind: 'refused', why })
  }

  if (phase.kind === 'stopped' || phase.kind === 'lost') {
    return (
      <section className="problem" aria-labelledby={titleId}>
        <h2 id={titleId}>{phase.kind === 'stopped' ? 'The UI is stopped' : "The UI didn't come back"}</h2>
        <StartAgain>{phase.kind === 'stopped' ? 'Its server has ended.' : "The old server stopped, but the new one hasn't answered."}</StartAgain>
      </section>
    )
  }

  const canStop = problem.restart === 'stop' || phase.kind === 'refused'

  return (
    <section className="problem" aria-labelledby={titleId}>
      <h2 id={titleId}>{problem.title}</h2>
      {problem.detail !== null && (
        <pre className="problem-detail">
          <code>{problem.detail}</code>
        </pre>
      )}
      <h3>How to fix it</h3>
      <ProblemSteps steps={problem.steps} folder={problem.folder} />
      <div className="problem-actions">
        <Button className="btn" disabled={isBusy} onClick={invalidate}>
          Try again
        </Button>
        {problem.restart === 'button' && (
          <Button className="btn" disabled={isBusy} onClick={() => void restart()}>
            Restart the UI
          </Button>
        )}
        {canStop && (
          <Button className="btn" disabled={isBusy} onClick={() => void stop()}>
            Stop the UI
          </Button>
        )}
      </div>
      {(problem.restart !== null || canStop) && <p className="muted small">A Skill run that is working is interrupted. It stays saved, and Retry goes on with it.</p>}
      <div role="status">
        {phase.kind === 'restarting' && <p>Restarting. This page reloads once the new server answers.</p>}
        {phase.kind === 'stopping' && <p>Stopping.</p>}
        {phase.kind === 'refused' && (
          <p className="notice">
            {phase.why} You can stop the UI instead, then run <code>/dev-skills-ui</code> in a Claude Code session to start it again.
          </p>
        )}
      </div>
    </section>
  )
}
