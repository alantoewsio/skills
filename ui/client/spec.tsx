// The Spec stage of the grooming flyout (Stage panels Interaction spec, on
// Idea #8): the spec draft, rendered, with Approve and Revise, then the spec
// once published, with the pull request of the grooming's glossary and ADR
// edits merged, or failed with its reason and Retry merge. Everything comes
// from the run's data: the page never parses the agent's Markdown.
import * as React from 'react'

import { ActionBar, Button, Markdown } from './components.tsx'
import { DiagramFrame, fixingFor } from './diagram.tsx'
import { DroppedModel, hasMappedFor, mappingFor } from './mapping.tsx'
import { Revise } from './tickets.tsx'
import { specOf } from '../server/shared.ts'
import type { DocsLanding, SkillRun, SpecDraft, Written } from '../server/types.ts'

// Where the Spec stage stands, worked out from the run.
export type SpecState =
  | { kind: 'mapping' }
  | { kind: 'writing' }
  | { kind: 'draft'; spec: SpecDraft; isRevising: boolean }
  | { kind: 'publishing'; spec: SpecDraft }
  | { kind: 'published'; spec: SpecDraft; written: Written | null; docs: DocsLanding | null }

export const specState = (run: SkillRun): SpecState | null => {
  const draft = specOf(run)
  const last = run.turns.at(-1)
  const isWorking = run.state === 'working'

  // Mapping the architecture before the visual spec.
  if (mappingFor(run) === 'spec') {
    return { kind: 'mapping' }
  }

  if (draft === null) {
    return isWorking && last?.step === 'spec' ? { kind: 'writing' } : null
  }

  const published = run.turns.slice(draft.at + 1).findLast(turn => turn.step === 'create-spec' && turn.change !== null)

  if (published !== undefined && published.endedAt === null) {
    return isWorking ? { kind: 'publishing', spec: draft.spec } : { kind: 'draft', spec: draft.spec, isRevising: false }
  }

  if (published !== undefined && published.error === null && published.reply !== null) {
    return { kind: 'published', spec: draft.spec, written: published.written, docs: published.docs ?? null }
  }

  return isWorking && last?.step === 'spec'
    ? { kind: 'writing' }
    : { kind: 'draft', spec: draft.spec, isRevising: isWorking && last !== undefined && (last.aside !== null || fixingFor(run) === 'spec') }
}

// Whether the run has reached the Spec stage.
export const hasSpec = (run: SkillRun): boolean => specState(run) !== null || run.turns.some(turn => turn.step === 'spec' || turn.step === 'create-spec') || hasMappedFor(run, 'spec')

// Whether a spec is published, so Write the spec has nothing left to do.
export const isSpecPublished = (run: SkillRun): boolean => specState(run)?.kind === 'published'

// Whether a turn of the Spec stage is working.
export const isSpecBusy = (run: SkillRun): boolean => {
  const state = specState(run)

  return state?.kind === 'mapping' || state?.kind === 'writing' || state?.kind === 'publishing' || (state?.kind === 'draft' && state.isRevising)
}

// What GitHub showed once the turn that published it ended.
// A groom run is always about an Idea (`idea` is null only for a project-level run).
const writtenLine = (idea: SkillRun['idea'], written: Written | null): string =>
  written === null
    ? 'GitHub was not read after the spec was published.'
    : written.idea === null
      ? `GitHub couldn't be read: ${written.error}`
      : `#${idea} is now ${written.idea.statuses.join(' and ') || 'without a status'}, linking ${written.idea.linked.map(n => `#${n}`).join(', ') || 'nothing'}.${written.isAsAccepted ? '' : ' That is not has-spec yet: check the Side chat.'}`

const PrLink = ({ pr }: { pr: { number: number; url: string } }) => (
  <a href={pr.url} target="_blank" rel="noreferrer">
    #{pr.number}
  </a>
)

// The pull request of the grooming's glossary and ADR edits: merged, or why
// it didn't, with Retry merge. It never stands in the spec's way.
function Docs({ docs, isAsAccepted, isPending, onRetryMerge }: { docs: DocsLanding | null; isAsAccepted: boolean; isPending: boolean; onRetryMerge: () => void }) {
  if (docs === null) {
    return isAsAccepted ? <p className="muted small">No glossary or ADR edit was accepted in this grooming, so there is no pull request.</p> : null
  }

  if (docs.isMerged && docs.pr !== null) {
    return (
      <p className="small">
        The glossary and ADR pull request <PrLink pr={docs.pr} /> merged ({docs.files.join(', ')}).
      </p>
    )
  }

  return (
    <div className="notice" role="alert">
      {docs.pr === null ? 'The glossary and ADR pull request could not be opened' : <>The glossary and ADR pull request <PrLink pr={docs.pr} /> did not merge</>}: {docs.error ?? 'no reason was given'}. The spec is
      published all the same.
      <div className="run-actions">
        <Button className="btn btn-small" disabled={isPending} onClick={onRetryMerge}>
          Retry merge
        </Button>
      </div>
    </div>
  )
}

export function SpecPanel({ run, who, isPending, onApprove, onRevise, onRetryMerge }: {
  run: SkillRun
  who: string
  isPending: boolean
  onApprove: () => void
  onRevise: (text: string) => void
  onRetryMerge: () => void
}) {
  const state = specState(run)
  const [isRevising, setRevising] = React.useState(false)

  if (state === null) {
    return <p className="muted">Write the spec, on the Shared understanding, drafts the spec here.</p>
  }

  const line =
    state.kind === 'mapping'
      ? `${who} is mapping the architecture for the visual spec.`
      : state.kind === 'writing'
      ? `${who} is writing the spec.`
      : state.kind === 'publishing'
        ? `${who} is publishing the spec.`
        : state.kind === 'draft' && state.isRevising
          ? fixingFor(run) === 'spec'
            ? `${who} is fixing the diagram.`
            : `${who} is revising the spec.`
          : null
  const canAct = state.kind === 'draft' && !state.isRevising && run.state === 'waiting'

  return (
    <div className="stage stage-spec">
      <h3>Spec {state.kind === 'published' && <span className="badge sync-ok">published</span>}</h3>
      {line !== null && (
        <p className="muted loading" role="status">
          {line}
        </p>
      )}
      <DroppedModel run={run} step="spec" />
      {state.kind !== 'writing' && state.kind !== 'mapping' && <DiagramFrame run={run} view="overlay" />}
      {state.kind === 'published' && (
        <>
          <p className="small">{writtenLine(run.idea, state.written)}</p>
          <Docs docs={state.docs} isAsAccepted={state.written?.isAsAccepted === true} isPending={isPending} onRetryMerge={onRetryMerge} />
        </>
      )}
      {state.kind !== 'writing' && state.kind !== 'mapping' && (
        <article className="doc" aria-label="Spec draft">
          <h4>{state.spec.title}</h4>
          <Markdown text={state.spec.body} />
        </article>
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
                Approve and publish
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
