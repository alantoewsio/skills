// A Skill run on an Idea's page: the Check button, what the agent is doing,
// and its answer. Everything shown comes from the run's data as the server
// checked it; the agent's own text is only ever shown as text.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { toast } from '@ui-sdk/react/toast'

import { relTime, useIdeaRun } from './api.ts'
import { Button, CopyCommand, Markdown } from './components.tsx'
import { go, href } from './router.ts'
import type { Change, Idea, IdeaStatus, Project, Question, RunState, RunStep, RunTurn, SkillRun } from '../server/types.ts'

const BADGE: Record<RunState, { text: string; tone: string }> = {
  working: { text: 'working', tone: 'sync-ahead' },
  waiting: { text: 'needs your answer', tone: 'sync-behind' },
  interrupted: { text: 'interrupted', tone: 'sync-behind' },
  failed: { text: 'failed', tone: 'sync-diverged' },
  finished: { text: 'finished', tone: 'sync-ok' },
  declined: { text: 'declined', tone: 'sync-gone' },
  stopped: { text: 'stopped', tone: 'sync-gone' },
}

// One sentence on where the run stands, read out when it changes.
const statusLine = (run: SkillRun): string => {
  const refused = run.turns.flatMap(turn => turn.steps).filter(step => step.isRefused).length
  const note = refused === 0 ? '' : ` ${refused} thing${refused === 1 ? '' : 's'} it tried ${refused === 1 ? 'was' : 'were'} refused.`

  switch (run.state) {
    case 'working':
      return 'Claude is checking the status. It can only read, and you can leave this page meanwhile.'
    case 'waiting':
      return `The check has a question for you.${note}`
    case 'interrupted':
      return 'The server stopped while Claude was working, so this check has no answer. Nothing was changed.'
    case 'failed':
      return `The check failed. Nothing was changed.${note}`
    case 'finished':
      return `The check is finished.${note}`
    case 'declined':
      return 'You declined, so nothing was changed.'
    case 'stopped':
      return 'You ended this check. Nothing was changed.'
  }
}

const StatusBadge = ({ status }: { status: IdeaStatus | null }) =>
  status === null ? <span className="badge">no single status</span> : <span className={`badge status-${status}`}>{status}</span>

const Proposal = ({ change }: { change: Change }) => (
  <p className="run-change">
    <span>Proposed for #{change.idea}:</span>
    <StatusBadge status={change.from} />
    <span aria-hidden="true">→</span>
    <span className="sr-only">to</span>
    <StatusBadge status={change.to} />
  </p>
)

