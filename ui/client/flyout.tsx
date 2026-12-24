// The grooming flyout (variation C of the prototype on Idea #8): it opens on
// the right of the page from Groom, runs the Idea's groom run, and keeps
// going when it is closed. Each widget follows its Interaction spec on #8:
// Flyout (page split), Section split, Question card, Side chat.
//
// The frame is meant to grow: each stage on the rail gets its panel, and the
// Rounds section, the Side chat and the footer take what later tickets add.
import * as React from 'react'
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from '@ui-sdk/react/alert-dialog'
import { createResizableController, Resizable, ResizableHandle, ResizablePanel } from '@ui-sdk/react/resizable'

import { useHarnesses, useIdeaRun, useSettings, useUatPlan } from './api.ts'
import { BUILD, BuildBand, BuildPanel, buildUnavailable, isBuildGoing, nextHarness } from './build.tsx'
import { UatActions } from './uat-actions.tsx'
import { ActionBarFoot, Button, ProjectFiles } from './components.tsx'
import { ComposerFilesContext } from './composer.tsx'
import { chatGroups, isCrossLayerOf, openRound, roundsOf, runningLookups, summaryOf } from './grooming.ts'
import { OpenRound, PastRound } from './questions.tsx'
import { href } from './router.ts'
import { hasPrototypes, isPrototypeBusy, PrototypeHref, PrototypePanel } from './prototype.tsx'
import { DiagramHref } from './diagram.tsx'
import { ChatField, SideChat } from './side-chat.tsx'
import { hasSpec, isSpecBusy, SpecPanel } from './spec.tsx'
import { MAPPING_LABEL, mappingFor } from './mapping.tsx'
import { SharedUnderstanding } from './summary.tsx'
import { chainOf, isEndedRun, nextStages, NextStepButtons } from './next-steps.tsx'
import type { NextStage, VisualChoice } from './next-steps.tsx'
import { hasTickets, isTicketsBusy, TicketsPanel } from './tickets.tsx'
import { PermissionModeMenu } from './permission-mode.tsx'
import { TokenFooter } from './token-footer.tsx'
import { hasUat, isUatBusy, UatPanel } from './uat.tsx'
import type { Answer, Attachment, Drafts, Project, SkillRun, StartProblem } from '../server/types.ts'

export const GROOM = 'groom'

// Below this width the flyout covers the page.
const NARROW = '(max-width: 899px)'

const useIsNarrow = (): boolean => {
  const query = React.useMemo(() => (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null), [])
  const [isNarrow, setNarrow] = React.useState(query?.matches ?? false)

  React.useEffect(() => {
    const changed = () => setNarrow(query?.matches ?? false)

    query?.addEventListener('change', changed)

    return () => query?.removeEventListener('change', changed)
  }, [query])

  return isNarrow
}

// The page, and the flyout beside it when one is open. Its width is saved
// for the project.
export function PageWithFlyout({ slug, flyout, children }: { slug: string; flyout: React.ReactNode | null; children: React.ReactNode }) {
  const isNarrow = useIsNarrow()

  if (flyout === null) {
    return <div className="page-only">{children}</div>
  }

  if (isNarrow) {
    return (
      <div className="page-only">
        {children}
        <aside className="flyout flyout-full">{flyout}</aside>
      </div>
    )
  }

  return (
    <Resizable className="page-split" autoSaveId={`grooming-flyout:${slug}`}>
      <ResizablePanel id="page" minSize="320px" className="page-panel">
        {children}
      </ResizablePanel>
      <ResizableHandle className="handle handle-v" aria-label="Resize the grooming flyout" />
      <ResizablePanel id="flyout" defaultSize={40} minSize="420px" className="flyout">
        {flyout}
      </ResizablePanel>
    </Resizable>
  )
}

// The stages down the flyout's left edge. Only those reached can be picked.
export type Stage = 'rounds' | 'prototype' | 'spec' | 'tickets' | 'build' | 'uat'

