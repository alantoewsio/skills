// The UAT stage's Build and launch and Merge PR (Stage panels Interaction
// spec, on Idea #8; ticket #86). Build and launch runs the project's launch
// config from the Build's worktree and shows what it prints, with Stop; with
// none it offers to set up a launch command. Merge PR asks first, merges only
// when the checks pass, and shows failing checks with an offer to send them
// back to Build. Built from the app's Button and Modal, ui-sdk's Field and
// Input, and AlertDialog as the flyout's Stop uses it.
import * as React from 'react'
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from '@ui-sdk/react/alert-dialog'
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'

import { useLaunch } from './api.ts'
import { Button, Modal } from './components.tsx'
import type { Launch, MergeProblem, PrCheck, SkillRun } from '../server/types.ts'

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

const endLine = (launch: Launch): string =>
  launch.state === 'running' ? 'Running in the worktree.' : launch.code === null ? 'Stopped.' : launch.code === 0 ? 'Ended.' : `Ended with exit code ${launch.code}.`

// Asks for a launch command when the project declares none.
function SetUpDialog({ open, onOpenChange, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; onSave: (command: string) => Promise<boolean> }) {
  const [command, setCommand] = React.useState('')
  const [isPending, setPending] = React.useState(false)

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Set up a launch command" description="The project has no .claude/launch.json. A command saved here runs from the Build's worktree, by its words, with no shell.">
      <form
        className="form"
        onSubmit={async event => {
          event.preventDefault()
          setPending(true)
          const isSaved = await onSave(command.trim())

          setPending(false)

          if (isSaved) {
            onOpenChange(false)
          }
        }}
      >
        <Field className="field">
          <FieldLabel className="field-label">Launch command</FieldLabel>
          <Input className="input" value={command} onChange={event => setCommand(event.target.value)} placeholder="npm run dev" required autoFocus />
          <FieldDescription className="field-desc">Saved for this project. Quotes keep spaces in one word.</FieldDescription>
        </Field>
        <div className="form-actions">
          <Button type="submit" className="btn btn-primary" data-pending={isPending ? '' : undefined} disabled={isPending || command.trim() === ''}>
            Save and launch
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function BuildAndLaunch({ slug, idea, run }: { slug: string; idea: number; run: SkillRun }) {
  const { view, launch, stop, saveCommand } = useLaunch(slug, idea)
  const [isSettingUp, setSettingUp] = React.useState(false)
  const config = view?.config ?? null
  const launched = view?.launch ?? null
  const isRunning = launched?.state === 'running'

  return (
    <div className="uat-launch">
      <div className="stage-actions">
        <Button className="btn btn-small btn-primary" disabled={view === null || isRunning} onClick={() => (config === null ? setSettingUp(true) : void launch(run))}>
          Build and launch
        </Button>
        {isRunning && (
          <Button className="btn btn-small btn-danger" onClick={() => void stop()}>
            Stop
          </Button>
        )}
      </div>
      {view !== null &&
        (config === null ? (
          <p className="muted small">The project declares no launch config. Build and launch offers to set up a launch command.</p>
        ) : (
          <p className="muted small">
            Runs <code>{config.name}</code> {config.source === 'launch.json' ? 'from .claude/launch.json' : 'as saved for this project'} in the Build's worktree.
          </p>
        ))}
      {launched !== null && (
        <>
          <p className="muted small" role="status">
            {endLine(launched)}
          </p>
          <pre className="launch-log" role="log" aria-label="Launch output">
            {launched.lines.join('\n')}
          </pre>
        </>
      )}
      <SetUpDialog
        open={isSettingUp}
        onOpenChange={setSettingUp}
        onSave={async command => (await saveCommand(command)) && (await launch(run))}
      />
    </div>
  )
}

function MergeButton({ pr, isPending, onMerge }: { pr: number; isPending: boolean; onMerge: () => void }) {
  return (
    <AlertDialog
      onOpenChange={(open, details) => {
        if (!open && details.returnValue === 'confirm') {
          onMerge()
        }
      }}
    >
      <AlertDialogTrigger className="btn btn-small btn-approve" disabled={isPending}>
        Merge PR #{pr}
      </AlertDialogTrigger>
      <AlertDialogBackdrop className="backdrop" />
      <AlertDialogContent className="dialog">
        <AlertDialogTitle className="dialog-title">Merge pull request #{pr}?</AlertDialogTitle>
        <AlertDialogDescription>
          It merges only if its checks pass, by the repo's default merge method. Then its branch and the Build's worktree are deleted, and the Idea moves to done.
        </AlertDialogDescription>
        <div className="dialog-actions">
          <AlertDialogClose className="btn">Not yet</AlertDialogClose>
          <AlertDialogClose className="btn btn-approve" value="confirm">
            Merge
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Checks({ pr, checks }: { pr: number; checks: readonly PrCheck[] }) {
  return (
    <ul className="uat-checks" aria-label={`Checks of #${pr}`}>
      {checks.map(one => (
        <li key={one.name} className={`uat-check is-${one.bucket}`}>
          <span className="badge">{one.bucket}</span> {one.link === '' ? one.name : <a href={one.link}>{one.name}</a>}
        </li>
      ))}
    </ul>
  )
}

export function UatActions({ slug, idea, run, isPending, onMerge, onSendChecks }: {
  slug: string
  idea: number
  run: SkillRun
  isPending: boolean
  onMerge: () => Promise<MergeProblem | null>
  onSendChecks: () => void
}) {
  const [problem, setProblem] = React.useState<MergeProblem | null>(null)
  const pr = run.pr ?? null

  if (pr === null) {
    return null
  }

  if (pr.mergedAt !== undefined) {
    return (
      <p role="status">
        Merged <a href={pr.url}>#{pr.number}</a>: its branch and worktree are gone, and the Idea is <span className="badge status-done">done</span>.
      </p>
    )
  }

  const failed = (problem?.checks ?? []).filter(one => one.bucket === 'fail' || one.bucket === 'cancel')

  return (
    <>
      <BuildAndLaunch slug={slug} idea={idea} run={run} />
      <div className="stage-actions">
        <MergeButton pr={pr.number} isPending={isPending || run.state === 'working'} onMerge={() => void onMerge().then(setProblem)} />
      </div>
      {problem !== null && (
        <div className="notice" role="alert">
          {problem.error}
        </div>
      )}
      {problem?.checks !== undefined && problem.checks.length > 0 && <Checks pr={pr.number} checks={problem.checks} />}
      {failed.length > 0 && (
        <Button
          className="btn btn-small btn-danger"
          disabled={isPending || run.state === 'working'}
          onClick={() => {
            setProblem(null)
            onSendChecks()
          }}
        >
          Send {plural(failed.length, 'failing check')} to Build
        </Button>
      )}
    </>
  )
}
