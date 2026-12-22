// A groom run's Rounds in the flyout: the open Round as compact question
// rows that open in place, and each submitted Round as one read-only line.
// Each widget follows its Interaction spec on Idea #8 (Question card).
import * as React from 'react'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Textarea } from '@ui-sdk/react/textarea'

import { Button, DiffView, Markdown } from './components.tsx'
import { answerOf, answerText, draftOf, editDiff, givenOf, isAnswered, NOTHING, plain, roundLine } from './grooming.ts'
import type { Given, Round } from './grooming.ts'
import { ANSWER_LENGTH } from '../server/shared.ts'
import type { Answer, DocEdit, Drafts, Question } from '../server/types.ts'

// How long typing pauses before the answers so far are saved.
const TYPING_PAUSE_MS = 500

// The key a question goes by: its id, or its place for a skill without ids.
const keyOf = (question: Question, at: number): string => question.id ?? `${at + 1}`

function AcceptBox({ question, at, given, isDisabled, onChange }: { question: Question; at: number; given: Given; isDisabled: boolean; onChange: (accepted: boolean) => void }) {
  return (
    <Checkbox
      className="qaccept"
      aria-label={`Accept ${keyOf(question, at)}`}
      checked={given.accepted}
      disabled={isDisabled}
      onCheckedChange={next => onChange(next === true)}
    >
      <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
    </Checkbox>
  )
}

// The edit a question proposes, if it proposes one.
const editOf = (question: Question): DocEdit | null => (question.change?.kind === 'doc-edit' ? question.change : null)

// A proposed glossary or ADR edit, drawn from the change itself: what
// accepting it writes is exactly this.
function EditDiff({ edit }: { edit: DocEdit }) {
  const file = editDiff(edit)

  return (
    <div className="qcard-edit">
      <div className="qcard-edit-head">
        <span className="muted">Accepting this writes to</span> <code>{edit.path}</code>{' '}
        <span className="tree-stat">
          <span className="add">+{file.additions}</span> <span className="del">−{file.deletions}</span>
        </span>
      </div>
      <DiffView file={file} mode="unified" comments={[]} label={`Edit of ${edit.path}`} />
    </div>
  )
}

// The one line under a row's text: the recommendation, or what the user gave.
const givenLine = (question: Question, given: Given): { mark: string; text: string } =>
  given.accepted ? { mark: '✓', text: plain(question.recommended) } : given.text.trim() !== '' ? { mark: '✎', text: `You: ${plain(given.text)}` } : { mark: '➡️', text: plain(question.recommended) }

function QuestionRow({ question, at, given, isDisabled, onAccept, onOpen }: {
  question: Question
  at: number
  given: Given
  isDisabled: boolean
  onAccept: (accepted: boolean) => void
  onOpen: () => void
}) {
  const id = keyOf(question, at)
  const line = givenLine(question, given)
  const edit = editOf(question)

  return (
    <li className={`qrow ${isAnswered(given) ? 'is-answered' : ''}`}>
      <AcceptBox question={question} at={at} given={given} isDisabled={isDisabled} onChange={onAccept} />
      <button type="button" className="qrow-open" data-row={id} aria-expanded="false" onClick={onOpen}>
        <span className="qrow-line">
          <span className="qid">{id}</span> <span className="qrow-title">{question.title ?? plain(question.text)}</span>
        </span>
        <span className="qrow-body">{plain(question.text)}</span>
        {edit !== null && <span className="qrow-edit">Edits {edit.path}</span>}
        <span className="qrow-rec">
          <span aria-hidden="true">{line.mark}</span> {line.text}
        </span>
      </button>
    </li>
  )
}

function QuestionCard({ question, at, given, isDisabled, onChange, onClose }: {
  question: Question
  at: number
  given: Given
  isDisabled: boolean
  onChange: (given: Given) => void
  onClose: () => void
}) {
  const id = keyOf(question, at)
  const edit = editOf(question)
  const field = React.useRef<HTMLTextAreaElement>(null)
  const wasAccepted = React.useRef(given.accepted)

  // Unticking accept puts focus in the answer it brings back.
  React.useEffect(() => {
    if (wasAccepted.current && !given.accepted) {
      field.current?.focus()
    }

    wasAccepted.current = given.accepted
  }, [given.accepted])

  // The accept box sits in the header row, and a click on it never closes.
  const closeFromHead = (event: React.MouseEvent) => {
    if (!(event.target as Element).closest('.qaccept')) {
      onClose()
    }
  }

  return (
    <li className="qcard">
      <div className="qcard-head" data-testid={`qcard-head-${id}`} onClick={closeFromHead}>
        <AcceptBox question={question} at={at} given={given} isDisabled={isDisabled} onChange={accepted => onChange({ ...given, accepted })} />
        <span className="qid">{id}</span>
        <button type="button" className="qcard-title" aria-expanded="true">
          {question.title ?? plain(question.text)}
        </button>
      </div>
      {/* A click on the description closes it, but not one on a link in it. */}
      <div className="qcard-text" onClick={event => !(event.target as Element).closest('a') && onClose()}>
        <Markdown text={question.text} />
      </div>
      {edit !== null && <EditDiff edit={edit} />}
      <div className="qcard-rec">
        <span className="muted">Recommended:</span> <Markdown className="md-inline" text={question.recommended} />
      </div>
      {question.choices.length > 0 && (
        <div className="qcard-chips" role="group" aria-label={`Other answers to ${id}`}>
          {question.choices.map(choice => (
            <Button key={choice} className="btn btn-small chip" disabled={isDisabled} onClick={() => onChange({ accepted: false, text: choice })}>
              {choice}
            </Button>
          ))}
        </div>
      )}
      <Textarea
        ref={field}
        className="textarea qcard-answer"
        aria-label={`Your answer to ${id}`}
        placeholder="Your own answer"
        rows={2}
        maxLength={ANSWER_LENGTH}
        value={given.text}
        hidden={given.accepted}
        disabled={isDisabled || given.accepted}
        onChange={event => onChange({ ...given, text: event.target.value })}
      />
      <div className="qcard-foot">
        <Button className="btn btn-small" aria-label={`Close ${id}`} onClick={onClose}>
          Close
        </Button>
      </div>
    </li>
  )
}

