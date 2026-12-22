// PROTOTYPE, throwaway. The shared UI components every variation composes
// from (see the Interaction specs in PROTOTYPE.md). Variations differ in
// layout and flow, never in how one of these behaves.
import * as React from 'react'
import { Button } from '@ui-sdk/react/button'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@ui-sdk/react/alert-dialog'
import { Resizable, ResizableHandle, ResizablePanel } from '@ui-sdk/react/resizable'
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'

import { Markdown } from '../../client/components.tsx'
import { Composer, type ComposerHandle } from './composer'
import { actions, current, currentRound, fmtTime, fmtTokens, isAnswered, useNow, useStore, type Agent, type Question, type Round, type Section, type State } from './data'

export { Markdown, Button }

// ---------------------------------------------------------------- agent indicator
export function AgentIndicator({ agents, idle, compact }: { agents: Agent[]; idle?: string; compact?: boolean }) {
  const now = useNow()
  if (agents.length === 0) return idle ? <div className="agents agents-idle">{idle}</div> : null
  return (
    <div className={`agents ${compact ? 'agents-compact' : ''}`}>
      <span className="agents-count" aria-live="polite">
        <span className="pulse" aria-hidden="true" /> {agents.length} {agents.length === 1 ? 'agent' : 'agents'} running
      </span>
      {!compact && (
        <ul className="agents-list">
          {agents.map(agent => (
            <li key={agent.id}>
              <span className="spinner" aria-hidden="true" />
              <span className="agent-label">{agent.label}</span>
              <span className="num">{fmtTime(now - agent.startedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- question card
export function QuestionCard({ round, question, isReadOnly, dense, onOpen }: {
  round: Round
  question: Question
  isReadOnly?: boolean
  dense?: boolean
  onOpen?: () => void
}) {
  const composer = React.useRef<ComposerHandle>(null)
  const answer = round.answers[question.id]
  const now = current(question)
  const earlier = question.versions.slice(0, -1)
  const isUpdated = earlier.length > 0

  if (question.isWithdrawn) {
    return <div className="qcard qcard-withdrawn"><span className="qid">{question.id}</span> {now.title} <span className="badge">withdrawn</span></div>
  }

  return (
    <article className={`qcard ${isAnswered(answer) ? 'is-answered' : ''} ${dense ? 'qcard-dense' : ''}`} id={`q-${round.n}-${question.id}`}>
      <header
        className={`qcard-head ${onOpen ? 'qcard-head-close' : ''}`}
        // Opened from a row, a click anywhere on the header closes it again.
        onClick={onOpen ? event => !(event.target as HTMLElement).closest('a, input, button') && onOpen() : undefined}
      >
        <span className="qid">{question.id}</span>
        <h4 className="qtitle">
          {onOpen ? <button type="button" className="qtitle-btn" aria-expanded="true" onClick={onOpen}>{now.title}</button> : now.title}
        </h4>
        {isUpdated && <span className="badge badge-updated">updated</span>}
        {question.isNew && <span className="badge badge-new">new</span>}
        {onOpen && <button type="button" className="btn btn-ghost btn-small" onClick={onOpen}>Close</button>}
      </header>
      {onOpen ? (
        // Clicking the description closes the card too, except on a link in it.
        <div className="qbody-close" onClick={event => !(event.target as HTMLElement).closest('a, button, input') && onOpen()}>
          <Markdown text={now.body} className="qbody" />
        </div>
      ) : (
        <Markdown text={now.body} className="qbody" />
      )}
      <div className="qrec">
        <span className="qrec-mark" aria-hidden="true">➡️</span>
        <Markdown text={now.recommended} />
      </div>
      {isReadOnly ? (
        <div className="qsent">
          {answer.accepted ? <span className="badge sync-ok">accepted</span> : <><span className="badge">your answer</span><Markdown text={answer.text || '_attachments only_'} /></>}
        </div>
      ) : (
        <>
          <label className="accept">
            <Checkbox
              className="checkbox"
              checked={answer.accepted}
              onCheckedChange={(checked: boolean) => {
                actions.answer(round.n, question.id, { accepted: checked, byBulk: false })
                if (!checked) setTimeout(() => composer.current?.focus())
              }}
              data-q={`${round.n}-${question.id}`}
            >
              <CheckboxIndicator className="checkbox-mark">✓</CheckboxIndicator>
            </Checkbox>
            Accept the recommendation
          </label>
          {now.choices.length > 0 && !answer.accepted && (
            <div className="chips" aria-label="Choices">
              {now.choices.map(choice => (
                <Button key={choice} className="chip" onClick={() => composer.current?.setMarkdown(choice)}>
                  {choice}
                </Button>
              ))}
            </div>
          )}
          <Composer
            ref={composer}
            label={`Answer to ${question.id}`}
            value={answer.text}
            attachments={answer.attachments}
            isHidden={answer.accepted}
            onChange={(text, attachments) => actions.answer(round.n, question.id, { text, attachments })}
          />
        </>
      )}
      {earlier.map((old, i) => (
        <Collapsible key={i} className="earlier">
          <CollapsibleTrigger className="btn btn-ghost btn-small earlier-trigger">Earlier wording (v{i + 1})</CollapsibleTrigger>
          <CollapsiblePanel className="earlier-panel" aria-disabled="true">
            <strong>{old.title}</strong>
            <Markdown text={old.body} />
            <div className="qrec"><span aria-hidden="true">➡️</span><Markdown text={old.recommended} /></div>
          </CollapsiblePanel>
        </Collapsible>
      ))}
    </article>
  )
}

// ---------------------------------------------------------------- bulk toggle + submit
export function SubmitBar({ round, agents }: { round: Round; agents: Agent[] }) {
  const [isAsking, setAsking] = React.useState(false)
  const live = round.questions.filter(q => !q.isWithdrawn)
  const unanswered = live.filter(q => !isAnswered(round.answers[q.id]))
  const canUndo = live.some(q => round.answers[q.id].byBulk)
  const lookups = agents.filter(a => a.section === 'Rounds').length

  const submit = () => (unanswered.length > 0 ? setAsking(true) : actions.submit(round.n))

  return (
    <div className="submitbar">
      <AgentIndicator agents={agents.filter(a => a.section === 'Rounds')} />
      <div className="submitbar-row">
        <Button className="btn" disabled={!canUndo && unanswered.length === 0} onClick={() => actions.bulk(round.n, !canUndo)}>
          {canUndo ? 'Undo accept remaining' : 'Accept remaining recommendations'}
        </Button>
        <Button className="btn btn-primary" disabled={lookups > 0} onClick={submit}>
          Submit Round {round.n}
        </Button>
      </div>
      <div className="submitbar-note" aria-live="polite">
        {lookups > 0 ? `Waiting for ${lookups} ${lookups === 1 ? 'Lookup' : 'Lookups'}: questions may still change.` : unanswered.length === 0 ? 'Every question answered.' : `${unanswered.length} unanswered`}
      </div>
      <AlertDialog open={isAsking} onOpenChange={(open: boolean) => setAsking(open)}>
        <AlertDialogBackdrop className="backdrop" />
        <AlertDialogContent className="dialog alert">
          <AlertDialogTitle>Accept the recommendation for the {unanswered.length} unanswered {unanswered.length === 1 ? 'question' : 'questions'}?</AlertDialogTitle>
          <AlertDialogDescription className="muted">{unanswered.map(q => q.id).join(', ')}</AlertDialogDescription>
          <div className="dialog-actions">
            <AlertDialogClose
              className="btn"
              onClick={() => setTimeout(() => (document.querySelector(`[data-q="${round.n}-${unanswered[0]?.id}"]`) as HTMLElement | null)?.focus())}
            >
              Go back
            </AlertDialogClose>
            <AlertDialogClose
              className="btn btn-primary"
              onClick={() => {
                actions.bulk(round.n, true)
                actions.submit(round.n)
              }}
            >
              Accept and send
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export const roundLine = (round: Round) => {
  const live = round.questions.filter(q => !q.isWithdrawn)
  const accepted = live.filter(q => round.answers[q.id].accepted).length
  return `${live.length} questions, ${accepted} accepted, ${live.length - accepted} answered`
}

export function PastRound({ round, defaultOpen }: { round: Round; defaultOpen?: boolean }) {
  return (
    <Collapsible className="past-round" defaultOpen={defaultOpen}>
      <CollapsibleTrigger className="past-round-trigger">
        <strong>Round {round.n}</strong> <span className="muted">{roundLine(round)}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        {round.questions.map(q => <QuestionCard key={q.id} round={round} question={q} isReadOnly />)}
      </CollapsiblePanel>
    </Collapsible>
  )
}

// ---------------------------------------------------------------- side chat
export function SideChat() {
  const s = useStore()
  const [draft, setDraft] = React.useState('')
  const composer = React.useRef<ComposerHandle>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const groups = [...new Set(s.chat.map(entry => entry.round))]
  const latest = Math.max(0, ...groups)

  React.useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [s.chat.length])

  const send = () => {
    if (draft.trim() === '') return
    actions.chat(draft)
    composer.current?.clear()
    setDraft('')
  }

  return (
    <div className="chat">
      <div className="chat-list" ref={list}>
        {groups.map(group => (
          <Collapsible key={`${group}-${group === latest}`} className="chat-group" defaultOpen={group === latest}>
            <CollapsibleTrigger className="chat-group-trigger">{group === 0 ? 'Before Round 1' : `Round ${group}`}</CollapsibleTrigger>
            <CollapsiblePanel>
              {s.chat.filter(entry => entry.round === group).map(entry => (
                <div key={entry.id} className={`bubble bubble-${entry.who}`}>
                  <Markdown text={entry.md} />
                  {entry.prototype && (
                    <a className="proto-thumb" href={entry.prototype.url} target="_blank" rel="noreferrer">
                      <span className="proto-frame"><iframe src={entry.prototype.url} title={entry.prototype.title} sandbox="" tabIndex={-1} /></span>
                      <span>{entry.prototype.title} ↗</span>
                    </a>
                  )}
                  {entry.isQueued && <span className="badge sync-behind">queued</span>}
                </div>
              ))}
            </CollapsiblePanel>
          </Collapsible>
        ))}
      </div>
      <div className="chat-entry">
        <Composer
          ref={composer}
          label="Message the grooming run"
          placeholder={s.isTurnRunning ? 'Ask or tell the run anything. It queues until the turn ends.' : 'Ask about the project, or steer the grill. Enter sends.'}
          value=""
          attachments={[]}
          onChange={md => setDraft(md)}
          onSend={send}
        />
        <Button className="btn btn-small" onClick={send}>Send</Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- flyout frame
const useNarrow = () => {
  const [isNarrow, setNarrow] = React.useState(() => window.matchMedia('(max-width: 899px)').matches)
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 899px)')
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return isNarrow
}

export function PageWithFlyout({ page, flyout }: { page: React.ReactNode; flyout: React.ReactNode | null }) {
  const isNarrow = useNarrow()
  if (flyout === null) return <div className="page-only">{page}</div>
  if (isNarrow) return <div className="page-only">{page}<div className="flyout flyout-full">{flyout}</div></div>
  return (
    <Resizable className="page-split" autoSaveId="grooming-flyout">
      <ResizablePanel id="page" minSize="320px" className="page-panel">{page}</ResizablePanel>
      <ResizableHandle className="handle handle-v" aria-label="Resize the grooming flyout" />
      <ResizablePanel id="flyout" defaultSize={40} minSize="420px" className="flyout">{flyout}</ResizablePanel>
    </Resizable>
  )
}

export function FlyoutFrame({ top, topTitle, topExtra, header, rail, band }: {
  top: React.ReactNode
  topTitle: string
  topExtra?: React.ReactNode
  header?: React.ReactNode
  rail?: React.ReactNode
  band?: React.ReactNode
}) {
  const title = React.useRef<HTMLHeadingElement>(null)
  React.useEffect(() => title.current?.focus(), [])
  return (
    <div className="fly">
      <header className="fly-head">
        <h2 tabIndex={-1} ref={title}>Grooming #8 <span className="muted">Graphical grilling sessions</span></h2>
        <div className="fly-head-actions">
          <Button className="btn btn-small btn-danger" onClick={() => confirm('Stop the grooming run? Its Rounds stay saved.') && actions.reset()}>Stop</Button>
          <Button className="btn btn-small" onClick={() => actions.close()} aria-label="Close the flyout (the run keeps going)">Close</Button>
        </div>
      </header>
      {header}
      <div className="fly-body">
        {rail}
        <Resizable orientation="vertical" className="fly-split" autoSaveId="grooming-split">
          <ResizablePanel id="top" defaultSize={75} minSize={20} collapsible collapsedSize="34px" className="section">
            <div className="section-head"><span>{topTitle}</span>{topExtra}</div>
            <div className="section-scroll">{top}</div>
          </ResizablePanel>
          <ResizableHandle className="handle handle-h" aria-label="Resize Rounds and Side chat" />
          <ResizablePanel id="chat" minSize={12} collapsible collapsedSize="34px" className="section">
            <div className="section-head"><span>Side chat</span></div>
            <div className="section-body"><SideChat /></div>
          </ResizablePanel>
        </Resizable>
      </div>
      {band}
      <TokenFooter />
    </div>
  )
}

// ---------------------------------------------------------------- token footer
export function TokenFooter() {
  const s = useStore()
  const sections = Object.entries(s.tokens) as [Section, State['tokens'][Section]][]
  const total = sections.reduce((n, [, t]) => n + t.input + t.output, 0)
  const cache = sections.reduce((n, [, t]) => n + t.cache, 0)
  return (
    <footer className="fly-foot">
      <Tooltip delay={200}>
        <TooltipTrigger className="btn btn-ghost btn-small tokens">
          <strong>{fmtTokens(total)}</strong> tokens <span className="muted">+ {fmtTokens(cache)} cache reads</span>
        </TooltipTrigger>
        <TooltipContent className="tooltip" side="top">
          <table className="token-table">
            <tbody>
              {sections.map(([name, t]) => (
                <tr key={name}><td>{name}</td><td className="num">{fmtTokens(t.input)} in</td><td className="num">{fmtTokens(t.output)} out</td><td className="num muted">{fmtTokens(t.cache)} cache</td></tr>
              ))}
            </tbody>
          </table>
        </TooltipContent>
      </Tooltip>
      <span className="muted small">across every run, Lookup and agent of #8</span>
    </footer>
  )
}

// ---------------------------------------------------------------- stage panels
export function SummaryCard() {
  const s = useStore()
  if (!s.summary) return null
  const busy = s.agents.length > 0
  return (
    <section className="stage stage-summary">
      <h3>Shared understanding</h3>
      <Markdown text={s.summary} />
      <div className="stage-actions">
        <Button className="btn" disabled={busy} onClick={() => actions.prototype()}>Prototype</Button>
        <Button className="btn btn-primary" disabled={busy || !!s.spec.draft} onClick={() => actions.spec()}>Write the spec</Button>
        <Button className="btn" disabled={busy || !!s.tickets.draft} onClick={() => actions.tickets()}>Break into tickets</Button>
        <Button className="btn" disabled={busy || s.build.startedAt !== null} onClick={() => actions.build()}>Build it</Button>
      </div>
    </section>
  )
}

export function PrototypePanel() {
  const s = useStore()
  const working = s.agents.filter(a => a.section === 'Prototype')
  return (
    <section className="stage">
      <h3>Prototype</h3>
      <AgentIndicator agents={working} />
      {s.prototypes.length === 0 && working.length === 0 && <p className="muted">No prototype yet.</p>}
      <div className="proto-grid">
        {s.prototypes.map(p => (
          <a key={p.url} className="proto-thumb proto-thumb-lg" href={p.url} target="_blank" rel="noreferrer">
            <span className="proto-frame"><iframe src={p.url} title={p.title} sandbox="" tabIndex={-1} /></span>
            <span>{p.title} ↗</span>
          </a>
        ))}
      </div>
      {s.prototypes.length > 0 && <p className="muted small">Ask for changes in the Side chat. Starting the spec approves every prototype you have not rejected there.</p>}
      {s.prototypes.length > 0 && !s.spec.draft && <Button className="btn btn-primary" disabled={s.agents.length > 0} onClick={() => actions.spec()}>Write the spec</Button>}
    </section>
  )
}

export function SpecPanel() {
  const s = useStore()
  const working = s.agents.filter(a => a.section === 'Spec')
  return (
    <section className="stage">
      <h3>Spec {s.spec.published && <span className="badge sync-ok">published {s.spec.published}</span>}</h3>
      <AgentIndicator agents={working} />
      {s.spec.draft && (
        <>
          <div className="doc"><Markdown text={s.spec.draft} /></div>
          {s.spec.published ? (
            <p className="small">Spec {s.spec.published} published; Idea moved to <code>has-spec</code>; glossary and ADR PR {s.spec.pr}.</p>
          ) : (
            <div className="stage-actions">
              <Button className="btn btn-approve" onClick={() => actions.approveSpec()}>Approve and publish</Button>
              <Button className="btn" onClick={() => (document.querySelector('.chat-entry [role="textbox"]') as HTMLElement | null)?.focus()}>Revise in the Side chat</Button>
            </div>
          )}
          {s.spec.published && !s.tickets.draft && <Button className="btn btn-primary" disabled={s.agents.length > 0} onClick={() => actions.tickets()}>Break into tickets</Button>}
        </>
      )}
    </section>
  )
}

export function TicketsPanel() {
  const s = useStore()
  const working = s.agents.filter(a => a.section === 'Tickets')
  const waves = [...new Set((s.tickets.draft ?? []).map(t => t.wave))]
  return (
    <section className="stage">
      <h3>Tickets {s.tickets.created && <span className="badge sync-ok">created</span>}</h3>
      <AgentIndicator agents={working} />
      {s.tickets.draft && (
        <>
          <div className="waves">
            {waves.map(wave => (
              <div key={wave} className="wave">
                <div className="wave-head">Wave {wave}</div>
                {s.tickets.draft!.filter(t => t.wave === wave).map(t => (
                  <Collapsible key={t.n} className="ticket">
                    <CollapsibleTrigger className="ticket-trigger"><span className="num">#{t.n}</span> {t.title}</CollapsibleTrigger>
                    <CollapsiblePanel className="ticket-body"><Markdown text={t.body} /></CollapsiblePanel>
                  </Collapsible>
                ))}
              </div>
            ))}
          </div>
          {!s.tickets.created ? (
            <div className="stage-actions">
              <Button className="btn btn-approve" onClick={() => actions.approveTickets()}>Approve and create</Button>
              <Button className="btn">Revise in the Side chat</Button>
            </div>
          ) : (
            s.build.startedAt === null && <Button className="btn btn-primary" onClick={() => actions.build()}>Build it</Button>
          )}
        </>
      )}
    </section>
  )
}

export function BuildDashboard({ compact }: { compact?: boolean }) {
  const s = useStore()
  const now = useNow()
  const b = s.build
  if (b.startedAt === null) return null
  const agents = s.agents.filter(a => a.section === 'Build')
  const total = (b.endedAt ?? now) - b.startedAt
  return (
    <section className={`stage build ${compact ? 'build-compact' : ''}`}>
      {!compact && <h3>Build {b.pr && <span className="badge sync-ok">PR {b.pr}</span>}</h3>}
      <div className="stats">
        <div className="stat"><span className="stat-n">{agents.length}</span><span className="stat-l">active agents</span></div>
        <div className="stat"><span className="stat-n add">+{b.added}</span><span className="stat-l">added</span></div>
        <div className="stat"><span className="stat-n del">-{b.removed}</span><span className="stat-l">removed</span></div>
        <div className="stat"><span className="stat-n">~{b.changed}</span><span className="stat-l">changed</span></div>
        <div className="stat"><span className="stat-n">{b.files}</span><span className="stat-l">files</span></div>
        <div className="stat"><span className="stat-n">{fmtTime(total)}</span><span className="stat-l">total{b.waitingMs > 0 ? `, ${fmtTime(b.waitingMs)} waiting on you` : ''}</span></div>
      </div>
      {!compact && <AgentIndicator agents={agents} idle={b.endedAt ? 'Finished. The Idea moved to uat.' : 'Idle'} />}
    </section>
  )
}

export function UatPanel() {
  const s = useStore()
  const working = s.agents.filter(a => a.section === 'UAT')
  const plan = s.uat.plan
  const failed = plan?.filter(step => step.result === 'fail') ?? []
  const allPass = !!plan && plan.every(step => step.result === 'pass')
  return (
    <section className="stage">
      <h3>UAT {s.uat.isMerged && <span className="badge sync-ok">merged, done</span>}</h3>
      <div className="stage-actions">
        <Button className="btn" disabled={!!plan || s.uat.isGenerating} onClick={() => actions.testPlan()}>Generate test plan</Button>
        <Button className="btn" onClick={() => actions.launch()}>Build and launch</Button>
        <Button className="btn btn-approve" disabled={!allPass || s.uat.isMerged} onClick={() => actions.merge()} title={allPass ? '' : 'Every step must pass first'}>Merge PR {s.build.pr}</Button>
      </div>
      <AgentIndicator agents={working} />
      {s.uat.launch && <pre className="launch-log">{s.uat.launch.join('\n')}</pre>}
      {plan && (
        <ol className="uat">
          {plan.map(step => (
            <li key={step.n} className={`uat-step uat-${step.result ?? 'none'}`}>
              <div className="uat-text">
                <span className="badge">{step.area}</span> <Markdown text={step.action} />
                <div className="muted small">Expected: <Markdown text={step.expected} /></div>
              </div>
              <ToggleGroup
                className="filter"
                aria-label={`Result of step ${step.n}`}
                value={step.result ? [step.result] : []}
                onValueChange={(value: string[]) => actions.uatResult(step.n, { result: (value[0] as 'pass' | 'fail' | undefined) ?? null })}
              >
                <Toggle value="pass" className="filter-item">Pass</Toggle>
                <Toggle value="fail" className="filter-item">Fail</Toggle>
              </ToggleGroup>
              {step.result === 'fail' && (
                <input className="input uat-note" aria-label={`What went wrong in step ${step.n}`} placeholder="What went wrong?" value={step.note} onChange={event => actions.uatResult(step.n, { note: event.target.value })} />
              )}
            </li>
          ))}
        </ol>
      )}
      {failed.length > 0 && <Button className="btn btn-danger" onClick={() => actions.sendFailures()}>Send {failed.length} {failed.length === 1 ? 'failure' : 'failures'} to Build</Button>}
      {plan && <p className="muted small">The plan and its results live in a comment on PR {s.build.pr}; ticking here edits that comment.</p>}
    </section>
  )
}

export const useRound = () => {
  const s = useStore()
  return { s, round: currentRound(s), past: s.rounds.filter(r => r.sent !== null) }
}
