// The Tickets stage of the grooming flyout (Stage panels Interaction spec,
// on Idea #8): the board of proposed tickets by dependency wave, each card a
// disclosure that opens to its body, with Approve and Revise, then the
// tickets once created. Everything comes from the run's data: the server
// worked out the waves, and the page never parses the agent's Markdown.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Textarea } from '@ui-sdk/react/textarea'

import { ActionBar, Button, Markdown } from './components.tsx'
import { DiagramFrame, fixingFor } from './diagram.tsx'
import { Docs } from './docs-landing.tsx'
import { DroppedModel, hasMappedFor, mappingFor } from './mapping.tsx'
import { ANSWER_LENGTH, boardOf } from '../server/shared.ts'
import type { DocsLanding, ProposedTicket, SkillRun, Written } from '../server/types.ts'

// Where the Tickets stage stands, worked out from the run.
export type TicketsState =
  | { kind: 'mapping' }
  | { kind: 'proposing' }
  | { kind: 'board'; tickets: ProposedTicket[]; isRevising: boolean }
  | { kind: 'creating'; tickets: ProposedTicket[] }
  | { kind: 'created'; tickets: ProposedTicket[]; written: Written | null; docs: DocsLanding | null }

export const ticketsState = (run: SkillRun): TicketsState | null => {
  const board = boardOf(run)
  const last = run.turns.at(-1)
  const isWorking = run.state === 'working'

  // Mapping the architecture before the visual tickets.
  if (mappingFor(run) === 'tickets') {
    return { kind: 'mapping' }
  }

  if (board === null) {
    return isWorking && last?.step === 'tickets' ? { kind: 'proposing' } : null
  }

  const published = run.turns.slice(board.at + 1).findLast(turn => turn.step === 'create-tickets' && turn.change !== null)

  if (published !== undefined && published.endedAt === null) {
    return isWorking ? { kind: 'creating', tickets: board.tickets } : { kind: 'board', tickets: board.tickets, isRevising: false }
  }

  if (published !== undefined && published.error === null && published.reply !== null) {
    return { kind: 'created', tickets: board.tickets, written: published.written, docs: published.docs ?? null }
  }

  return isWorking && last?.step === 'tickets'
    ? { kind: 'proposing' }
    : { kind: 'board', tickets: board.tickets, isRevising: isWorking && last !== undefined && (last.aside !== null || fixingFor(run) === 'tickets') }
}

// Whether the run has reached the Tickets stage.
export const hasTickets = (run: SkillRun): boolean => ticketsState(run) !== null || (run.turns.some(turn => turn.step !== undefined && turn.step.endsWith('tickets')) || hasMappedFor(run, 'tickets'))

// Whether a turn of the Tickets stage is working.
export const isTicketsBusy = (run: SkillRun): boolean => {
  const state = ticketsState(run)

  return state?.kind === 'mapping' || state?.kind === 'proposing' || state?.kind === 'creating' || (state?.kind === 'board' && state.isRevising)
}

function TicketCard({ ticket }: { ticket: ProposedTicket }) {
  return (
    <Collapsible className="ticket">
      <CollapsibleTrigger className="ticket-trigger">
        <span className="num">{ticket.key}</span> {ticket.title}
      </CollapsibleTrigger>
      <CollapsiblePanel className="ticket-body">
        {ticket.blockedBy.length > 0 && <p className="muted small">Blocked by {ticket.blockedBy.join(', ')}</p>}
        <Markdown text={ticket.body} />
      </CollapsiblePanel>
    </Collapsible>
  )
}

function Board({ tickets }: { tickets: readonly ProposedTicket[] }) {
  const waves = [...new Set(tickets.map(ticket => ticket.wave))].sort((one, other) => one - other)

  return (
    <div className="waves">
      {waves.map(wave => (
        <div key={wave} className="wave" role="group" aria-labelledby={`wave-${wave}`}>
          <h4 className="wave-head" id={`wave-${wave}`}>
            Wave {wave}
          </h4>
          {tickets.filter(ticket => ticket.wave === wave).map(ticket => (
            <TicketCard key={ticket.key} ticket={ticket} />
          ))}
        </div>
      ))}
    </div>
  )
}