function Steps({ steps, isWorking }: { steps: RunStep[]; isWorking: boolean }) {
  // Open while it works and closed after, until the user picks.
  const [picked, setPicked] = React.useState<boolean | null>(null)
  const isOpen = picked ?? isWorking
  const refused = steps.filter(step => step.isRefused)
  const list = React.useRef<HTMLOListElement>(null)

  // Keeps the newest step in view while it works.
  React.useEffect(() => {
    if (isWorking) {
      list.current?.scrollTo({ top: list.current.scrollHeight })
    }
  }, [isWorking, steps.length])

  if (steps.length === 0) {
    return null
  }

  return (
    <>
      <Collapsible open={isOpen} onOpenChange={setPicked}>
        <CollapsibleTrigger className="btn btn-ghost btn-small">
          <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> What it did ({steps.length})
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <ol className="run-steps" ref={list} tabIndex={0} aria-label="What it did">
            {steps.map(step => (
              <li key={step.id} className={step.isRefused ? 'run-refused' : step.kind === 'note' ? 'muted' : undefined}>
                {step.isRefused && 'Refused: '}
                {step.kind === 'note' ? step.text : <code>{step.text}</code>}
              </li>
            ))}
          </ol>
        </CollapsiblePanel>
      </Collapsible>
      {!isOpen && refused.length > 0 && (
        <ul className="run-steps" aria-label="Refused">
          {refused.map(step => (
            <li key={step.id} className="run-refused">
              Refused: <code>{step.text}</code>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function Reply({ turn }: { turn: RunTurn }) {
  if (turn.reply === null) {
    return null
  }

  const { message, evidence } = turn.reply

  return (
    <>
      <Markdown className="run-message" text={message} />
      {evidence.length > 0 && (
        <ul className="run-evidence" aria-label="Evidence">
          {evidence.map(({ text, url }, index) => (
            <li key={index}>
              {url === null ? (
                text
              ) : (
                <a href={url} target="_blank" rel="noreferrer">
                  {text}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

const AskedQuestion = ({ question }: { question: Question }) => (
  <>
    <p>
      <strong>{question.text}</strong>
    </p>
    {question.change === null ? <p className="muted">Its recommended answer: {question.recommended}</p> : <Proposal change={question.change} />}
  </>
)

type Trouble = { error: string; reason?: string }

export function CheckRun({ project, idea }: { project: Project; idea: Idea }) {
  const { run, isLoaded, error, start, stop, decline } = useIdeaRun(project.slug, idea.id)
  const [trouble, setTrouble] = React.useState<Trouble | null>(null)
  const [isPending, setPending] = React.useState(false)
  const box = React.useRef<HTMLElement>(null)

  // The button that was pressed is often gone afterwards: keep the keyboard here.
  const during = async (work: () => Promise<unknown>) => {
    setPending(true)
    await work()
    setPending(false)
    box.current?.focus()
  }

  const check = (isBillingAccepted: boolean) =>
    during(async () => {
      setTrouble(null)

      // A run that failed or was cut off is ended first: an Idea has one unfinished run.
      if (run !== null && (run.state === 'failed' || run.state === 'interrupted') && !(await stop(run))) {
        return
      }

      const problem = await start(isBillingAccepted)

      if (problem !== null && 'reason' in problem && problem.reason === 'off') {
        toast(problem.error)
        go(project.slug, 'settings')
      } else {
        setTrouble(problem)
      }
    })

  const turn = run?.turns.at(-1)
  const canCheck = isLoaded && run?.state !== 'working' && run?.state !== 'waiting'
  const settings = <a href={href(project.slug, 'settings')}>Settings</a>
  const questions = run?.state === 'waiting' ? (turn?.reply?.questions ?? []) : []
  const isProposal = questions.some(question => question.change !== null)

  return (
    <section className="run" aria-label="Check" aria-busy={run?.state === 'working'} ref={box} tabIndex={-1}>
      <div className="run-head">
        <h3>Check</h3>
        {run !== null && (
          <>
            <span className={`badge ${BADGE[run.state].tone}`}>{BADGE[run.state].text}</span>
            <span className="muted small">{relTime(run.startedAt)}</span>
          </>
        )}
        {canCheck && trouble?.reason !== 'billing' && (
          <Button className="btn btn-small" data-pending={isPending ? '' : undefined} disabled={isPending} onClick={() => check(false)}>
            {run === null ? 'Check' : 'Check again'}
          </Button>
        )}
        {run?.state === 'working' && (
          <Button className="btn btn-small btn-danger" data-pending={isPending ? '' : undefined} disabled={isPending} onClick={() => during(() => stop(run))}>
            Stop
          </Button>
        )}
      </div>
      <p className="run-status muted" role="status">
        {run === null ? (error ?? 'Has your own Claude judge whether this status is right, from what is on GitHub.') : statusLine(run)}
      </p>
      {trouble !== null && (
        <div className="notice" role="alert">
          {trouble.error} {trouble.reason === 'not-ready' && <>See {settings}.</>}
          {trouble.reason === 'billing' && (
            <div className="run-actions">
              <Button className="btn btn-small" disabled={isPending} onClick={() => check(true)}>
                Check anyway
              </Button>
              <Button
                className="btn btn-small"
                onClick={() => {
                  setTrouble(null)
                  box.current?.focus()
                }}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}
      {run !== null && turn !== undefined && (
        <>
          {turn.error !== null && (
            <div className="notice">
              {turn.error.message} {turn.error.source === 'harness' && <>The model and sign-in are in {settings}.</>}
            </div>
          )}
          <Reply turn={turn} />
          {questions.length > 0 && (
            <div className="run-round" role="group" aria-label="Question">
              {questions.map((question, index) => (
                <AskedQuestion key={index} question={question} />
              ))}
              <div className="run-actions">
                <Button className="btn btn-small" disabled={isPending} onClick={() => during(() => (isProposal ? decline(run) : stop(run)))}>
                  {isProposal ? 'Decline' : 'End check'}
                </Button>
              </div>
              <p className="muted small">
                You can't {isProposal ? 'accept this' : 'answer'} here yet. To go on, run it in a session: <CopyCommand command={`/check-idea ${idea.id}`} />
              </p>
            </div>
          )}
          <Steps key={run.id} steps={turn.steps} isWorking={run.state === 'working'} />
        </>
      )}
    </section>
  )
}
