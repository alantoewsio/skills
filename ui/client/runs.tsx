// A Skill run on an Idea's page: the Check button, what the agent is doing,
// its answer, and the user's. Everything shown comes from the run's data as the server
// checked it; the agent's own text is only ever shown as text.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Textarea } from '@ui-sdk/react/textarea'
import { toast } from '@ui-sdk/react/toast'

import { relTime, useHarnesses, useIdeaRun } from './api.ts'
import { Button, Markdown } from './components.tsx'
import { AnsweredQuestions, Proposal, RoundForm } from './rounds.tsx'
import { ANSWER_LENGTH } from '../server/shared.ts'
import { go, href } from './router.ts'
import type { Answer, HarnessId, HarnessStatus, Idea, IdeaStatus, Project, Question, RunState, RunStep, RunTurn, SkillRun, StatusChange, Written } from '../server/types.ts'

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
const writtenLine = ({ idea, to }: StatusChange, { idea: found, error, isAsAccepted }: Written, before: RunTurn['before']): string => {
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
const lastWrite = (run: SkillRun): (RunTurn & { change: StatusChange; written: Written }) | undefined =>
  run.turns.findLast((turn): turn is RunTurn & { change: StatusChange; written: Written } => turn.change !== null && turn.written !== null)

// A harness by the name its status gives, or by its id while that loads.
const nameOf = (harnesses: readonly HarnessStatus[] | null, id: HarnessId): string =>
  harnesses?.find(one => one.id === id)?.name ?? `${id.charAt(0).toUpperCase()}${id.slice(1)}`

// One or two sentences on where the run stands, read out when they change.
const statusLine = (run: SkillRun, who: string): string => {
  const wrote = lastWrite(run)
  const outcome = wrote === undefined ? 'Nothing was changed.' : writtenLine(wrote.change, wrote.written, wrote.before)
  const turn = run.turns.at(-1)
  const refused = run.turns.flatMap(turn => turn.steps).filter(step => step.isRefused).length
  const note = refused === 0 ? '' : ` ${refused} thing${refused === 1 ? '' : 's'} it tried ${refused === 1 ? 'was' : 'were'} refused.`

  switch (run.state) {
    case 'working':
      return turn?.change
        ? `${who} is moving #${run.idea} to ${turn.change.to}. It can write that one change and nothing else.`
        : turn?.aside
          ? `${who} is reading your reply. It can only read, and your answers are kept.`
          : `${who} is checking the status. It can only read, and you can leave this page meanwhile.`
    case 'waiting': {
      const count = turn?.reply?.questions.length ?? 0
      const round = roundOf(run, run.turns.length - 1)

      if (turn?.aside) {
        const isSame = JSON.stringify(turn.reply?.questions) === JSON.stringify(run.turns[turn.aside.round - 1]?.reply?.questions)

        return isSame
          ? `${who} replied, and its ${count} questions are still open.${note}`
          : `${who} replied, and changed what it asks: ${some(count, 'question')} for you. Your answers to unchanged questions are kept.${note}`
      }

      return `${turn?.isOutdated ? 'The Idea changed after the last proposal, so nothing was written. ' : wrote === undefined ? '' : `${outcome} `}The check has ${count === 1 ? 'a question' : `${count} questions`} for you${count > 1 && round > 1 ? ` (Round ${round})` : ''}.${note}`
    }
    case 'interrupted':
      if (turn?.change) {
        const isDone = turn.written?.isAsAccepted === true

        return turn.written === null
          ? `The server stopped while ${who} was moving #${run.idea} to ${turn.change.to}, so that may or may not be written.`
          : `The server stopped while ${who} was moving #${run.idea} to ${turn.change.to}. ${outcome} ${isDone ? 'Retry ends the check.' : 'Retry asks you again, and nothing is written unless you accept.'}`
      }

      return `The server stopped while ${who} was working, so this turn has no answer. Retry goes on with it. ${outcome}`
    case 'failed':
      return `The check failed. ${outcome}${note}${turn?.change ? ' Retry asks you again, and nothing is written unless you accept.' : ''}`
    case 'finished':
      return `The check is finished.${wrote === undefined ? '' : ` ${outcome}`}${note}`
    case 'declined':
      return wrote === undefined ? 'You declined, so nothing was changed.' : `You declined. ${outcome}`
    case 'stopped':
      return `You ended this check. ${outcome}`
  }
}

// Which Round a turn's questions are. A reply without finishing doesn't
// start another one.
const roundOf = (run: SkillRun, at: number): number =>
  1 + run.turns.slice(0, at).filter((turn, index) => turn.reply !== null && run.turns[index + 1]?.answers !== null).length

const some = (count: number, what: string): string => `${count} ${what}${count === 1 ? '' : 's'}`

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
function Given({ turn, asked }: { turn: RunTurn; asked: RunTurn | undefined }) {
  if (turn.aside !== null) {
    return (
      <p className="run-given">
        <span className="muted">You replied:</span> {turn.aside.text}
      </p>
    )
  }

  if (turn.answers === null) {
    return null
  }

  // The answers to several questions are read with them, in the Round above.
  if (turn.answers.length > 1) {
    return turn.change === null ? null : <Proposal change={turn.change} isOpen={turn.before.isOpen} label="You accepted for" />
  }

  return (
    <>
      {turn.change !== null && <Proposal change={turn.change} isOpen={turn.before.isOpen} label="You accepted for" />}
      {turn.answers.map((answer, index) =>
        answer.kind !== 'accepted' ? (
          <p key={index} className="run-given">
            <span className="muted">You answered:</span> {answer.kind === 'text' ? answer.text : asked?.reply?.questions[index]?.choices[answer.choice]}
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

// The Rounds before the one on screen, each collapsed and read-only.
function EarlierRounds({ run }: { run: SkillRun }) {
  return run.turns.slice(0, -1).map((turn, index) => {
    const next = run.turns[index + 1]

    if (next === undefined || turn.reply === null) {
      return null
    }

    const count = turn.reply.questions.length
    const kept = turn.drafts.filter(draft => draft !== null).length
    const title = next.aside === null ? `${some(count, 'question')}, answered` : `you replied without finishing, ${kept} of ${count} answered`

    return (
      <Collapsible key={index} className="run-earlier">
        <CollapsibleTrigger className="btn btn-ghost btn-small run-toggle">
          Round {roundOf(run, index)}: {title}
        </CollapsibleTrigger>
        <CollapsiblePanel className="run-earlier-panel">
          {turn.change !== null && turn.written !== null && <p>{writtenLine(turn.change, turn.written, turn.before)}</p>}
          <Reply turn={turn} />
          <AnsweredQuestions turn={turn} next={next} />
          <Steps steps={turn.steps} isWorking={false} />
        </CollapsiblePanel>
      </Collapsible>
    )
  })
}

// One question: accept its recommended answer, pick another, or type one.
// Only accepting can lead to a write, and the button says which.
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
      {change?.kind === 'idea-status' ? (
        <Proposal change={change} isOpen={isOpen} label="Proposed for" />
      ) : (
        <p className="muted">
          Its recommended answer: {recommended}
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
      {change === null && choices.length > 0 && (
        <div className="run-actions" role="group" aria-label="Other answers">
          <span className="muted">Or:</span>
          {choices.map((choice, index) => (
            <Button key={index} className="btn btn-small" disabled={isPending} onClick={() => onAnswer({ kind: 'choice', choice: index })}>
              {choice}
            </Button>
          ))}
        </div>
      )}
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
          <Textarea className="textarea" rows={2} maxLength={ANSWER_LENGTH} value={text} onChange={event => setText(event.target.value)} />
        </Field>
        <Button type="submit" className="btn btn-small" disabled={isEmpty || isPending}>
          Send
        </Button>
      </form>
    </>
  )
}

// Why the last click started nothing. `anyway` sends it again with the
// user's yes to billing, which the server asks for before any turn.
type Trouble = { error: string; reason?: string; anyway?: { label: string; go: () => void } }

export function CheckRun({ project, idea }: { project: Project; idea: Idea }) {
  const { run: latest, isLoaded, error, problem: damaged, start, stop, retry, decline, answer, draft, reply } = useIdeaRun(project.slug, idea.id)
  // The Idea's latest run may be another skill's, such as a grooming, which
  // shows elsewhere; while it is unfinished, no Check can start.
  const run = latest?.skill === 'check' ? latest : null
  const other = latest !== null && run === null && latest.state !== 'finished' && latest.state !== 'declined' && latest.state !== 'stopped' ? latest : null
  const { data: harnesses } = useHarnesses()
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

  // Starts a turn. When the server first asks about billing, the user's
  // yes (`label`) sends it again.
  const attempt = (label: string, send: (isBillingAccepted: boolean) => Promise<Trouble | null>, isBillingAccepted = false): Promise<void> =>
    during(async () => {
      setTrouble(null)
      const problem = await send(isBillingAccepted)

      if (problem?.reason === 'off') {
        toast(problem.error)
        go(project.slug, 'settings')
      } else {
        setTrouble(problem === null ? null : { ...problem, ...(problem.reason === 'billing' ? { anyway: { label, go: () => void attempt(label, send, true) } } : {}) })
      }
    })

  const check = () =>
    attempt('Check anyway', async isBillingAccepted => {
      // A run that failed or was cut off is ended first: an Idea has one unfinished run.
      if (run !== null && (run.state === 'failed' || run.state === 'interrupted') && !(await stop(run))) {
        return null
      }

      return start(isBillingAccepted)
    })

  const tryAgain = (current: SkillRun) => attempt('Retry anyway', isBillingAccepted => retry(current, isBillingAccepted))

  const turn = run?.turns.at(-1)
  const canRetry = run?.state === 'interrupted' || run?.state === 'failed'
  const canCheck = isLoaded && other === null && run?.state !== 'working' && run?.state !== 'waiting'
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
        {canRetry && (
          <Button className="btn btn-small btn-primary" data-pending={isPending ? '' : undefined} disabled={isPending} onClick={() => tryAgain(run)}>
            Retry
          </Button>
        )}
        {canCheck && trouble?.reason !== 'billing' && (
          <Button className="btn btn-small" data-pending={isPending ? '' : undefined} disabled={isPending} onClick={check}>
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
        {other !== null ? (
          `This Idea has a ${other.skill === 'groom' ? 'grooming' : other.skill} run going, so it can't be checked until that ends.`
        ) : run === null ? (error ?? `Has your own ${harnesses?.map(one => one.name).join(' or ') ?? 'agent'} judge whether this status is right, from what is on GitHub.`) : statusLine(run, nameOf(harnesses, run.harness))}
      </p>
      {run === null && damaged !== null && <div className="notice">{damaged}</div>}
      {trouble !== null && (
        <div className="notice" role="alert">
          {trouble.error} {trouble.reason === 'not-ready' && <>See {settings}.</>}
          {trouble.anyway !== undefined && (
            <div className="run-actions">
              <Button className="btn btn-small" disabled={isPending} onClick={trouble.anyway.go}>
                {trouble.anyway.label}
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
          <EarlierRounds key={run.id} run={run} />
          {turn.error !== null && (
            <div className="notice">
              {turn.error.message} {turn.error.source === 'harness' && <>The model and sign-in are in {settings}.</>}
            </div>
          )}
          <Given turn={turn} asked={run.turns.at(-2)} />
          <Reply turn={turn} />
          {question !== undefined && (
            <div className="run-round" role="group" aria-label={questions.length === 1 ? 'Question' : `Round ${roundOf(run, run.turns.length - 1)}, ${questions.length} questions`}>
              {questions.length === 1 ? (
                <QuestionForm
                  key={`${run.id}/${run.turns.length}`}
                  question={question}
                  isOpen={turn.before.isOpen}
                  isPending={isPending}
                  onAnswer={given => attempt('Send anyway', isBillingAccepted => answer(run, [given], isBillingAccepted))}
                  onEnd={() => during(() => (question.change === null ? stop(run) : decline(run)))}
                />
              ) : (
                <RoundForm
                  key={`${run.id}/${run.turns.length}`}
                  agent={nameOf(harnesses, run.harness)}
                  questions={questions}
                  drafts={turn.drafts}
                  isOpen={turn.before.isOpen}
                  isPending={isPending}
                  onDraft={given => draft(run, given)}
                  onSubmit={(given, saved) =>
                    attempt('Send anyway', async isBillingAccepted => {
                      await saved

                      return answer(run, given, isBillingAccepted)
                    })
                  }
                  onReply={(text, given, saved) =>
                    attempt('Send anyway', async isBillingAccepted => {
                      await saved

                      return reply(run, text, given, isBillingAccepted)
                    })
                  }
                  onEnd={() => during(() => stop(run))}
                />
              )}
            </div>
          )}
          <Steps key={`${run.id}/${run.turns.length}`} steps={turn.steps} isWorking={run.state === 'working'} />
        </>
      )}
    </section>
  )
}