// What GitHub showed once the turn that created them ended.
// A groom run is always about an Idea (`idea` is null only for a project-level run).
const writtenLine = (idea: SkillRun['idea'], written: Written | null): string =>
  written === null
    ? 'GitHub was not read after the tickets were created.'
    : written.idea === null
      ? `GitHub couldn't be read: ${written.error}`
      : `#${idea} is now ${written.idea.statuses.join(' and ') || 'without a status'}, linking ${written.idea.linked.map(n => `#${n}`).join(', ') || 'nothing'}.${written.isAsAccepted ? '' : ' That is not has-tickets yet: check the Side chat.'}`

// Revise: what to change goes to the grooming conversation, as a Side chat
// message would, and the agent answers with the revised board.
export function Revise({ isPending, onSend, onClose }: { isPending: boolean; onSend: (text: string) => void; onClose: () => void }) {
  const [text, setText] = React.useState('')
  const field = React.useRef<HTMLTextAreaElement>(null)

  React.useEffect(() => {
    field.current?.focus()
  }, [])

  return (
    <form
      className="run-own"
      onSubmit={event => {
        event.preventDefault()

        if (text.trim() !== '' && !isPending) {
          onSend(text.trim())
        }
      }}
    >
      <Field className="field">
        <FieldLabel className="field-label">What to change</FieldLabel>
        <Textarea ref={field} className="textarea" rows={2} maxLength={ANSWER_LENGTH} value={text} onChange={event => setText(event.target.value)} />
      </Field>
      <div className="stage-actions">
        <Button type="submit" className="btn btn-small btn-primary" disabled={text.trim() === '' || isPending}>
          Send
        </Button>
        <Button className="btn btn-small" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function TicketsPanel({ run, who, isPending, onApprove, onRevise, onRetryMerge }: {
  run: SkillRun
  who: string
  isPending: boolean
  onApprove: () => void
  onRevise: (text: string) => void
  onRetryMerge: () => void
}) {
  const state = ticketsState(run)
  const [isRevising, setRevising] = React.useState(false)

  if (state === null) {
    return <p className="muted">Break into tickets, on the Shared understanding, proposes the tickets here.</p>
  }

  const line =
    state.kind === 'mapping'
      ? `${who} is mapping the architecture for the visual tickets.`
      : state.kind === 'proposing'
      ? `${who} is breaking the work into tickets.`
      : state.kind === 'creating'
        ? `${who} is creating the tickets.`
        : state.kind === 'board' && state.isRevising
          ? fixingFor(run) === 'tickets'
            ? `${who} is fixing the diagram.`
            : `${who} is revising the tickets.`
          : null
  const canAct = state.kind === 'board' && !state.isRevising && run.state === 'waiting'

  return (
    <div className="stage stage-tickets">
      <h3>Tickets {state.kind === 'created' && <span className="badge sync-ok">created</span>}</h3>
      {line !== null && (
        <p className="muted loading" role="status">
          {line}
        </p>
      )}
      <DroppedModel run={run} step="tickets" />
      {state.kind !== 'proposing' && state.kind !== 'mapping' && <DiagramFrame run={run} view="board" />}
      {state.kind !== 'proposing' && state.kind !== 'mapping' && <Board tickets={state.tickets} />}
      {state.kind === 'created' && <p className="small">{writtenLine(run.idea, state.written)}</p>}
      {/* Created with no spec that landed them: the tickets land the grooming's edits. */}
      {state.kind === 'created' && state.docs !== null && (
        <Docs published="tickets" docs={state.docs} isAsAccepted={state.written?.isAsAccepted === true} isPending={isPending} onRetryMerge={onRetryMerge} />
      )}
      {canAct && (
        <ActionBar>
          {isRevising ? (
            <Revise
              isPending={isPending}
              onClose={() => setRevising(false)}
              onSend={text => {
                setRevising(false)
                onRevise(text)
              }}
            />
          ) : (
            <div className="stage-actions">
              <Button className="btn btn-small btn-primary" disabled={isPending} onClick={onApprove}>
                Approve and create
              </Button>
              <Button className="btn btn-small" disabled={isPending} onClick={() => setRevising(true)}>
                Revise
              </Button>
            </div>
          )}
        </ActionBar>
      )}
    </div>
  )
}
