// The Status page's setup button and the Setup run's modal (#96): the
// shipped /setup-dev-skills, run for the project through the harness chosen
// in Settings, its findings in the Side chat and its questions as Rounds.
// The modal reuses the flyout's Sections, Rounds, Side chat and Stop; closing
// it never stops the run, and the button resumes it where it was. A run ends
// on the list of what its writes came to (#99), and the project is read
// again, as the server has worked its repo out again.
import * as React from 'react'

import { invalidate, useHarnesses, useProjectRun } from './api.ts'
import { Button, Modal, ProjectFiles } from './components.tsx'
import { ComposerFilesContext } from './composer.tsx'
import { RunRounds, Sections, StopButton, TroubleNotice, useDuring } from './flyout.tsx'
import type { StopWording } from './flyout.tsx'
import { chatGroups, openRound, roundsOf } from './grooming.ts'
import { isEndedRun } from './next-steps.tsx'
import { useLanding } from './router.ts'
import { SETUP_BUTTON, SetupNotes } from './setup-notes.tsx'
import { SetupDraftPanel, setupDraftState } from './setup-draft.tsx'
import { SetupEndList } from './setup-end.tsx'
import { ChatField, SideChat } from './side-chat.tsx'
import { fmtTokens } from './token-footer.tsx'
import { SETUP_WRITES } from '../server/shared.ts'
import type { Attachment, Drafts, Project, SkillRun, Tokens } from '../server/types.ts'

// The registry entry a Setup run runs.
export const SETUP = 'setup'
const TITLE = 'Set up dev skills'

const SETUP_STOP: StopWording = {
  title: 'Stop setup?',
  description: 'The Setup run ends here, and nothing it found is written. The setup button starts a new one.',
  confirm: 'Stop setup',
}

// What the Rounds section says when no Round is open.
const stateLine = (run: SkillRun, who: string): string | null => {
  switch (run.state) {
    case 'working':
      return roundsOf(run).length === 0 ? `${who} is reading the project for the first Round.` : `${who} is working on the next Round.`
    case 'interrupted':
      return 'The server stopped while the run was working. Retry goes on from there.'
    case 'failed':
      return `The run failed: ${run.turns.at(-1)?.error?.message ?? 'no reason was given'}`
    case 'finished':
      return 'The setup is finished.'
    case 'stopped':
    case 'declined':
      return 'This setup was stopped. The setup button starts a new one.'
    default:
      return null
  }
}

// Whether the Setup modal is open, kept for the tab so a reload opens it
// again. What had focus when it opened gets it back when it closes.
const useSetupOpen = (slug: string) => {
  const key = `setup-open:${slug}`
  const [isOpen, setOpen] = React.useState(() => sessionStorage.getItem(key) === '1')
  const opener = React.useRef<HTMLElement | null>(null)

  return {
    isOpen,
    show: () => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      sessionStorage.setItem(key, '1')
      setOpen(true)
    },
    close: () => {
      sessionStorage.removeItem(key)
      setOpen(false)
      requestAnimationFrame(() => opener.current?.isConnected && opener.current.focus())
    },
  }
}

type SetupRun = ReturnType<typeof useProjectRun>

// The button's words and weight, from the tracker problem and the run slot.
const buttonOf = (project: Project, run: SkillRun | null): { label: string; isPrimary: boolean } =>
  run !== null && !isEndedRun(run)
    ? { label: 'Setup in progress: resume', isPrimary: true }
    : project.trackerProblem !== null
      ? { label: TITLE, isPrimary: true }
      : { label: 'Re-run setup', isPrimary: false }

// The tracker problem, if the project has one, and the setup button beside
// it; and the Setup run's modal.
export function SetupSection({ project }: { project: Project }) {
  const setup = useProjectRun(project.slug, SETUP)
  const modal = useSetupOpen(project.slug)
  const { trouble, isPending, during } = useDuring()
  const { label, isPrimary } = buttonOf(project, setup.run)

  // The Ideas pages' tracker problem links here.
  useLanding(SETUP_BUTTON, setup.isLoaded)

  // Once the approved writes are made, the tracker doc may be there and the
  // project may have a remote, so every resource is read again: the tracker
  // problem and the button follow.
  const isWriting = setup.run?.state === 'working' && setup.run.turns.at(-1)?.step === SETUP_WRITES
  const wasWriting = React.useRef(isWriting)

  React.useEffect(() => {
    if (wasWriting.current && !isWriting) {
      invalidate()
    }

    wasWriting.current = isWriting
  }, [isWriting])

  const begin = () => {
    modal.show()

    // An unfinished run is resumed, never started again.
    if (setup.run === null || isEndedRun(setup.run)) {
      void during(isBillingAccepted => setup.start(isBillingAccepted))
    }
  }

  return (
    <div className="setup">
      {project.trackerProblem !== null && <p className="notice">{project.trackerProblem}</p>}
      {/* Its state is known once the run slot is read. */}
      {setup.isLoaded && (
        <Button id={SETUP_BUTTON} className={`btn ${isPrimary ? 'btn-primary' : 'btn-small'}`} onClick={begin}>
          {label}
        </Button>
      )}
      <Modal open={modal.isOpen} onOpenChange={open => (open ? modal.show() : modal.close())} title={TITLE}>
        <SetupRunView project={project} setup={setup} trouble={<TroubleNotice trouble={trouble} slug={project.slug} isPending={isPending} />} isPending={isPending} during={during} />
      </Modal>
    </div>
  )
}