const STAGES: { key: Stage; icon: string; label: string }[] = [
  { key: 'rounds', icon: '?', label: 'Rounds' },
  { key: 'prototype', icon: '◧', label: 'Prototype' },
  { key: 'spec', icon: '¶', label: 'Spec' },
  { key: 'tickets', icon: '▦', label: 'Tickets' },
  { key: 'build', icon: '⚒', label: 'Build' },
  { key: 'uat', icon: '✔', label: 'UAT' },
]

// `doing` says what a busy stage is doing, when that is more than its
// own work, such as mapping the architecture before it.
function Rail({ reached, current, busy, doing = {}, onPick }: {
  reached: readonly Stage[]
  current: Stage
  busy: readonly Stage[]
  doing?: Partial<Record<Stage, string>>
  onPick: (stage: Stage) => void
}) {
  return (
    <nav className="rail" aria-label="Stages">
      {STAGES.map(stage => (
        <button
          key={stage.key}
          type="button"
          className={`rail-btn ${current === stage.key ? 'is-current' : ''}`}
          aria-label={stage.label}
          title={doing[stage.key] ?? stage.label}
          aria-current={current === stage.key ? 'step' : undefined}
          disabled={!reached.includes(stage.key)}
          onClick={() => onPick(stage.key)}
        >
          <span aria-hidden="true">{stage.icon}</span>
          {busy.includes(stage.key) && <span className="pulse rail-pulse" aria-hidden="true" />}
        </button>
      ))}
    </nav>
  )
}

// `foot` stays below the scrolling content, as the header stays above it.
// With `hasActionBar`, the body's ActionBar rows render into that foot too.
export type SectionContent = { title: string; extra?: React.ReactNode; body: React.ReactNode; foot?: React.ReactNode; hasActionBar?: boolean }

