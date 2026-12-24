// The UAT stage's Build and launch and Merge PR (Stage panels Interaction
// spec, on Idea #8; ticket #86). Build and launch shows the words it runs,
// runs the project's launch config from the Build's worktree and shows what
// it prints, with Stop; with none it offers to set up a launch command. A
// config only the Build's worktree declares (the Build may have written it)
// runs only once the user confirms its words. Merge PR asks first, merges only
// when the checks pass, and shows failing checks with an offer to send them
// back to Build. Built from the app's Button and Modal, ui-sdk's Field and
// Input, and AlertDialog as the flyout's Stop uses it.
import * as React from 'react'
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger } from '@ui-sdk/react/alert-dialog'
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'

import { useLaunch } from './api.ts'
import { ActionBar, Button, Modal } from './components.tsx'
import type { Launch, LaunchConfig, MergeProblem, PrCheck, SkillRun } from '../server/types.ts'

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

// A command's words as one line, quoted the way a saved command is read:
// a word with a space or a quote in it goes in the other kind of quotes.
export const commandLine = (argv: readonly string[]): string =>
  argv.map(word => (word !== '' && !/[\s"']/.test(word) ? word : word.includes('"') ? `'${word}'` : `"${word}"`)).join(' ')

const SOURCE_TEXT: Record<LaunchConfig['source'], string> = {
  'launch.json': "from the project's .claude/launch.json",
  settings: 'as saved for this project',
  build: "from the Build's worktree's .claude/launch.json",
}

// Asks the user to confirm the words of a config the Build declared.
function ConfirmLaunch({ config, open, onOpenChange, onConfirm }: { config: LaunchConfig; open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(isOpen, details) => {
        onOpenChange(isOpen)

        if (!isOpen && details.returnValue === 'confirm') {
          onConfirm()
        }
      }}
    >
      <AlertDialogBackdrop className="backdrop" />
      <AlertDialogContent className="dialog">
        <AlertDialogTitle className="dialog-title">Launch what the Build declared?</AlertDialogTitle>
        <AlertDialogDescription>
          Only the Build's worktree declares this launch config, so the Build may have written it. It runs outside any sandbox, with no further prompt:
        </AlertDialogDescription>
        <pre className="launch-argv">
          <code>{commandLine(config.argv)}</code>
        </pre>
        <div className="dialog-actions">
          <AlertDialogClose className="btn">Not now</AlertDialogClose>
          <AlertDialogClose className="btn btn-danger" value="confirm">
            Launch these words
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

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
  const [isConfirming, setConfirming] = React.useState(false)
  const config = view?.config ?? null
  const launched = view?.launch ?? null
  const isRunning = launched?.state === 'running'
  const onLaunch = () => {
    if (config === null) {
      setSettingUp(true)
    } else if (config.source === 'build') {
      setConfirming(true)
    } else {
      void launch(run, config)
    }
  }

  return (
    <div className="uat-launch">
      <ActionBar>
        <div className="stage-actions">
          <Button className="btn btn-small btn-primary" disabled={view === null || isRunning} onClick={onLaunch}>
            Build and launch
          </Button>
          {isRunning && (
            <Button className="btn btn-small btn-danger" onClick={() => void stop()}>
              Stop
            </Button>
          )}
        </div>
      </ActionBar>
      {view !== null &&
        (config === null ? (
          <p className="muted small">The project declares no launch config. Build and launch offers to set up a launch command.</p>
        ) : (
          <p className="muted small">
            Runs <code>{commandLine(config.argv)}</code> {SOURCE_TEXT[config.source]} in the Build's worktree.
          </p>
        ))}
      {config?.source === 'build' && (
        <p className="notice" role="note">
          The project itself declares no launch config: the Build may have written it. Build and launch asks you to confirm its words first.
        </p>
      )}
      {config !== null && config.build !== null && (
        <p className="notice" role="note">
          The Build's worktree declares other words in .claude/launch.json: <code>{commandLine(config.build)}</code>. They are not run.
        </p>
      )}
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
        onSave={async command => {
          const saved = await saveCommand(command)

          return saved !== null && (await launch(run, saved))
        }}
      />
      {config !== null && <ConfirmLaunch config={config} open={isConfirming} onOpenChange={setConfirming} onConfirm={() => void launch(run, config, true)} />}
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
          It merges only if its checks pass, at the commit they ran on, by the first merge method the repo allows. Then its branch and the Build's worktree are deleted, and the Idea moves to done.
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
      <ActionBar>
        <div className="stage-actions">
          <MergeButton pr={pr.number} isPending={isPending || run.state === 'working'} onMerge={() => void onMerge().then(setProblem)} />
        </div>
      </ActionBar>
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
