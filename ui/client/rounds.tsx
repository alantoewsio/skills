// The widgets of a Round with several questions. Each question is a ui-sdk
// RadioGroup (one tab stop, the arrows pick), with the app's Field and
// Textarea for the user's own words. What the agent wrote is only ever shown
// as text.
import * as React from 'react'
import { Field, FieldLabel, FieldLegend, FieldSet } from '@ui-sdk/react/field'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Textarea } from '@ui-sdk/react/textarea'

import { Button } from './components.tsx'
import { ANSWER_LENGTH, isClosingStatus } from '../server/shared.ts'
import type { Answer, Drafts, IdeaStatus, Question, RunTurn, StatusChange } from '../server/types.ts'

const TYPING_PAUSE_MS = 500

const StatusBadge = ({ status }: { status: IdeaStatus | null }) =>
  status === null ? <span className="badge">no single status</span> : <span className={`badge status-${status}`}>{status}</span>

// Drawn from the same data the server builds the permission from, the
// Issue's closing or reopening included.
export const Proposal = ({ change, isOpen, label, id }: { change: StatusChange; isOpen: boolean; label: string; id?: string }) => {
  const closes = isClosingStatus(change.to)

  return (
    <p className="run-change" id={id}>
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

const inWords = (question: Question, answer: Answer): string =>
  answer.kind === 'accepted' ? question.recommended : answer.kind === 'choice' ? (question.choices[answer.choice] ?? '') : answer.text

// A Round that is over, read-only: each question with what the user gave it.
export function AnsweredQuestions({ turn, next }: { turn: RunTurn; next: RunTurn }) {
  const given = next.answers ?? turn.drafts

  return (
    <>
      <ol className="run-questions">
        {(turn.reply?.questions ?? []).map((question, index) => {
          const answer = given[index] ?? null

          return (
            <li key={index}>
              <strong>{question.text}</strong>
              {question.change?.kind === 'idea-status' && <Proposal change={question.change} isOpen={turn.before.isOpen} label="Proposed for" />}
              <p className="run-given">
                <span className="muted">{answer === null ? 'Not answered yet.' : answer.kind === 'accepted' ? 'You accepted:' : 'You answered:'}</span>{' '}
                {answer !== null && inWords(question, answer)}
              </p>
            </li>
          )
        })}
      </ol>
      {next.aside !== null && (
        <p className="run-given">
          <span className="muted">You replied without finishing:</span> {next.aside.text}
        </p>
      )}
    </>
  )
}

// What is picked for one question. The user's own words stay while they look
// at another choice, and count only while `own` is picked.
type Picked = { value: string | null; text: string }

const pickedOf = (draft: Answer | null | undefined): Picked =>
  draft === null || draft === undefined
    ? { value: null, text: '' }
    : draft.kind === 'text'
      ? { value: 'own', text: draft.text }
      : { value: draft.kind === 'accepted' ? 'accepted' : `choice-${draft.choice}`, text: '' }

const answerOf = ({ value, text }: Picked): Answer | null =>
  value === null || (value === 'own' && text.trim() === '')
    ? null
    : value === 'own'
      ? { kind: 'text', text: text.trim() }
      : value === 'accepted'
        ? { kind: 'accepted' }
        : { kind: 'choice', choice: Number(value.slice('choice-'.length)) }

function QuestionField({ question, number, isOpen, picked, onPick }: {
  question: Question
  number: number
  isOpen: boolean
  picked: Picked
  onPick: (picked: Picked) => void
}) {
  const id = React.useId()
  const { change } = question
  const options = [
    { value: 'accepted', label: question.recommended, note: change === null ? 'recommended' : 'recommended, makes this change' },
    ...question.choices.map((choice, index) => ({ value: `choice-${index}`, label: choice, note: null })),
    { value: 'own', label: 'In my own words', note: null },
  ]

  return (
    <FieldSet className="run-question">
      <FieldLegend id={`${id}-text`}>
        {number}. {question.text}
      </FieldLegend>
      {change?.kind === 'idea-status' && <Proposal id={`${id}-change`} change={change} isOpen={isOpen} label="Accepting this changes" />}
      <RadioGroup
        className="run-choices"
        aria-labelledby={`${id}-text`}
        aria-describedby={change === null ? undefined : `${id}-change`}
        value={picked.value}
        onValueChange={value => onPick({ ...picked, value })}
      >
        {options.map(({ value, label, note }) => (
          <label key={value} className="run-choice">
            <Radio value={value} className="radio">
              <RadioIndicator className="radio-dot" />
            </Radio>
            <span>
              {label} {note !== null && <span className="muted">({note})</span>}
            </span>
          </label>
        ))}
      </RadioGroup>
      {picked.value === 'own' && (
        <Field className="field">
          <FieldLabel className="field-label">Your answer to question {number}</FieldLabel>
          <Textarea className="textarea" rows={2} maxLength={ANSWER_LENGTH} value={picked.text} onChange={event => onPick({ value: 'own', text: event.target.value })} />
        </Field>
      )}
    </FieldSet>
  )
}

// A Round of several questions. Every answer is saved as it is given, and
// nothing goes to the agent before Submit or a reply without finishing.
export function RoundForm({ agent, questions, drafts, isOpen, isPending, onDraft, onSubmit, onReply, onEnd }: {
  // The harness's name, as the page shows it.
  agent: string
  questions: Question[]
  drafts: Drafts
  // Whether the Idea's Issue is open.
  isOpen: boolean
  isPending: boolean
  // Whether they were saved.
  onDraft: (answers: Drafts) => Promise<boolean>
  // `saved` settles once the answers on their way have been saved.
  onSubmit: (answers: Answer[], saved: Promise<unknown>) => void
  onReply: (text: string, answers: Drafts, saved: Promise<unknown>) => void
  onEnd: () => void
}) {
  const id = React.useId()
  const [picks, setPicks] = React.useState<Picked[]>(() => questions.map((_, index) => pickedOf(drafts[index])))
  const [text, setText] = React.useState('')
  const [isUnsaved, setUnsaved] = React.useState(false)
  const summary = React.useRef<HTMLDivElement>(null)
  // What is still to be saved, and the saves on their way, one at a time.
  const due = React.useRef<Drafts | null>(null)
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const saves = React.useRef<Promise<unknown>>(Promise.resolve())

  const answers = picks.map(answerOf)
  const missing = answers.filter(answer => answer === null).length
  // A Round holds one change at most.
  const writeAt = questions.findIndex(question => question.change?.kind === 'idea-status')
  const found = questions[writeAt]?.change ?? null
  const change = found?.kind === 'idea-status' ? found : null
  const willWrite = change !== null && answers[writeAt]?.kind === 'accepted'
  const wouldAccept = change !== null && answers[writeAt] === null

  const flush = (): Promise<unknown> => {
    const next = due.current

    clearTimeout(timer.current)
    due.current = null

    if (next !== null) {
      saves.current = saves.current.then(async () => setUnsaved(!(await onDraft(next))))
    }

    return saves.current
  }

  // Leaving the page saves what was typed last.
  const latestFlush = React.useRef(flush)

  latestFlush.current = flush
  React.useEffect(() => {
    const leave = () => void latestFlush.current()

    window.addEventListener('pagehide', leave)

    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  const pick = (next: Picked[], isTyping = false) => {
    setPicks(next)
    due.current = next.map(answerOf)
    clearTimeout(timer.current)

    if (isTyping) {
      timer.current = setTimeout(() => void latestFlush.current(), TYPING_PAUSE_MS)
    } else {
      void flush()
    }
  }

  const acceptAll = () => {
    pick(picks.map(one => (answerOf(one) === null ? { ...one, value: 'accepted' } : one)))
    // It reads out what Submit would now do, and Submit is the next stop.
    summary.current?.focus()
  }

  return (
    <>
      {questions.map((question, index) => (
        <QuestionField
          key={index}
          question={question}
          number={index + 1}
          isOpen={isOpen}
          picked={picks[index]!}
          onPick={next => pick(picks.map((one, at) => (at === index ? next : one)), next.value === 'own')}
        />
      ))}
      {missing > 0 && (
        <div className="run-actions">
          <Button className="btn btn-small" disabled={isPending} onClick={acceptAll}>
            Accept all
          </Button>
          <span className="muted small">
            Gives the recommended answer to the {missing === 1 ? 'question' : `${missing} questions`} you haven't answered
            {wouldAccept ? `, the change to #${change.idea} included` : ''}. Nothing is sent until you submit.
          </span>
        </div>
      )}
      <div className="run-summary" id={`${id}-summary`} ref={summary} tabIndex={-1} role="group" aria-labelledby={`${id}-summary`}>
        <p>
          {questions.length - missing} of {questions.length} answered.
          {missing === 0 && !willWrite && ' Submitting changes nothing on GitHub.'}
        </p>
        {willWrite && <Proposal change={change} isOpen={isOpen} label={`Submitting lets ${agent} change`} />}
      </div>
      {isUnsaved && (
        <p className="run-refused" role="alert">
          Your last answers couldn't be saved. They are lost if you leave this page before submitting.
        </p>
      )}
      <div className="run-actions">
        <Button className={`btn btn-small ${willWrite ? 'btn-approve' : 'btn-primary'}`} disabled={missing > 0 || isPending} onClick={() => onSubmit(answers as Answer[], flush())}>
          {willWrite ? `Submit and change #${change.idea}` : 'Submit'}
        </Button>
        <Button className="btn btn-small" disabled={isPending} onClick={onEnd}>
          End check
        </Button>
      </div>
      <form
        className="run-own"
        onSubmit={event => {
          event.preventDefault()

          if (text.trim() !== '' && !isPending) {
            onReply(text, answers, flush())
          }
        }}
      >
        <Field className="field">
          <FieldLabel className="field-label">Or say something first (your answers are kept, and nothing is written)</FieldLabel>
          <Textarea className="textarea" rows={2} maxLength={ANSWER_LENGTH} value={text} onChange={event => setText(event.target.value)} />
        </Field>
        <Button type="submit" className="btn btn-small" disabled={text.trim() === '' || isPending}>
          Reply without finishing
        </Button>
      </form>
    </>
  )
}
