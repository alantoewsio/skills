// PROTOTYPE, throwaway. Floating variation switcher; dev builds only.
import * as React from 'react'
import { actions, useStore, type Stage } from './data'

const JUMPS: Stage[] = ['grill', 'summary', 'prototype', 'spec', 'tickets', 'build', 'uat']

export function PrototypeSwitcher({ variations, current }: { variations: { key: string; name: string }[]; current: string }) {
  const [showState, setShowState] = React.useState(false)
  const s = useStore()
  const idx = Math.max(0, variations.findIndex(v => v.key === current))
  const goTo = (i: number) => {
    const v = variations[(i + variations.length) % variations.length]
    const url = new URL(location.href)
    url.searchParams.set('variation', v.key)
    history.replaceState(null, '', url)
    window.dispatchEvent(new Event('variationchange'))
  }
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable], [role="separator"], [role="tablist"], [role="group"], [role="dialog"], [role="alertdialog"]')) return
      if (e.key === 'ArrowLeft') goTo(idx - 1)
      if (e.key === 'ArrowRight') goTo(idx + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!import.meta.env.DEV) return null
  return (
    <div className="proto-bar" role="region" aria-label="Prototype variation switcher">
      {showState && (
        <div className="proto-state">
          <div className="proto-jumps">
            Jump to: {JUMPS.map(stage => <button key={stage} type="button" onClick={() => actions.jump(stage)}>{stage}</button>)}
            <button type="button" onClick={() => actions.reset()}>reset</button>
          </div>
          <pre>{JSON.stringify({ variation: current, stage: s.stage, isOpen: s.isOpen, turnRunning: s.isTurnRunning, agents: s.agents.map(a => a.label), rounds: s.rounds.map(r => ({ n: r.n, sent: r.sent, answers: r.answers })), log: s.log }, null, 1)}</pre>
        </div>
      )}
      <div className="proto-pill">
        <button type="button" onClick={() => goTo(idx - 1)} aria-label="Previous variation">←</button>
        <span>{variations[idx].key} ({variations[idx].name})</span>
        <button type="button" onClick={() => goTo(idx + 1)} aria-label="Next variation">→</button>
        <button type="button" className="proto-state-btn" onClick={() => setShowState(x => !x)} aria-pressed={showState}>state</button>
      </div>
    </div>
  )
}
