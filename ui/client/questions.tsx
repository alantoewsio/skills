// A groom run's Rounds in the flyout: the open Round as compact question
// rows that open in place, and each submitted Round as one read-only line.
// Each widget follows its Interaction spec on Idea #8 (Question card, Bulk
// accept toggle, Submit bar, Agent indicator). Lookups revise the open Round
// while it is answered: a question they revise or add is marked, one they
// withdraw stays greyed.
import * as React from 'react'
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@ui-sdk/react/alert-dialog'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'

import { ActionBar, Button, DiffView, Markdown } from './components.tsx'
import { Composer } from './composer.tsx'
import { answerOf, answerText, draftOf, editDiff, givenOf, isAnswered, NOTHING, plain, roundLine, runningLookups } from './grooming.ts'
import type { Given, Round } from './grooming.ts'
import { ANSWER_LENGTH } from '../server/shared.ts'
import type { Answer, DocEdit, Drafts, Lookup, Question } from '../server/types.ts'

// How long typing pauses before the answers so far are saved.
const TYPING_PAUSE_MS = 500

// The key a question goes by: its id, or its place for a skill without ids.
const keyOf = (question: Question, at: number): string => question.id ?? `${at + 1}`

// The accept box, or, once the answer field holds the user's own words, an
// orange pencil in its place. The pencil accepts the recommendation, keeping
// those words hidden as a draft, and hands focus to the check it turns into.
function AcceptBox({ question, at, given, isDisabled, onChange }: { question: Question; at: number; given: Given; isDisabled: boolean; onChange: (accepted: boolean) => void }) {
  const id = keyOf(question, at)
  const slot = React.useRef<HTMLSpanElement>(null)
  const isPressed = React.useRef(false)
  const isOwnWords = !given.accepted && given.text.trim() !== ''

  React.useEffect(() => {
    if (isPressed.current && given.accepted) {
      slot.current?.querySelector<HTMLElement>('[role="checkbox"]')?.focus()
    }

    isPressed.current = false
  }, [given.accepted])

  return (
    <span className="qaccept-slot" ref={slot}>
      {isOwnWords ? (
        <Button
          className="qaccept qpencil"
          aria-label={`Answered ${id} in your own words. Accept the recommendation instead`}
          disabled={isDisabled}
          onClick={() => {
            isPressed.current = true
            onChange(true)
          }}
        >
          <span aria-hidden="true">✎</span>
        </Button>
      ) : (
        <Checkbox className="qaccept" aria-label={`Accept ${id}`} checked={given.accepted} disabled={isDisabled} onCheckedChange={next => onChange(next === true)}>
          <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
        </Checkbox>
      )}
    </span>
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

// What a Lookup did to a question.
function MarkBadge({ question }: { question: Question }) {
  return question.mark === undefined ? null : <span className={`badge badge-${question.mark}`}>{question.mark}</span>
}

// The question as it was worded before a Lookup revised it: collapsed, and
// disabled when opened, there only to be read.
function EarlierWording({ question, id }: { question: Question; id: string }) {
  const earlier = question.earlier ?? []

  if (earlier.length === 0) {
    return null
  }

  return (
    <Collapsible className="qearlier">
      <CollapsibleTrigger className="btn btn-ghost btn-small qearlier-toggle">Earlier wording</CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="qearlier-body" role="group" aria-label={`Earlier wording of ${id}`} aria-disabled="true">
          {earlier.map((wording, at) => (
            <div key={at} className="qearlier-one">
              {wording.title !== undefined && <strong>{wording.title}</strong>}
              <Markdown text={wording.text} />
              <div className="small">
                <span className="muted">Recommended:</span> <Markdown className="md-inline" text={wording.recommended} />
              </div>
            </div>
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

// A question a Lookup withdrew: greyed, with nothing to answer, never sent.
function WithdrawnRow({ question, at }: { question: Question; at: number }) {
  return (
    <li className="qrow is-withdrawn" aria-disabled="true">
      <span className="qrow-open">
        <span className="qrow-line">
          <span className="qid">{question.id ?? `${at + 1}`}</span> <span className="qrow-title">{question.title ?? plain(question.text)}</span>
          <span className="badge">withdrawn</span>
        </span>
        <span className="qrow-body">{plain(question.text)}</span>
      </span>
    </li>
  )
}

const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const some = (count: number, what: string): string => `${count} ${what}${count === 1 ? '' : 's'}`

// The agents still at work: an animated icon, a label and a live time each.
// Hidden when none runs, unless `idle` says what to show then (Build says
// "Idle"). Only the count is a live region.
export function AgentIndicator({ agents, idle }: { agents: readonly Pick<Lookup, 'id' | 'label' | 'startedAt'>[]; idle?: string }) {
  const [now, setNow] = React.useState(() => Date.now())

  React.useEffect(() => {
    if (agents.length === 0) {
      return
    }

    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [agents.length])

  if (agents.length === 0) {
    return idle === undefined ? null : <div className="agents agents-idle muted">{idle}</div>
  }

  return (
    <div className="agents">
      <span className="agents-count" aria-live="polite">
        {some(agents.length, 'agent')} running
      </span>
      <ul className="agents-list" aria-label="Running agents">
        {agents.map(agent => (
          <li key={agent.id}>
            <span className="pulse" aria-hidden="true" /> <span>{agent.label}</span> <span className="muted small">{clock(now - Date.parse(agent.startedAt))}</span>
          </li>
        ))}
      </ul>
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
          <MarkBadge question={question} />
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

// The open question is answered: what it was given, and whether focus was
// in its card, which closes, so focus has to go somewhere new.
type MoveOn = (given: Given, isFocusLost: boolean) => void

function QuestionCard({ question, at, given, isDisabled, onChange, onMoveOn, onClose }: {
  question: Question
  at: number
  given: Given
  isDisabled: boolean
  onChange: (given: Given) => void
  onMoveOn: MoveOn
  onClose: () => void
}) {
  const id = keyOf(question, at)
  const edit = editOf(question)
  const card = React.useRef<HTMLLIElement>(null)
  const field = React.useRef<HTMLDivElement>(null)
  const wasAccepted = React.useRef(given.accepted)
  // How many chips were clicked: each puts focus in the answer it fills.
  const [chips, setChips] = React.useState(0)

  // Unticking accept puts focus in the answer it brings back, and so does a
  // chip, with the caret after the text it filled in.
  React.useEffect(() => {
    if (wasAccepted.current && !given.accepted) {
      field.current?.focus()
    }

    wasAccepted.current = given.accepted
  }, [given.accepted])

  React.useEffect(() => {
    const box = field.current

    if (chips > 0 && box !== null) {
      box.focus()
      const range = document.createRange()

      range.selectNodeContents(box)
      range.collapse(false)
      document.getSelection()?.removeAllRanges()
      document.getSelection()?.addRange(range)
    }
  }, [chips])

  // Focus leaving the answer with text in it answers the question. Its own
  // attachment controls, the chips and the accept box stay with it, and so
  // does another question's row, which the user is going to themselves.
  const leaveField = (event: React.FocusEvent) => {
    const to = event.relatedTarget as Element | null

    if (isDisabled || given.accepted || given.text.trim() === '' || event.currentTarget.contains(to)) {
      return
    }

    if (to?.closest('.qcard-chips, .qaccept') && card.current?.contains(to)) {
      return
    }

    if (to?.closest('.qrow')) {
      return
    }

    onMoveOn(given, to === null || card.current?.contains(to) === true)
  }

  // The accept box sits in the header row, and a click on it never closes.
  const closeFromHead = (event: React.MouseEvent) => {
    if (!(event.target as Element).closest('.qaccept')) {
      onClose()
    }
  }

  return (
    <li className="qcard" ref={card}>
      <div className="qcard-head" data-testid={`qcard-head-${id}`} onClick={closeFromHead}>
        <AcceptBox question={question} at={at} given={given} isDisabled={isDisabled} onChange={accepted => (accepted ? onMoveOn({ ...given, accepted }, true) : onChange({ ...given, accepted }))} />
        <span className="qid">{id}</span>
        <button type="button" className="qcard-title" aria-expanded="true">
          {question.title ?? plain(question.text)}
        </button>
        <MarkBadge question={question} />
      </div>
      {/* A click on the description closes it, but not one on a link in it. */}
      <div className="qcard-text" onClick={event => !(event.target as Element).closest('a') && onClose()}>
        <Markdown text={question.text} />
      </div>
      {edit !== null && <EditDiff edit={edit} />}
      <div className="qcard-rec">
        <span className="muted">Recommended:</span> <Markdown className="md-inline" text={question.recommended} />
      </div>
      <EarlierWording question={question} id={id} />
      {question.choices.length > 0 && (
        <div className="qcard-chips" role="group" aria-label={`Other answers to ${id}`}>
          {question.choices.map(choice => (
            <Button
              key={choice}
              className="btn btn-small chip"
              disabled={isDisabled}
              onClick={() => {
                onChange({ ...given, accepted: false, text: choice })
                setChips(count => count + 1)
              }}
            >
              <Markdown isInline text={choice} />
            </Button>
          ))}
        </div>
      )}
      {/* Laid out as if it weren't there: it only hears focus leave the field. */}
      <div className="qcard-answer-at" onBlur={leaveField}>
        <Composer
          ref={field}
          className="qcard-answer"
          label={`Your answer to ${id}`}
          placeholder="Your own answer"
          maxLength={ANSWER_LENGTH}
          value={given.text}
          isHidden={given.accepted}
          isDisabled={isDisabled || given.accepted}
          onChange={text => onChange({ ...given, text })}
          attachments={given.attachments ?? []}
          onAttachmentsChange={attachments => onChange({ ...given, attachments })}
        />
      </div>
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
export function OpenRound({ round, isPending, onGiven, onDraft, onSubmit }: {
  round: Round
  isPending: boolean
  // The drafts as they are now, before the typing pause saves them.
  onGiven?: (drafts: Drafts) => void
  // Whether it is settled: saved, or no longer wanted.
  onDraft: (drafts: Drafts) => Promise<boolean>
  onSubmit: (answers: Answer[], saved: Promise<unknown>) => void
}) {
  const { questions, turn } = round
  const [given, setGiven] = React.useState<Given[]>(() => questions.map((question, at) => givenOf(turn.drafts[at] ?? null, question)))
  const [openAt, setOpenAt] = React.useState<number | null>(null)
  const list = React.useRef<HTMLOListElement>(null)
  const toFocus = React.useRef<string | null>(null)
  // Where focus goes once the Round has moved on, if it has nowhere to be.
  const toFocusNext = React.useRef<'answer' | 'submit' | null>(null)
  const submitAt = React.useRef<HTMLDivElement>(null)
  const saved = React.useRef<Promise<unknown>>(Promise.resolve())
  const isFirst = React.useRef(true)

  React.useEffect(() => {
    onGiven?.(given.map(draftOf))
  }, [given])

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

    if (toFocusNext.current === 'answer') {
      list.current?.querySelector<HTMLElement>('.qcard [role="textbox"]')?.focus()
    } else if (toFocusNext.current === 'submit') {
      submitAt.current?.querySelector<HTMLElement>('.btn-primary')?.focus()
    }

    toFocusNext.current = null
  }, [openAt])

  // The questions "Accept remaining recommendations" ticked, while it can
  // still undo them: until the user changes one of them.
  const [bulk, setBulk] = React.useState<number[] | null>(null)
  const [isAsking, setAsking] = React.useState(false)
  const isSending = React.useRef(false)
  // Each question by its key and how often it was revised. When a Lookup
  // changes the Round, what the user gave a question it left alone stays as
  // it is here; a revised or new one takes what the server kept for it.
  const versions = questions.map((question, at) => `${keyOf(question, at)}#${question.earlier?.length ?? 0}`)
  const [seen, setSeen] = React.useState(versions)

  if (String(versions) !== String(seen)) {
    const open = openAt === null ? null : seen[openAt]

    setSeen(versions)
    // The undo is by place, and the places have moved.
    setBulk(null)
    setGiven(versions.map((version, at) => (seen.includes(version) ? given[seen.indexOf(version)] : undefined) ?? givenOf(turn.drafts[at] ?? null, questions[at]!)))
    setOpenAt(open === null || open === undefined || !versions.includes(open) ? null : versions.indexOf(open))
  }

  const change = (at: number, next: Given) => {
    if (bulk?.includes(at)) {
      setBulk(null)
    }

    setGiven(all => all.map((one, index) => (index === at ? next : one)))
  }
  // Answering the open question closes it and opens the next unanswered one
  // after it, wrapping round, or none with every question answered. Focus
  // follows when the card it was in is gone.
  const moveOn = (at: number, next: Given, isFocusLost: boolean) => {
    const all = given.map((one, index) => (index === at ? next : one))
    const after = [...all.keys()].map(step => (at + 1 + step) % all.length).find(index => !isAnswered(all[index]!))

    change(at, next)
    toFocusNext.current = isFocusLost ? (after === undefined ? 'submit' : 'answer') : null
    setOpenAt(after ?? null)
  }
  const close = (at: number) => {
    toFocus.current = keyOf(questions[at]!, at)
    setOpenAt(null)
  }
  const open = given.flatMap((one, at) => (isAnswered(one) ? [] : [at]))
  // A question that edits a doc or moves the Idea's status is accepted one
  // by one (story 64): neither the bulk toggle nor the Submit prompt ticks it.
  const toChange = open.filter(at => questions[at]?.change != null)
  const bulkable = open.filter(at => !toChange.includes(at))
  const toggleBulk = () => {
    const ticks = bulk ?? bulkable

    setGiven(all => all.map((one, at) => (ticks.includes(at) ? { ...one, accepted: bulk === null } : one)))
    setBulk(bulk === null ? bulkable : null)
  }
  const send = (all: Given[]) => {
    const sent = saved.current

    // A save still waiting for the pause goes first.
    saved.current = sent.then(() => onDraft(all.map(draftOf)))
    onSubmit(all.map(answerOf) as Answer[], saved.current)
  }
  // Go back, or Escape, puts focus on the accept box of the first question
  // the prompt was about.
  const first = toChange[0] ?? open[0] ?? 0
  const backTo = () => (isSending.current ? null : list.current?.querySelector<HTMLElement>(`[role="checkbox"][aria-label="Accept ${keyOf(questions[first]!, first)}"]`))
  const running = runningLookups(turn)

  return (
    <div className="qround" role="group" aria-label={`Round ${round.n}, ${questions.length} questions`}>
      <ol className="qrows" ref={list}>
        {questions.map((question, at) =>
          openAt === at ? (
            <QuestionCard
              key={keyOf(question, at)}
              question={question}
              at={at}
              given={given[at] ?? NOTHING}
              isDisabled={isPending}
              onChange={next => change(at, next)}
              onMoveOn={(next, isFocusLost) => moveOn(at, next, isFocusLost)}
              onClose={() => close(at)}
            />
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
        {(turn.withdrawn ?? []).map((question, at) => (
          <WithdrawnRow key={`withdrawn-${keyOf(question, at)}`} question={question} at={at} />
        ))}
      </ol>
      <AgentIndicator agents={running} />
      <ActionBar>
        <div className="qsubmit" ref={submitAt}>
          <div className="qsubmit-row">
            <Button className="btn" disabled={isPending || (bulk === null && bulkable.length === 0)} onClick={toggleBulk}>
              {bulk === null ? 'Accept remaining recommendations' : 'Undo accept remaining'}
            </Button>
            <Button
              className="btn btn-primary"
              data-pending={isPending ? '' : undefined}
              disabled={isPending || running.length > 0}
              onClick={() => {
                if (open.length > 0) {
                  isSending.current = false
                  setAsking(true)
                } else {
                  send(given)
                }
              }}
            >
              Submit
            </Button>
          </div>
          <span className="muted small" aria-live="polite">
            {running.length > 0 ? `Waiting for ${some(running.length, 'Lookup')}` : open.length > 0 ? `${open.length} unanswered` : ''}
          </span>
        </div>
      </ActionBar>
      <AlertDialog
        open={isAsking}
        onOpenChange={(isOpen, details) => {
          if (!isOpen && details.returnValue === 'confirm' && toChange.length === 0) {
            const all = given.map(one => (isAnswered(one) ? one : { ...one, accepted: true }))

            isSending.current = true
            setBulk(null)
            setGiven(all)
            send(all)
          }

          setAsking(isOpen)
        }}
      >
        <AlertDialogBackdrop className="backdrop" />
        <AlertDialogContent className="dialog" finalFocus={backTo}>
          {toChange.length > 0 ? (
            <>
              <AlertDialogTitle className="dialog-title">Answer {toChange.map(at => keyOf(questions[at]!, at)).join(', ')} first</AlertDialogTitle>
              <AlertDialogDescription>
                {toChange.length === 1 ? 'It proposes' : 'They propose'} a change to a doc or the Idea's status, which is accepted one by one, never with the rest.
              </AlertDialogDescription>
              <div className="dialog-actions">
                <AlertDialogClose className="btn">Go back</AlertDialogClose>
              </div>
            </>
          ) : (
            <>
              <AlertDialogTitle className="dialog-title">
                Accept the recommendation for the {open.length} unanswered {open.length === 1 ? 'question' : 'questions'}?
              </AlertDialogTitle>
              <AlertDialogDescription>{open.map(at => keyOf(questions[at]!, at)).join(', ')}</AlertDialogDescription>
              <div className="dialog-actions">
                <AlertDialogClose className="btn">Go back</AlertDialogClose>
                <AlertDialogClose className="btn btn-primary" value="confirm">
                  Accept and send
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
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
