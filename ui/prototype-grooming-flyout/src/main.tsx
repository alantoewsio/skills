// PROTOTYPE, throwaway. The dev-skills UI's Ideas page (real stylesheet and
// IdeaRow, mock data) hosting the grooming flyout's UI variations.
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from '@ui-sdk/react/toast'

import '../../client/styles.css'
import './styles.css'
import { IdeaRow } from '../../client/views.tsx'
import { ToastHost } from '../../client/components.tsx'
import { actions, currentRound, IDEAS, isAnswered, useStore, type Stage } from './data'
import { Button, PageWithFlyout } from './parts'
import { VariationA, VariationB, VariationC } from './variations'
import { PrototypeSwitcher } from './PrototypeSwitcher'

const VARIATIONS = [
  { key: 'A', name: 'Timeline', Component: VariationA },
  { key: 'B', name: 'Stepper', Component: VariationB },
  { key: 'C', name: 'Checklist', Component: VariationC },
]

const useVariation = () => {
  const read = () => new URL(location.href).searchParams.get('variation') ?? 'A'
  const [key, setKey] = React.useState(read)
  React.useEffect(() => {
    const on = () => setKey(read())
    window.addEventListener('variationchange', on)
    window.addEventListener('popstate', on)
    return () => {
      window.removeEventListener('variationchange', on)
      window.removeEventListener('popstate', on)
    }
  }, [])
  return VARIATIONS.find(v => v.key === key) ?? VARIATIONS[0]
}

const STAGE_TEXT: Record<Stage, string> = {
  grill: 'Grooming', working: 'Grooming', summary: 'Groomed', prototype: 'Prototyping', spec: 'Writing spec',
  tickets: 'Writing tickets', build: 'Building', uat: 'UAT', done: 'Done',
}

function IdeasPage() {
  const s = useStore()
  const round = currentRound(s)
  const unanswered = round ? round.questions.filter(q => !q.isWithdrawn && !isAnswered(round.answers[q.id])).length : 0
  const isStarted = s.rounds.length > 0 || s.isTurnRunning
  const badge = !isStarted ? null : round ? `Grooming: Round ${round.n}, ${unanswered} unanswered` : `${STAGE_TEXT[s.stage]}${s.agents.length ? `, ${s.agents.length} running` : ''}`

  return (
    <div className="a-shell">
      <header className="a-bar">
        <span className="a-brand">dev-skills UI</span>
        <span className="muted small">alantoewsio/skills <span className="stub">prototype</span></span>
      </header>
      <nav className="a-side" aria-label="Sections">
        <div className="a-side-project">skills</div>
        <ul className="a-sections">
          {['Status', 'Branches', 'PRs', 'Issues'].map(name => <li key={name}><a href="#" onClick={e => e.preventDefault()}>{name}</a></li>)}
          <li><a href="#" className="active" aria-current="page" onClick={e => e.preventDefault()}>Ideas<span className="count">{IDEAS.length}</span></a></li>
        </ul>
      </nav>
      <main className="a-main">
        <h2>Ideas</h2>
        <div className="proto-ideas">
          {IDEAS.map(idea => (
            <div key={idea.id} className="proto-idea">
              <IdeaRow idea={{ ...idea, linked: [], added: '2026-12-03' } as never} />
              <div className="proto-idea-actions">
                {idea.id === 8 && badge && !s.isOpen && (
                  <Button className="badge-btn" onClick={() => actions.open()}>{badge}</Button>
                )}
                <Button
                  className="btn btn-small"
                  onClick={() => (idea.id === 8 ? actions.open() : toast('Only #8 has mock grooming content in this prototype.'))}
                >
                  {idea.id === 8 && isStarted ? 'Open grooming' : 'Groom'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

function App() {
  const s = useStore()
  const variation = useVariation()
  return (
    <>
      <PageWithFlyout page={<IdeasPage />} flyout={s.isOpen ? <variation.Component key={variation.key} /> : null} />
      <PrototypeSwitcher variations={VARIATIONS} current={variation.key} />
      <ToastHost />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