// Two sections, one over the other, split by a handle; each collapses to its
// header, which stays pinned above its own scrolling content. The split is
// saved under `saveKey`.
export function Sections({ saveKey, top, bottom }: { saveKey: string; top: SectionContent; bottom: SectionContent }) {
  const [split] = React.useState(createResizableController)
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({})
  const [feet, setFeet] = React.useState<Record<string, HTMLElement | null>>({})
  const read = () => setCollapsed({ top: split.isCollapsed('top'), bottom: split.isCollapsed('bottom') })
  // One ref per foot, kept across renders, so each is set once.
  const [footAt] = React.useState(() => {
    const at = (id: 'top' | 'bottom') => (element: HTMLDivElement | null) => setFeet(was => (was[id] === element ? was : { ...was, [id]: element }))

    return { top: at('top'), bottom: at('bottom') }
  })

  const section = (id: 'top' | 'bottom', { title, extra, body, foot, hasActionBar = false }: SectionContent) => {
    const isCollapsed = collapsed[id] === true

    return (
      <section className="section-inner" aria-label={title}>
        <div className="section-head">
          <button
            type="button"
            className="btn btn-ghost btn-small section-toggle"
            aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${title}`}
            aria-expanded={!isCollapsed}
            onClick={() => {
              if (isCollapsed) {
                split.expand(id)
              } else {
                split.collapse(id)
              }

              read()
            }}
          >
            <span aria-hidden="true">{isCollapsed ? '▸' : '▾'}</span>
          </button>
          <span className="section-title">{title}</span>
          {extra}
        </div>
        <div className="section-scroll">{hasActionBar ? <ActionBarFoot value={feet[id] ?? null}>{body}</ActionBarFoot> : body}</div>
        <div className={`section-foot ${hasActionBar ? 'action-bar' : ''}`} ref={footAt[id]} hidden={isCollapsed}>
          {foot}
        </div>
      </section>
    )
  }

  return (
    <Resizable orientation="vertical" className="fly-split" autoSaveId={saveKey} controller={split} onLayoutCommit={read}>
      <ResizablePanel id="top" defaultSize={75} minSize={20} collapsible collapsedSize="34px" className="section">
        {section('top', top)}
      </ResizablePanel>
      <ResizableHandle className="handle handle-h" aria-label={`Resize ${top.title} and ${bottom.title}`} />
      <ResizablePanel id="bottom" defaultSize={25} minSize={12} collapsible collapsedSize="34px" className="section">
        {section('bottom', bottom)}
      </ResizablePanel>
    </Resizable>
  )
}

// What Stop asks before it ends a run, and its confirming button.
export type StopWording = { title: string; description: string; confirm: string }

const GROOM_STOP: StopWording = { title: 'Stop grooming?', description: 'The run ends here. Its Rounds stay saved, and Groom starts a new one.', confirm: 'Stop grooming' }
const BUILD_STOP: StopWording = { title: 'Stop the Build?', description: 'The Build ends here, with everything it started. Its worktree stays as it is.', confirm: 'Stop the Build' }

// Stop asks first: a run is never ended by accident.
export function StopButton({ onStop, wording = GROOM_STOP }: { onStop: () => void; wording?: StopWording }) {
  return (
    <AlertDialog
      onOpenChange={(open, details) => {
        if (!open && details.returnValue === 'confirm') {
          onStop()
        }
      }}
    >
      <AlertDialogTrigger className="btn btn-small btn-danger">Stop</AlertDialogTrigger>
      <AlertDialogBackdrop className="backdrop" />
      <AlertDialogContent className="dialog">
        <AlertDialogTitle className="dialog-title">{wording.title}</AlertDialogTitle>
        <AlertDialogDescription>{wording.description}</AlertDialogDescription>
        <div className="dialog-actions">
          <AlertDialogClose className="btn">Keep going</AlertDialogClose>
          <AlertDialogClose className="btn btn-danger" value="confirm">
            {wording.confirm}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// A run's Rounds: those answered, then the open one, whose answers so far
// go to `given` as the user gives them (for the Side chat to save).
export function RunRounds({ run, isPending, given, onDraft, onSubmit }: {
  run: SkillRun
  isPending: boolean
  given: React.RefObject<Drafts | null>
  onDraft: (drafts: Drafts) => Promise<boolean>
  onSubmit: (answers: Answer[], saved: Promise<unknown>) => void
}) {
  const open = openRound(run)

  return (
    <>
      {roundsOf(run).filter(round => round.sent !== null).map(round => (
        <PastRound key={round.n} round={round} />
      ))}
      {open !== undefined && (
        <OpenRound
          key={`${run.id}/${run.turns.length}`}
          round={open}
          isPending={isPending}
          onGiven={drafts => {
            given.current = drafts
          }}
          onDraft={onDraft}
          onSubmit={onSubmit}
        />
      )}
    </>
  )
}

// What the Rounds section says when no Round is open.
const stateLine = (run: SkillRun, who: string): string | null => {
  switch (run.state) {
    case 'working':
      return roundsOf(run).length === 0 ? `${who} is reading the Idea for the first Round.` : `${who} is working on the next Round.`
    case 'interrupted':
      return 'The server stopped while the run was working. Retry goes on from there.'
    case 'failed':
      return `The run failed: ${run.turns.at(-1)?.error?.message ?? 'no reason was given'}`
    case 'finished':
      return 'The grooming is finished.'
    case 'stopped':
    case 'declined':
      return 'This grooming was stopped. Groom starts a new one.'
    default:
      return null
  }
}

// Why the last click started nothing. When the server first asks about
// billing, `anyway` sends it again with the user's yes.
export type Problem = StartProblem | { reason?: undefined; error: string }
export type Trouble = Problem & { anyway?: () => void }

// Runs `work` with the user's yes to billing, or without it first, and keeps
// why it started nothing (`trouble`) and whether it is under way.
export const useDuring = () => {
  const [trouble, setTrouble] = React.useState<Trouble | null>(null)
  const [isPending, setPending] = React.useState(false)

  const during = async (work: (isBillingAccepted: boolean) => Promise<Problem | null | boolean>, isBillingAccepted = false): Promise<void> => {
    setPending(true)
    setTrouble(null)
    const problem = await work(isBillingAccepted)

    setTrouble(typeof problem === 'object' && problem !== null ? { ...problem, ...(problem.reason === 'billing' ? { anyway: () => void during(work, true) } : {}) } : null)
    setPending(false)
  }

  return { trouble, isPending, during }
}

// Why the last click started nothing, with Settings when that is where to
// fix it, and Go on anyway for the billing question.
export function TroubleNotice({ trouble, slug, isPending }: { trouble: Trouble | null; slug: string; isPending: boolean }) {
  return (
    trouble !== null && (
      <div className="notice" role="alert">
        {trouble.error} {trouble.reason === 'off' || trouble.reason === 'not-ready' ? <a href={href(slug, 'settings')}>Settings</a> : null}
        {trouble.anyway !== undefined && (
          <div className="run-actions">
            <Button className="btn btn-small" disabled={isPending} onClick={trouble.anyway}>
              Go on anyway
            </Button>
          </div>
        )}
      </div>
    )
  )
}

// A next stage the flyout was opened to start, from the Idea page. `n`
// tells one click from the next for the same stage.
export type FlyoutIntent = { stage: NextStage; n: number }

export function GroomingFlyout({ project, idea, isStarting, intent = null, onClose }: {
  project: Project
  idea: number
  // Opened from Groom: start a groom run unless one is going.
  isStarting: boolean
  // Opened from a next step's button: start that stage, on its screen.
  intent?: FlyoutIntent | null
  onClose: () => void
}) {
  const { run: latest, earlier, tokens, isLoaded, start, stop, retry, answer, draft, say, step, mergeDocs, permit, merge, sendChecks, attach, attachmentHref, prototypeHref, diagramHref } = useIdeaRun(project.slug, idea, GROOM)
  const { data: harnesses } = useHarnesses()
  const { data: settings, change: changeSettings } = useSettings(project.slug)
  const { trouble, isPending, during } = useDuring()
  const [stage, setStage] = React.useState<Stage>('rounds')
  // Include architecture visuals as the user flipped it; null keeps the
  // default, on for a Cross-layer change.
  const [visualChoice, setVisualChoice] = React.useState<boolean | null>(null)
  const title = React.useRef<HTMLHeadingElement>(null)
  const hasStarted = React.useRef(false)
  // The open Round's drafts as they are now, for the Side chat to save.
  const given = React.useRef<Drafts | null>(null)
  const name = project.ideas.find(one => one.id === idea)?.name ?? ''
  const status = project.ideas.find(one => one.id === idea)?.status ?? 'new'
  // The Build, when the chain has gone on from grooming to one; the groom
  // run is then the one before it. They show as consecutive stages.
  const { run, build } = chainOf(latest, earlier, GROOM, BUILD)
  // Another skill's unfinished run keeps the Idea: an Idea has one at a time.
  const isOther = latest !== null && latest.skill !== GROOM && build === null && !isEndedRun(latest)
  const who = harnesses?.find(one => one.id === run?.harness)?.name ?? 'The agent'
  const builder = harnesses?.find(one => one.id === build?.harness)
  // The harness a new run would start with, as the server picks it.
  const nextRunHarness = nextHarness(settings, harnesses)
  const cantBuild = buildUnavailable(nextRunHarness)
  // The Permission mode is that harness's. With none settled (both installed
  // and none chosen, or none installed) no run can start, and there is none.
  const modeHarness = harnesses?.find(one => one.id === nextRunHarness) ?? null
  // The Build's UAT plan, read again as its turns go by.
  const uat = useUatPlan(project.slug, idea, build !== null && hasUat(build) ? `${build.turns.length}:${build.state}` : null)

  // A Build that starts, or is there on opening, is the stage shown.
  React.useEffect(() => {
    if (build !== null) {
      setStage('build')
    }
  }, [build?.id])

  // Opening puts focus on the title.
  React.useEffect(() => {
    title.current?.focus()
  }, [idea])

  const begin = () => during(isBillingAccepted => start(isBillingAccepted))

  React.useEffect(() => {
    const isGoing = (run !== null && !isEndedRun(run)) || (build !== null && !isEndedRun(build))

    if (isStarting && isLoaded && !hasStarted.current && !isGoing && !isOther) {
      hasStarted.current = true
      void begin()
    }
  }, [isStarting, isLoaded, run?.id, run?.state, build?.id, isOther])

  const open = run === null ? undefined : openRound(run)
  const line = run === null ? null : stateLine(run, who)
  const canRetry = run?.state === 'interrupted' || run?.state === 'failed'
  const summary = run === null ? null : summaryOf(run)
  // Files pasted or dropped into an answer, or the Side chat, go with the run.
  const composerFiles = run === null || isEndedRun(run) ? null : { attach: (file: File) => attach(run, file), hrefOf: (file: Attachment) => attachmentHref(run, file) }
  const reached: Stage[] =
    run === null ? ['rounds'] : ['rounds', ...(hasPrototypes(run) ? ['prototype' as const] : []), ...(hasSpec(run) ? ['spec' as const] : []), ...(hasTickets(run) ? ['tickets' as const] : [])]
  // Lookups still running keep the Rounds stage busy after the turn ends.
  const busy: Stage[] =
    run === null
      ? []
      : run.state === 'working'
        ? isPrototypeBusy(run)
          ? ['prototype']
          : isSpecBusy(run)
            ? ['spec']
            : isTicketsBusy(run)
              ? ['tickets']
              : ['rounds']
        : runningLookups(run.turns.at(-1)).length > 0
          ? ['rounds']
          : []
  // The visual step the architecture is being mapped for, if any.
  const mapping = run === null ? null : mappingFor(run)
  // A spec that ran decides the tickets: visual after a visual spec. With
  // none, the switch does, as it does for the spec.
  const specTurn = run?.turns.findLast(turn => turn.step === 'spec')
  const isVisualOn = visualChoice ?? (run !== null && isCrossLayerOf(run))
  const writeSpec = () => {
    if (run !== null) {
      setStage('spec')
      void during(isBillingAccepted => step(run, 'spec', isBillingAccepted, { isVisual: isVisualOn }))
    }
  }
  const buildPrototypes = () => {
    if (run !== null) {
      setStage('prototype')
      void during(isBillingAccepted => step(run, 'prototype', isBillingAccepted))
    }
  }
  const breakIntoTickets = () => {
    if (run !== null) {
      setStage('tickets')
      void during(isBillingAccepted => step(run, 'tickets', isBillingAccepted, { isVisual: specTurn === undefined ? isVisualOn : specTurn.isVisual === true }))
    }
  }

  const buildIt = () => {
    setStage('build')
    void during(isBillingAccepted => start(isBillingAccepted, BUILD))
  }
  const handlers: Record<NextStage, () => void> = { prototype: buildPrototypes, spec: writeSpec, tickets: breakIntoTickets, build: buildIt }
  // The next stages that can start now, the same on every stage screen.
  const next: Partial<Record<NextStage, () => void>> = Object.fromEntries(nextStages(run, build, status).map(key => [key, handlers[key]]))
  const unavailable: Partial<Record<NextStage, string>> = cantBuild === null || next.build === undefined ? {} : { build: cantBuild }
  // The switch shows while its choice is still open: the spec can start, or
  // the tickets can with no spec to follow.
  const visual: VisualChoice | undefined = next.spec !== undefined || (next.tickets !== undefined && specTurn === undefined) ? { isOn: isVisualOn, onChange: setVisualChoice } : undefined
  const nextButtons = (except: NextStage) => <NextStepButtons next={next} unavailable={unavailable} except={except} isBusy={isPending} visual={visual} />

  // Opened from a next step's button: start it once the run is read, if it
  // still can. It can't when the run has moved on meanwhile, and then the
  // flyout only opens.
  const acted = React.useRef<number | null>(null)

  React.useEffect(() => {
    if (intent === null || !isLoaded || acted.current === intent.n) {
      return
    }

    acted.current = intent.n

    if (next[intent.stage] !== undefined && unavailable[intent.stage] === undefined) {
      next[intent.stage]?.()
    } else if (reached.includes(intent.stage)) {
      setStage(intent.stage)
    }
  }, [intent?.n, isLoaded])

  // The run takes a message while a Round is open, and queues one while it works.
  const canSay = run?.state === 'waiting' || run?.state === 'working'

  // Sends with the open Round's drafts, which it saves and never submits.
  const sayToRun = async (text: string, attachments: Attachment[] = []): Promise<boolean> => {
    if (run === null) {
      return false
    }

    const answers = open === undefined ? [] : (given.current ?? open.turn.drafts)
    let isTaken = false

    await during(async isBillingAccepted => {
      const taken = await say(run, text, answers, isBillingAccepted, attachments)

      isTaken = taken === true

      return typeof taken === 'boolean' ? null : taken
    })

    return isTaken
  }

  const roundsBody = (
    <>
      {isOther && <p className="notice">This Idea has a {latest.skill} run that hasn't ended. End it on the Idea's page before grooming.</p>}
      <TroubleNotice trouble={trouble} slug={project.slug} isPending={isPending} />
      {summary !== null && (
        <SharedUnderstanding
          summary={summary}
          isBusy={run?.state === 'working' || isPending}
          // Once Build has started, the groom run is over: it goes on there.
          next={next}
          unavailable={unavailable}
          visual={visual}
        />
      )}
      {run === null && !isOther && trouble === null && <p className="muted">{isLoaded ? 'Starting the grooming…' : 'Reading the run…'}</p>}
      {run !== null && (
        <RunRounds
          run={run}
          isPending={isPending}
          given={given}
          onDraft={drafts => draft(run, drafts)}
          onSubmit={(answers, saved) =>
            void during(async isBillingAccepted => {
              await saved

              return answer(run, answers, isBillingAccepted)
            })
          }
        />
      )}
      {line !== null && (
        <p className={`muted ${run?.state === 'working' ? 'loading' : ''}`} role="status">
          {line}
        </p>
      )}
      {run !== null && canRetry && (
        <Button className="btn btn-small btn-primary" disabled={isPending} onClick={() => void during(isBillingAccepted => retry(run, isBillingAccepted))}>
          Retry
        </Button>
      )}
    </>
  )

  const troubleNotice = trouble !== null && (
    <div className="notice" role="alert">
      {trouble.error}
      {trouble.anyway !== undefined && (
        <div className="run-actions">
          <Button className="btn btn-small" disabled={isPending} onClick={trouble.anyway}>
            Go on anyway
          </Button>
        </div>
      )}
    </div>
  )
  const retryButton = run !== null && canRetry && (
    <Button className="btn btn-small btn-primary" disabled={isPending} onClick={() => void during(isBillingAccepted => retry(run, isBillingAccepted))}>
      Retry
    </Button>
  )

  const specBody =
    run === null ? null : (
      <>
        {troubleNotice}
        <SpecPanel
          run={run}
          who={who}
          isPending={isPending}
          onApprove={() => void during(isBillingAccepted => step(run, 'create-spec', isBillingAccepted))}
          onRevise={text => void sayToRun(text)}
          onRetryMerge={() => void during(async () => (await mergeDocs(run), null))}
        />
        {nextButtons('spec')}
        {retryButton}
      </>
    )

  const ticketsBody =
    run === null ? null : (
      <>
        {troubleNotice}
        <TicketsPanel
          run={run}
          who={who}
          isPending={isPending}
          onApprove={() => void during(isBillingAccepted => step(run, 'create-tickets', isBillingAccepted))}
          onRevise={text => void sayToRun(text)}
          onRetryMerge={() => void during(async () => (await mergeDocs(run), null))}
        />
        {nextButtons('tickets')}
        {retryButton}
      </>
    )
  const prototypeBody =
    run === null ? null : (
      <>
        {troubleNotice}
        <PrototypePanel run={run} who={who} />
        {nextButtons('prototype')}
        {retryButton}
      </>
    )
  const isPrototype = stage === 'prototype' && run !== null
  const isTickets = stage === 'tickets' && run !== null
  const isSpec = stage === 'spec' && run !== null

  return (
    <div className="fly">
      <header className="fly-head">
        <h2 tabIndex={-1} ref={title}>
          Grooming <span className="num">#{idea}</span> <span className="muted">{name}</span>
        </h2>
        <div className="fly-head-actions">
          {run !== null && !isEndedRun(run) && <StopButton onStop={() => void during(() => stop(run))} />}
          {build !== null && !isEndedRun(build) && <StopButton wording={BUILD_STOP} onStop={() => void during(() => stop(build))} />}
          <Button className="btn btn-small" onClick={onClose} title="Close the flyout. The run keeps going.">
            Close
          </Button>
        </div>
      </header>
      <div className="fly-body">
        <Rail
          reached={build === null ? reached : [...reached, 'build', ...(hasUat(build) ? ['uat' as const] : [])]}
          current={stage}
          busy={build?.state === 'working' ? [...busy, isUatBusy(build) ? 'uat' : 'build'] : busy}
          doing={mapping === null ? {} : { [mapping]: MAPPING_LABEL }}
          onPick={setStage}
        />
        {/* Images in replies may show the project's own files. */}
        <ProjectFiles value={project.slug}>
          <ComposerFilesContext value={composerFiles}>
            <PrototypeHref value={prototypeHref}>
            <DiagramHref value={diagramHref}>
                <Sections
                  saveKey={`grooming-split:${project.slug}`}
                  top={{
                    // Each stage's main actions stay in view, pinned to the foot.
                    hasActionBar: true,
                    ...(stage === 'uat' && build !== null && hasUat(build)
                      ? {
                          title: 'UAT',
                          body: (
                            <>
                              {trouble !== null && (
                                <div className="notice" role="alert">
                                  {trouble.error}
                                  {trouble.anyway !== undefined && (
                                    <div className="run-actions">
                                      <Button className="btn btn-small" disabled={isPending} onClick={trouble.anyway}>
                                        Go on anyway
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              )}
                              <UatPanel
                                run={build}
                                who={builder?.name ?? 'The agent'}
                                plan={uat.plan}
                                error={uat.error}
                                isPending={isPending}
                                onGenerate={() => void during(isBillingAccepted => step(build, 'uat-plan', isBillingAccepted))}
                                onMark={(n, result, note) => void uat.mark(build, n, result, note)}
                                onSendFailures={() => void during(isBillingAccepted => step(build, 'uat-failures', isBillingAccepted))}
                              />
                              <UatActions
                                slug={project.slug}
                                idea={idea}
                                run={build}
                                isPending={isPending}
                                onMerge={() => merge(build)}
                                onSendChecks={() => {
                                  setStage('build')
                                  void during(isBillingAccepted => sendChecks(build, isBillingAccepted))
                                }}
                              />
                            </>
                          ),
                        }
                      : stage === 'build' && build !== null
                      ? {
                          title: 'Build',
                          body: (
                            <>
                              {trouble !== null && (
                                <div className="notice" role="alert">
                                  {trouble.error}
                                </div>
                              )}
                              <BuildPanel
                                run={build}
                                who={builder?.name ?? 'The agent'}
                                modes={builder?.permissionModes ?? null}
                                isPending={isPending}
                                onPermit={(prompt, allow) => void during(() => permit(build, prompt, allow))}
                                onRetry={() => void during(isBillingAccepted => retry(build, isBillingAccepted))}
                              />
                            </>
                          ),
                        }
                      : isTickets
                        ? { title: 'Tickets', body: ticketsBody }
                        : isSpec
                          ? { title: 'Spec', body: specBody }
                          : isPrototype
                            ? { title: 'Prototype', body: prototypeBody }
                            : { title: 'Rounds', extra: open === undefined ? undefined : <span className="muted small">Round {open.n}</span>, body: roundsBody }),
                  }}
                  bottom={{
                    title: 'Side chat',
                    body: <SideChat groups={run === null ? [] : chatGroups(run)} isEnded={run !== null && isEndedRun(run)} />,
                    foot: <ChatField isWorking={run?.state === 'working'} isDisabled={!canSay} onSend={sayToRun} />,
                  }}
                />
            </DiagramHref>
            </PrototypeHref>
          </ComposerFilesContext>
        </ProjectFiles>
      </div>
      {build !== null && isBuildGoing(build) && stage !== 'build' && <BuildBand run={build} who={builder?.name ?? 'The agent'} onShow={() => setStage('build')} />}
      <TokenFooter
        tokens={tokens}
        idea={idea}
        end={
          modeHarness !== null && settings !== null ? (
            <PermissionModeMenu
              harness={modeHarness}
              settings={settings}
              onPick={(id, mode) => void changeSettings({ scope: 'project', permissionModes: { [id]: mode } }, `Build runs here now start in ${modeHarness.permissionModes.choices.find(one => one.id === mode)?.label ?? mode}.`)}
            />
          ) : null
        }
      />
    </div>
  )
}