// The open Round: a row per question, one open at a time, and Submit. The
// answers so far are saved as the user goes; Submit waits for that save.
export function OpenRound({ round, isPending, onDraft, onSubmit }: {
  round: Round
  isPending: boolean
  // Whether it is settled: saved, or no longer wanted.
  onDraft: (drafts: Drafts) => Promise<boolean>
  onSubmit: (answers: Answer[], saved: Promise<unknown>) => void
}) {
  const { questions, turn } = round
  const [given, setGiven] = React.useState<Given[]>(() => questions.map((question, at) => givenOf(turn.drafts[at] ?? null, question)))
  const [openAt, setOpenAt] = React.useState<number | null>(null)
  const list = React.useRef<HTMLOListElement>(null)
  const toFocus = React.useRef<string | null>(null)
  const saved = React.useRef<Promise<unknown>>(Promise.resolve())
  const isFirst = React.useRef(true)

  React.useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false

      return
    }

    const timer = setTimeout(() => {
      saved.current = saved.current.then(() => onDraft(given.map(draftOf)))
    }, TYPING_PAUSE_MS)

    return () => clearTimeout(timer)
  }, [given])

  // Closing a question puts focus back on its row.
  React.useEffect(() => {
    if (toFocus.current !== null) {
      list.current?.querySelector<HTMLElement>(`[data-row="${toFocus.current}"]`)?.focus()
      toFocus.current = null
    }
  }, [openAt])

  const change = (at: number, next: Given) => setGiven(all => all.map((one, index) => (index === at ? next : one)))
  const close = (at: number) => {
    toFocus.current = keyOf(questions[at]!, at)
    setOpenAt(null)
  }
  const answers = given.map(answerOf)
  const unanswered = answers.filter(answer => answer === null).length

  return (
    <div className="qround" role="group" aria-label={`Round ${round.n}, ${questions.length} questions`}>
      <ol className="qrows" ref={list}>
        {questions.map((question, at) =>
          openAt === at ? (
            <QuestionCard key={keyOf(question, at)} question={question} at={at} given={given[at] ?? NOTHING} isDisabled={isPending} onChange={next => change(at, next)} onClose={() => close(at)} />
          ) : (
            <QuestionRow
              key={keyOf(question, at)}
              question={question}
              at={at}
              given={given[at] ?? NOTHING}
              isDisabled={isPending}
              onAccept={accepted => change(at, { ...(given[at] ?? NOTHING), accepted })}
              onOpen={() => setOpenAt(at)}
            />
          ),
        )}
      </ol>
      <div className="qsubmit">
        <Button
          className="btn btn-primary"
          data-pending={isPending ? '' : undefined}
          disabled={isPending || unanswered > 0}
          onClick={() => {
            const sent = saved.current

            // A save still waiting for the pause goes first.
            saved.current = sent.then(() => onDraft(given.map(draftOf)))
            onSubmit(answers as Answer[], saved.current)
          }}
        >
          Submit
        </Button>
        {unanswered > 0 && <span className="muted small">{unanswered} unanswered</span>}
      </div>
    </div>
  )
}

// A submitted Round: one line that expands, read-only, to what was sent.
export function PastRound({ round }: { round: Round }) {
  const line = roundLine(round)

  return (
    <Collapsible className="qpast">
      <CollapsibleTrigger className="btn btn-ghost btn-small qpast-line">{line}</CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="qpast-list" aria-label={`Round ${round.n} as sent`}>
          {round.questions.map((question, at) => {
            const answer = round.sent?.[at]

            return (
              <li key={keyOf(question, at)}>
                <span className="qid">{keyOf(question, at)}</span> <strong>{question.title ?? plain(question.text)}</strong>
                <div className="qpast-answer">
                  <span aria-hidden="true">{answer?.kind === 'accepted' ? '✓ ' : '✎ '}</span>
                  <span>{answerText(answer, question)}</span>
                </div>
              </li>
            )
          })}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  )
}