// The Setup run in the modal: Stop, the Rounds over the Side chat, and what
// it used.
function SetupRunView({ project, setup, trouble, isPending, during }: {
  project: Project
  setup: SetupRun
  trouble: React.ReactNode
  isPending: boolean
  during: ReturnType<typeof useDuring>['during']
}) {
  const { run, tokens, isLoaded, stop, retry, answer, draft, say, step, attach, attachmentHref } = setup
  const { data: harnesses } = useHarnesses()
  // The open Round's drafts as they are now, for the Side chat to save.
  const given = React.useRef<Drafts | null>(null)
  const who = harnesses?.find(one => one.id === run?.harness)?.name ?? 'The agent'
  const open = run === null ? undefined : openRound(run)
  // The draft's own line says what happens to it.
  const drafted = run === null ? null : setupDraftState(run)
  const line = run === null || drafted?.kind === 'writing' || (drafted?.kind === 'draft' && drafted.isRevising) ? null : stateLine(run, who)
  const canRetry = run?.state === 'interrupted' || run?.state === 'failed'
  const canSay = run?.state === 'waiting' || run?.state === 'working'
  const composerFiles = run === null || isEndedRun(run) ? null : { attach: (file: File) => attach(run, file), hrefOf: (file: Attachment) => attachmentHref(run, file) }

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

  const rounds = (
    <>
      <SetupNotes project={project} run={run} />
      {trouble}
      {run === null && <p className="muted">{isLoaded ? 'Starting setup…' : 'Reading the run…'}</p>}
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
      {run !== null && (
        <SetupDraftPanel
          run={run}
          path={project.path}
          who={who}
          isPending={isPending}
          onApprove={() => void during(isBillingAccepted => step(run, SETUP_WRITES, isBillingAccepted))}
          onRevise={text => void sayToRun(text)}
        />
      )}
      {run !== null && <SetupEndList run={run} />}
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

  return (
    <div className="fly setup-run">
      <div className="fly-head">
        <span className="muted small">Runs /setup-dev-skills in {project.path}. Closing this leaves it going.</span>
        <div className="fly-head-actions">{run !== null && !isEndedRun(run) && <StopButton wording={SETUP_STOP} onStop={() => void during(() => stop(run))} />}</div>
      </div>
      <div className="fly-body">
        <ProjectFiles value={project.slug}>
          <ComposerFilesContext value={composerFiles}>
            <Sections
              saveKey={`setup-split:${project.slug}`}
              top={{ title: 'Rounds', extra: open === undefined ? undefined : <span className="muted small">Round {open.n}</span>, body: rounds }}
              bottom={{
                title: 'Side chat',
                body: <SideChat groups={run === null ? [] : chatGroups(run)} isEnded={run !== null && isEndedRun(run)} />,
                foot: <ChatField isWorking={run?.state === 'working'} isDisabled={!canSay} onSend={sayToRun} />,
              }}
            />
          </ComposerFilesContext>
        </ProjectFiles>
      </div>
      <SetupTokens tokens={tokens} />
    </div>
  )
}

// What the Setup run used, counted on its own.
function SetupTokens({ tokens }: { tokens: Tokens | null }) {
  const used = tokens ?? { input: 0, output: 0, cacheRead: 0 }

  return (
    <footer className="fly-foot">
      <span className="tokens">
        <strong>{fmtTokens(used.input + used.output)} tokens</strong>{' '}
        <span className="muted">
          ({fmtTokens(used.input)} in, {fmtTokens(used.output)} out) + {fmtTokens(used.cacheRead)} cache reads
        </span>
      </span>
      <span className="muted small">for this setup</span>
    </footer>
  )
}
