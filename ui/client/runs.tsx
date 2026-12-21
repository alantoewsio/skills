// A Skill run on an Idea's page: the Check button, what the agent is doing,
// its answer, and the user's. Everything shown comes from the run's data as the server
// checked it; the agent's own text is only ever shown as text.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Textarea } from '@ui-sdk/react/textarea'
import { toast } from '@ui-sdk/react/toast'

import { relTime, useIdeaRun } from './api.ts'
import { Button, CopyCommand, Markdown } from './components.tsx'
import { go, href } from './router.ts'
import type { Answer, Change, Idea, IdeaStatus, Project, Question, RunState, RunStep, RunTurn, SkillRun, Written } from '../server/types.ts'

const BADGE: Record<RunState, { text: string; tone: string }> = {
  working: { text: 'working', tone: 'sync-ahead' },
  waiting: { text: 'needs your answer', tone: 'sync-behind' },
  interrupted: { text: 'interrupted', tone: 'sync-behind' },
  failed: { text: 'failed', tone: 'sync-diverged' },
  finished: { text: 'finished', tone: 'sync-ok' },
  declined: { text: 'declined', tone: 'sync-gone' },
  stopped: { text: 'stopped', tone: 'sync-gone' },
}

const inWords = (statuses: IdeaStatus[]): string => statuses.join(' and ') || 'no status'

// What GitHub has after a turn that could write, whatever the agent said.
const writtenLine = ({ idea, to }: Change, { idea: found, error, isAsAccepted }: Written, before: RunTurn['before']): string => {
  if (found === null) {
    return `The change to ${to} may have been written, but it can't be checked: ${error}.`
  }

  const has = inWords(found.statuses)
  const issue = found.isOpen ? 'open' : 'closed'

  if (isAsAccepted) {
    return `#${idea} is now ${to}${found.isOpen === before.isOpen ? '' : `, and its Issue is ${issue}`}.`
  }

  if (has === to) {
    return `Only part of the change was written: #${idea} is now ${to}, but its Issue is still ${issue}.`
  }

  const isUnmoved = has === inWords(before.statuses)
  const stateNote = found.isOpen === before.isOpen ? '' : ` Its Issue is now ${issue}.`

  return isUnmoved ? `The change to ${to} wasn't written: #${idea} still has ${has}.${stateNote}` : `The change to ${to} wasn't written as you accepted it: #${idea} now has ${has}.${stateNote}`
}

// The run's last turn that could write, once it has ended.
const lastWrite = (run: SkillRun): (RunTurn & { change: Change; written: Written }) | undefined =>
  run.turns.findLast((turn): turn is RunTurn & { change: Change; written: Written } => turn.change !== null && turn.written !== null)

// One or two sentences on where the run stands, read out when they change.
const statusLine = (run: SkillRun): string => {
  const wrote = lastWrite(run)
  const outcome = wrote === undefined ? 'Nothing was changed.' : writtenLine(wrote.change, wrote.written, wrote.before)
  const turn = run.turns.at(-1)
  const refused = run.turns.flatMap(turn => turn.steps).filter(step => step.isRefused).length
  const note = refused === 0 ? '' : ` ${refused} thing${refused === 1 ? '' : 's'} it tried ${refused === 1 ? 'was' : 'were'} refused.`

  switch (run.state) {
    case 'working':
      return turn?.change
        ? `Claude is moving #${run.idea} to ${turn.change.to}. It can write that one change and nothing else.`
        : 'Claude is checking the status. It can only read, and you can leave this page meanwhile.'
    case 'waiting':
      return `${turn?.isOutdated ? 'The Idea changed after the last proposal, so nothing was written. ' : wrote === undefined ? '' : `${outcome} `}The check has a question for you.${note}`
    case 'interrupted':
      return turn?.change
        ? `The server stopped while Claude was moving #${run.idea} to ${turn.change.to}, so that may or may not be written.`
        : `The server stopped while Claude was working, so this check has no answer. ${outcome}`
    case 'failed':
      return `The check failed. ${outcome}${note}`
    case 'finished':
      return `The check is finished.${wrote === undefined ? '' : ` ${outcome}`}${note}`
    case 'declined':
      return wrote === undefined ? 'You declined, so nothing was changed.' : `You declined. ${outcome}`
    case 'stopped':
      return `You ended this check. ${outcome}`
  }
}

const StatusBadge = ({ status }: { status: IdeaStatus | null }) =>
  status === null ? <span className="badge">no single status</span> : <span className={`badge status-${status}`}>{status}</span>

