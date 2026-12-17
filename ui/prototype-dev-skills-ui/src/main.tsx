// PROTOTYPE, throwaway. Three UI variations of the dev-skills UI (Idea #27),
// switchable with ?variation=A|B|C, on one throwaway Vite app. Interaction specs
// for the shared components are in ../PROTOTYPE.md.
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { PrototypeSwitcher } from './PrototypeSwitcher'
import { ToastHost } from './components'
import { touchProject } from './data'
import { useRoute } from './router'
import { VariationA } from './variations/A'
import { VariationB } from './variations/B'
import { VariationC } from './variations/C'
import './styles.css'

const VARIATIONS = [
  { key: 'A', name: 'Workspace: sidebar + list/detail', C: VariationA },
  { key: 'B', name: 'Dashboard: everything on one page', C: VariationB },
  { key: 'C', name: 'Queue: one keyboard-first feed', C: VariationC },
]

function App() {
  const read = () => new URL(location.href).searchParams.get('variation') ?? 'A'
  const [variation, setVariation] = React.useState(read)
  React.useEffect(() => {
    const on = () => setVariation(read())
    window.addEventListener('variationchange', on); window.addEventListener('popstate', on)
    return () => { window.removeEventListener('variationchange', on); window.removeEventListener('popstate', on) }
  }, [])
  const route = useRoute()
  React.useEffect(() => { if (route.slug) touchProject(route.slug) }, [route.slug])
  const V = (VARIATIONS.find((v) => v.key === variation) ?? VARIATIONS[0]).C
  return (
    <>
      <div className={`variation variation-${variation}`}><V /></div>
      <ToastHost />
      <PrototypeSwitcher variations={VARIATIONS} current={variation} />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
