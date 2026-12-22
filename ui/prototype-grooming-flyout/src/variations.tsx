// PROTOTYPE, throwaway. The three UI variations of the grooming flyout's
// contents. Each owns its own layout; every widget comes from parts.tsx.
import * as React from 'react'

import { actions, current, isAnswered, useStore, type Stage } from './data'
import {
  AgentIndicator, BuildDashboard, Button, FlyoutFrame, PastRound, PrototypePanel, QuestionCard, SpecPanel,
  SubmitBar, SummaryCard, TicketsPanel, UatPanel, roundLine, useRound,
} from './parts'

const Waiting = () => {
  const s = useStore()
  return s.isTurnRunning && s.agents.length === 0 ? <p className="loading">The agent is working on the next reply…</p> : null
}

// ---------------------------------------------------------------- A: Timeline
// Everything in one scroll: past Rounds collapsed, the current Round's cards,
// then each later stage appended below, newest last.
export function VariationA() {
  const { s, round, past } = useRound()
  return (
    <FlyoutFrame
      topTitle={round ? `Round ${round.n}` : s.summary ? 'Grooming' : 'Rounds'}
      topExtra={round && <span className="muted small">{round.questions.length} questions</span>}
      top={
        <div className="timeline">
          {past.map(r => <PastRound key={r.n} round={r} />)}
          {round && (
            <>
              {round.questions.map(q => <QuestionCard key={q.id} round={round} question={q} />)}
              <SubmitBar round={round} agents={s.agents} />
            </>
          )}
          <Waiting />
          <SummaryCard />
          {s.reached.includes('prototype') && <PrototypePanel />}
          {s.reached.includes('spec') && <SpecPanel />}
          {s.reached.includes('tickets') && <TicketsPanel />}
          {s.reached.includes('build') && <BuildDashboard />}
          {s.reached.includes('uat') && <UatPanel />}
        </div>
      }
    />
  )
}

// ---------------------------------------------------------------- B: Stepper
// A stepper across the flyout picks the stage; the Grill stage shows one
// question at a time with a rail of chips.
const STEPS: { key: Stage; label: string; reachedBy: Stage }[] = [
  { key: 'grill', label: 'Grill', reachedBy: 'grill' },
  { key: 'prototype', label: 'Prototype', reachedBy: 'prototype' },
  { key: 'spec', label: 'Spec', reachedBy: 'spec' },
  { key: 'tickets', label: 'Tickets', reachedBy: 'tickets' },
  { key: 'build', label: 'Build', reachedBy: 'build' },
  { key: 'uat', label: 'UAT', reachedBy: 'uat' },
]

export function VariationB() {
  const { s, round, past } = useRound()
  const latest = [...STEPS].reverse().find(step => s.reached.includes(step.reachedBy))?.key ?? 'grill'
  const [picked, setPicked] = React.useState<Stage | null>(null)
  const view = picked ?? latest
  React.useEffect(() => setPicked(null), [latest])

  const [roundPick, setRoundPick] = React.useState<number | null>(null)
  const shown = roundPick === null ? round : s.rounds.find(r => r.n === roundPick)
  const [at, setAt] = React.useState(0)
  React.useEffect(() => setAt(0), [round?.n])
  const questions = shown?.questions ?? []
  const q = questions[Math.min(at, questions.length - 1)]

  const stepper = (
    <nav className="stepper" aria-label="Stages">
      {STEPS.map((step, i) => {
        const isReached = s.reached.includes(step.reachedBy)
        return (
          <button key={step.key} type="button" className={`step ${view === step.key ? 'is-current' : ''} ${isReached ? 'is-reached' : ''}`} disabled={!isReached} aria-current={view === step.key ? 'step' : undefined} onClick={() => setPicked(step.key)}>
            <span className="step-n">{i + 1}</span> {step.label}
            {s.agents.some(a => a.section === (step.key === 'grill' ? 'Rounds' : step.label)) && <span className="pulse" aria-label="working" />}
          </button>
        )
      })}
    </nav>
  )

  const grill = (
    <div className="focus">
      <div className="focus-bar">
        <select className="select" aria-label="Round" value={roundPick ?? ''} onChange={event => { setRoundPick(event.target.value === '' ? null : Number(event.target.value)); setAt(0) }}>
          {round && <option value="">Round {round.n} (open)</option>}
          {past.map(r => <option key={r.n} value={r.n}>Round {r.n}: {roundLine(r)}</option>)}
        </select>
        <div className="qrail" role="tablist" aria-label="Questions">
          {questions.map((one, i) => {
            const a = shown!.answers[one.id]
            const mark = one.isWithdrawn ? '–' : one.versions.length > 1 ? '↻' : a.accepted ? '✓' : isAnswered(a) ? '✎' : '•'
            return (
              <button key={one.id} type="button" role="tab" aria-selected={i === at} className={`qchip ${i === at ? 'is-current' : ''} ${isAnswered(a) ? 'is-answered' : ''} ${one.versions.length > 1 ? 'is-updated' : ''}`} onClick={() => setAt(i)} title={current(one).title}>
                {one.id} <span aria-hidden="true">{mark}</span>
              </button>
            )
          })}
        </div>
      </div>
      {shown && q && <QuestionCard key={`${shown.n}-${q.id}`} round={shown} question={q} isReadOnly={shown.sent !== null} />}
      <div className="focus-nav">
        <Button className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</Button>
        <span className="muted small">{q ? `${at + 1} of ${questions.length}` : ''}</span>
        <Button className="btn" disabled={at >= questions.length - 1} onClick={() => setAt(at + 1)}>Next</Button>
      </div>
      {shown && shown.sent === null && <SubmitBar round={shown} agents={s.agents} />}
      <Waiting />
      {!round && roundPick === null && <SummaryCard />}
    </div>
  )

  return (
    <FlyoutFrame
      header={stepper}
      topTitle={STEPS.find(step => step.key === view)?.label ?? ''}
      top={
        view === 'grill' ? grill
          : view === 'prototype' ? <PrototypePanel />
            : view === 'spec' ? <SpecPanel />
              : view === 'tickets' ? <TicketsPanel />
                : view === 'build' ? <BuildDashboard />
                  : <UatPanel />
      }
    />
  )
}

