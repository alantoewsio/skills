// PROTOTYPE, throwaway. Floating variation switcher; dev builds only.
import * as React from 'react'
import { useStore } from './data'
import { useRoute } from './router'

export function PrototypeSwitcher({ variations, current }: { variations: { key: string; name: string }[]; current: string }) {
  const [showState, setShowState] = React.useState(false)
  const route = useRoute()
  const store = useStore()
  const idx = Math.max(0, variations.findIndex((v) => v.key === current))
  const goTo = (i: number) => {
    const v = variations[(i + variations.length) % variations.length]
    const url = new URL(location.href); url.searchParams.set('variation', v.key)
    history.replaceState(null, '', url); window.dispatchEvent(new Event('variationchange'))
  }
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable], [role="listbox"], [role="tree"], [role="tablist"], [role="toolbar"], [role="radiogroup"], [role="dialog"]')) return
      if (e.key === 'ArrowLeft') goTo(idx - 1)
      if (e.key === 'ArrowRight') goTo(idx + 1)
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  })
  if (!import.meta.env.DEV) return null
  return (
    <div className="proto-bar" role="region" aria-label="Prototype variation switcher">
      {showState && (
        <pre className="proto-state">{JSON.stringify({ variation: current, route, snapshotAt: store.takenAt, lastActions: store.actions.slice(0, 6) }, null, 1)}</pre>
      )}
      <div className="proto-pill">
        <button type="button" onClick={() => goTo(idx - 1)} aria-label="Previous variation">←</button>
        <span>{variations[idx].key} ({variations[idx].name})</span>
        <button type="button" onClick={() => goTo(idx + 1)} aria-label="Next variation">→</button>
        <button type="button" className="proto-state-btn" onClick={() => setShowState((s) => !s)} aria-pressed={showState}>state</button>
      </div>
    </div>
  )
}
