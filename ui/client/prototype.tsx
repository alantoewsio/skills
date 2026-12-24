// The Prototype stage of the grooming flyout (Side chat and Stage panels
// Interaction specs, on Idea #8): the pages the prototype step wrote, each a
// link that opens it in the browser and a live thumbnail, the ones rejected
// in the Side chat marked; and once the spec starts, the ones kept on
// prototype/idea-<n>, or why they couldn't be. Everything comes from the
// run's data: changes are asked for in the Side chat.
import * as React from 'react'

import { prototypeBranch, prototypesOf } from '../server/shared.ts'
import type { Prototype } from '../server/shared.ts'
import type { PrototypesKept, SkillRun } from '../server/types.ts'

// Where a prototype page opens, by its name; null where the page can't open one.
export const PrototypeHref = React.createContext<((name: string) => string) | null>(null)

// A page as a link that opens it in a new tab, over a live thumbnail of it.
// The thumbnail runs the page's scripts in a sandbox with an opaque origin
// (never allow-same-origin), and is no tab stop: the link is the one.
// `version` reloads it when the page is written again.
export function PrototypeLink({ name, title, version, isLarge = false, hasThumbnail = true }: { name: string; title: string; version: number; isLarge?: boolean; hasThumbnail?: boolean }) {
  const hrefOf = React.useContext(PrototypeHref)

  if (hrefOf === null) {
    return <span>{title}</span>
  }

  const href = hrefOf(name)

  return (
    <a className={`proto-thumb ${isLarge ? 'proto-thumb-lg' : ''}`} href={href} target="_blank" rel="noopener noreferrer">
      {hasThumbnail && (
        <span className="proto-frame" aria-hidden="true">
          <iframe src={`${href}?v=${version}`} title={title} sandbox="allow-scripts" tabIndex={-1} loading="lazy" />
        </span>
      )}
      <span>
        {title} <span aria-hidden="true">↗</span>
      </span>
    </a>
  )
}

// The prototypes kept when the spec last started; null before then, or
// when there was none to keep.
const keptOf = (run: SkillRun): PrototypesKept | null => run.turns.findLast(turn => turn.step === 'spec' && turn.kept !== undefined)?.kept ?? null

// Whether the run has reached the Prototype stage.
export const hasPrototypes = (run: SkillRun): boolean => prototypesOf(run).length > 0 || run.turns.some(turn => turn.step === 'prototype')

// Whether the prototype step is working.
export const isPrototypeBusy = (run: SkillRun): boolean => run.state === 'working' && run.turns.at(-1)?.step === 'prototype'

function Page({ page, kept }: { page: Prototype; kept: PrototypesKept | null }) {
  const link = kept?.error === null ? kept.pages.find(one => one.name === page.name) : undefined

  return (
    <li className={`proto-page ${page.isRejected ? 'is-rejected' : ''}`} aria-label={page.title}>
      {page.at === null ? <span>{page.title}</span> : <PrototypeLink name={page.name} title={page.title} version={page.at} isLarge={!page.isRejected} hasThumbnail={!page.isRejected} />}
      <span className="proto-page-state small">
        {page.isRejected ? (
          <span className="badge">rejected</span>
        ) : link !== undefined ? (
          <>
            <span className="badge sync-ok">kept</span>{' '}
            <a href={link.url} target="_blank" rel="noreferrer">
              on {kept?.branch}
            </a>
          </>
        ) : (
          <span className="badge">in review</span>
        )}
      </span>
      {page.error !== null && <span className="muted small">The last version couldn't be written: {page.error}</span>}
    </li>
  )
}

export function PrototypePanel({ run, who }: { run: SkillRun; who: string }) {
  const pages = prototypesOf(run)
  const kept = keptOf(run)
  const line = isPrototypeBusy(run) ? `${who} is building the prototypes.` : null

  return (
    <div className="stage stage-prototype">
      <h3>Prototype</h3>
      {line !== null && (
        <p className="muted loading" role="status">
          {line}
        </p>
      )}
      {pages.length === 0 && line === null && <p className="muted">Prototype, on the Shared understanding, builds pages here.</p>}
      {kept?.error != null && (
        <div className="notice" role="alert">
          The prototypes could not be kept on {kept.branch}: {kept.error}
        </div>
      )}
      {pages.length > 0 && (
        <>
          <ul className="proto-grid">
            {pages.map(page => (
              <Page key={page.name} page={page} kept={kept} />
            ))}
          </ul>
          <p className="muted small">Ask for changes, or reject a page, in the Side chat. Write the spec keeps every prototype you have not rejected on {run.idea === null ? 'its branch' : prototypeBranch(run.idea)}, and the spec links them; they never merge.</p>
        </>
      )}
    </div>
  )
}