// Drawn from the same data the server builds the permission from, the
// Issue's closing or reopening included.
const Proposal = ({ change, isOpen, label }: { change: Change; isOpen: boolean; label: string }) => {
  const closes = change.to === 'done' || change.to === 'shipped'

  return (
    <p className="run-change">
      <span>
        {label} #{change.idea}:
      </span>
      <StatusBadge status={change.from} />
      <span aria-hidden="true">→</span>
      <span className="sr-only">to</span>
      <StatusBadge status={change.to} />
      {closes === isOpen && <span className="muted">and {closes ? 'close' : 'reopen'} its Issue</span>}
    </p>
  )
}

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

// What the user answered to start this turn.
function Given({ turn }: { turn: RunTurn }) {
  if (turn.answers === null) {
    return null
  }

  return (
    <>
      {turn.change !== null && <Proposal change={turn.change} isOpen={turn.before.isOpen} label="You accepted for" />}
      {turn.answers.map((answer, index) =>
        answer.kind === 'text' ? (
          <p key={index} className="run-given">
            <span className="muted">You answered:</span> {answer.text}
          </p>
        ) : (
          turn.change === null && (
            <p key={index} className="muted">
              You accepted.
            </p>
          )
        ),
      )}
    </>
  )
}

// One question: accept its recommended answer, or type another. Only
// accepting can lead to a write, and the button says which.
function QuestionForm({ question, isOpen, isPending, onAnswer, onEnd }: {
  question: Question
  isOpen: boolean
  isPending: boolean
  // Whether it was sent; a text that wasn't stays in the field.
  onAnswer: (answer: Answer) => void
  onEnd: () => void
}) {
  const [text, setText] = React.useState('')
  const isEmpty = text.trim() === ''
  const { change, recommended, choices } = question

  return (
    <>
      <p>
        <strong>{question.text.replaceAll('`', '')}</strong>
      </p>
      {change !== null ? (
        <Proposal change={change} isOpen={isOpen} label="Proposed for" />
      ) : (
        <p className="muted">
          Its recommended answer: {recommended}
          {choices.length > 0 && <> (or: {choices.join('; ')})</>}
        </p>
      )}
      <div className="run-actions">
        <Button className={`btn btn-small ${change === null ? 'btn-primary' : 'btn-approve'}`} disabled={isPending} onClick={() => onAnswer({ kind: 'accepted' })}>
          {change === null ? 'Use this answer' : 'Accept'}
        </Button>
        <Button className="btn btn-small" disabled={isPending} onClick={onEnd}>
          {change === null ? 'End check' : 'Decline'}
        </Button>
      </div>
      <form
        className="run-own"
        onSubmit={event => {
          event.preventDefault()

          if (!isEmpty && !isPending) {
            onAnswer({ kind: 'text', text })
          }
        }}
      >
        <Field className="field">
          <FieldLabel className="field-label">Or answer in your own words (nothing is written until you accept a proposal)</FieldLabel>
          <Textarea className="textarea" rows={2} maxLength={10_000} value={text} onChange={event => setText(event.target.value)} />
        </Field>
        <Button type="submit" className="btn btn-small" disabled={isEmpty || isPending}>
          Send
        </Button>
      </form>
    </>
  )
}

type Trouble = { error: string; reason?: string }

export function CheckRun({ project, idea }: { project: Project; idea: Idea }) {
  const { run, isLoaded, error, start, stop, decline, answer } = useIdeaRun(project.slug, idea.id)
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
  const [question] = questions
  const isUnwritten = run !== null && run.state !== 'working' && lastWrite(run)?.written.isAsAccepted === false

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
      <p className={`run-status ${isUnwritten ? 'run-refused' : 'muted'}`} role="status">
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
          <Given turn={turn} />
          <Reply turn={turn} />
          {question !== undefined && (
            <div className="run-round" role="group" aria-label="Question">
              {questions.length === 1 ? (
                <QuestionForm
                  key={`${run.id}/${run.turns.length}`}
                  question={question}
                  isOpen={turn.before.isOpen}
                  isPending={isPending}
                  onAnswer={given => during(() => answer(run, [given]))}
                  onEnd={() => during(() => (question.change === null ? stop(run) : decline(run)))}
                />
              ) : (
                <>
                  {questions.map((one, index) => (
                    <p key={index}>
                      <strong>{one.text}</strong>
                    </p>
                  ))}
                  <div className="run-actions">
                    <Button className="btn btn-small" disabled={isPending} onClick={() => during(() => stop(run))}>
                      End check
                    </Button>
                  </div>
                  <p className="muted small">
                    Several questions at once can't be answered here yet. To go on, run it in a session: <CopyCommand command={`/check-idea ${idea.id}`} />
                  </p>
                </>
              )}
            </div>
          )}
          <Steps key={`${run.id}/${run.turns.length}`} steps={turn.steps} isWorking={run.state === 'working'} />
        </>
      )}
    </section>
  )
}
