// The pull request of a grooming's glossary and ADR edits (and its
// Architecture Model), as the Spec stage shows it once the spec is
// published, or the Tickets stage once tickets are created with no spec
// that landed it.
import * as React from 'react'

import { Button } from './components.tsx'
import type { DocsLanding } from '../server/types.ts'

const PrLink = ({ pr }: { pr: { number: number; url: string } }) => (
  <a href={pr.url} target="_blank" rel="noreferrer">
    #{pr.number}
  </a>
)

const ALL_THE_SAME = { spec: 'The spec is published all the same.', tickets: 'The tickets are created all the same.' }

// Merged, or why it didn't, with Retry merge. It never stands in the way of
// what was `published`.
export function Docs({ published, docs, isAsAccepted, isPending, onRetryMerge }: {
  published: 'spec' | 'tickets'
  docs: DocsLanding | null
  isAsAccepted: boolean
  isPending: boolean
  onRetryMerge: () => void
}) {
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
      {docs.pr === null ? 'The glossary and ADR pull request could not be opened' : <>The glossary and ADR pull request <PrLink pr={docs.pr} /> did not merge</>}: {docs.error ?? 'no reason was given'}.{' '}
      {ALL_THE_SAME[published]}
      <div className="run-actions">
        <Button className="btn btn-small" disabled={isPending} onClick={onRetryMerge}>
          Retry merge
        </Button>
      </div>
    </div>
  )
}