// ---------------------------------------------------------------- C: Checklist
// Dense rows that open inline; a rail of stage icons down the left edge; the
// Build band stays above the footer whenever a Build runs.
// Markdown flattened to one paragraph of text, for the collapsed rows.
const plain = (md: string) =>
  md
    .replace(/^\|.*\|$/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#+|>)\s*/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/^\s*[-\d.]+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()

const RAIL: { key: Stage; icon: string; label: string }[] = [
  { key: 'grill', icon: '?', label: 'Rounds' },
  { key: 'prototype', icon: '◧', label: 'Prototype' },
  { key: 'spec', icon: '¶', label: 'Spec' },
  { key: 'tickets', icon: '▦', label: 'Tickets' },
  { key: 'build', icon: '⚒', label: 'Build' },
  { key: 'uat', icon: '✔', label: 'UAT' },
]

export function VariationC() {
  const { s, round, past } = useRound()
  const latest = [...RAIL].reverse().find(r => s.reached.includes(r.key))?.key ?? 'grill'
  const [picked, setPicked] = React.useState<Stage | null>(null)
  const view = picked ?? latest
  React.useEffect(() => setPicked(null), [latest])
  const [openId, setOpenId] = React.useState<string | null>(null)

  const rail = (
    <nav className="rail" aria-label="Stages">
      {RAIL.map(r => {
        const isReached = s.reached.includes(r.key)
        const isBusy = s.agents.some(a => a.section === (r.key === 'grill' ? 'Rounds' : r.label))
        return (
          <button key={r.key} type="button" className={`rail-btn ${view === r.key ? 'is-current' : ''}`} disabled={!isReached} aria-label={r.label} title={r.label} aria-current={view === r.key ? 'step' : undefined} onClick={() => setPicked(r.key)}>
            <span aria-hidden="true">{r.icon}</span>
            {isBusy && <span className="pulse rail-pulse" aria-hidden="true" />}
          </button>
        )
      })}
    </nav>
  )

  const rows = round && (
    <div className="rows">
      {round.questions.map(q => {
        const a = round.answers[q.id]
        const isOpen = openId === q.id
        if (isOpen) return <QuestionCard key={q.id} round={round} question={q} dense onOpen={() => { setOpenId(null); setTimeout(() => (document.querySelector(`[data-row="${q.id}"]`) as HTMLElement | null)?.focus()) }} />
        return (
          <div key={q.id} className={`qrow ${isAnswered(a) ? 'is-answered' : ''} ${q.isWithdrawn ? 'is-withdrawn' : ''}`}>
            <input type="checkbox" aria-label={`Accept ${q.id}`} checked={a.accepted} disabled={q.isWithdrawn} data-q={`${round.n}-${q.id}`} onChange={event => actions.answer(round.n, q.id, { accepted: event.target.checked })} />
            <button type="button" className="qrow-open" data-row={q.id} onClick={() => setOpenId(q.id)} aria-expanded={false}>
              <span className="qrow-line">
                <span className="qid">{q.id}</span>
                <span className="qrow-title">{current(q).title}</span>
                {q.versions.length > 1 && <span className="badge badge-updated">updated</span>}
                {q.isNew && <span className="badge badge-new">new</span>}
              </span>
              <span className="qrow-body">{plain(current(q).body)}</span>
              <span className="qrow-rec">
                <span aria-hidden="true">{a.accepted ? '✓' : a.text ? '✎' : '➡️'}</span> {a.text && !a.accepted ? `You: ${plain(a.text)}` : plain(current(q).recommended)}
              </span>
            </button>
          </div>
        )
      })}
      <SubmitBar round={round} agents={s.agents} />
    </div>
  )

  const top =
    view === 'grill' ? (
      <div>
        {past.map(r => <PastRound key={r.n} round={r} />)}
        {rows}
        <Waiting />
        <SummaryCard />
      </div>
    ) : view === 'prototype' ? <PrototypePanel />
      : view === 'spec' ? <SpecPanel />
        : view === 'tickets' ? <TicketsPanel />
          : view === 'build' ? <BuildDashboard />
            : <UatPanel />

  const band = s.build.startedAt !== null && view !== 'build' ? <div className="band"><BuildDashboard compact /><AgentIndicator agents={s.agents.filter(a => a.section === 'Build')} compact /></div> : null

  return <FlyoutFrame rail={rail} band={band} topTitle={RAIL.find(r => r.key === view)!.label + (view === 'grill' && round ? `: Round ${round.n}` : '')} top={top} />
}
