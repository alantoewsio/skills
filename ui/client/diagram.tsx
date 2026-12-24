// The diagram of a visual spec or tickets: the page the server made from
// the architecture-visuals template, shown inline at the top of its stage
// (the change overlay on the Spec stage, the Issue board on the Tickets
// stage) in a frame like a prototype page's, with a link that opens it full
// size. Everything comes from the run's turns: the server wrote the page.
import * as React from 'react'

import { diagramOf } from '../server/shared.ts'
import type { DiagramView, MappedStep, SkillRun } from '../server/types.ts'

// Where a diagram page opens, by its view; null where the page can't open one.
export const DiagramHref = React.createContext<((view: DiagramView) => string) | null>(null)

const NAMES: Record<DiagramView, { label: string; inLine: string }> = {
  overlay: { label: 'Change overlay', inLine: 'change overlay' },
  board: { label: 'Issue board', inLine: 'Issue board' },
}

// The visual step whose diagram the run is fixing now, if any.
export const fixingFor = (run: SkillRun): MappedStep | null => {
  const last = run.turns.at(-1)

  return run.state === 'working' && last?.step === 'fix-diagram' && last.endedAt === null ? (last.fixes ?? null) : null
}

// The page as a frame that runs its scripts in a sandbox with an opaque
// origin (never allow-same-origin), so its hovers and highlights work in
// place. `v` reloads it when the page is written again. Nothing when the
// run wrote no page of that view.
export function DiagramFrame({ run, view }: { run: SkillRun; view: DiagramView }) {
  const hrefOf = React.useContext(DiagramHref)
  const diagram = diagramOf(run, view)

  if (hrefOf === null || diagram === null) {
    return null
  }

  const href = hrefOf(view)
  const { label, inLine } = NAMES[view]

  return (
    <figure className="diagram" aria-label={label}>
      <iframe className="diagram-frame" src={`${href}?v=${diagram.at}`} title={label} sandbox="allow-scripts" loading="lazy" />
      <figcaption className="small">
        <a href={href} target="_blank" rel="noopener noreferrer">
          Open the {inLine} full size <span aria-hidden="true">↗</span>
        </a>
      </figcaption>
    </figure>
  )
}
