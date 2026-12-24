// The Setup run's draft (#97), in the modal's Rounds: each file it would
// write as a diff against the file as it is now (a new file is all
// additions), each command it would run, word for word, and Approve and
// Revise, as on a spec draft. Revise goes to the run as a Side chat message,
// and the agent answers with the whole draft again. Everything comes from
// the run's data, as the server checked and read it.
import * as React from 'react'

import { Button, DiffView } from './components.tsx'
import { editDiff } from './grooming.ts'
import { Revise } from './tickets.tsx'
import { shown } from '../server/commands.ts'
import { SETUP_WRITES, setupDraftOf } from '../server/shared.ts'
import type { SetupDraft, SkillRun } from '../server/types.ts'

// Where the draft stands, worked out from the run.
export type SetupDraftState =
  | { kind: 'draft'; draft: SetupDraft; isRevising: boolean }
  | { kind: 'writing'; draft: SetupDraft }
  | { kind: 'written'; draft: SetupDraft }

export const setupDraftState = (run: SkillRun): SetupDraftState | null => {
  const found = setupDraftOf(run)
  const last = run.turns.at(-1)

  if (found === null) {
    return null
  }

  if (found.isApproved) {
    return run.state === 'working' && last?.step === SETUP_WRITES ? { kind: 'writing', draft: found.draft } : { kind: 'written', draft: found.draft }
  }

  return { kind: 'draft', draft: found.draft, isRevising: run.state === 'working' && last !== undefined && last.aside !== null }
}

export function SetupDraftPanel({ run, path, who, isPending, onApprove, onRevise }: {
  run: SkillRun
  // The project's folder, where the writes land.
  path: string
  who: string
  isPending: boolean
  onApprove: () => void
  onRevise: (text: string) => void
}) {
  const state = setupDraftState(run)
  const [isRevising, setRevising] = React.useState(false)

  if (state === null) {
    return null
  }

  const { files, commands } = state.draft
  const line =
    state.kind === 'writing' ? `${who} is making the approved writes.` : state.kind === 'draft' && state.isRevising ? `${who} is revising the draft.` : null
  const canAct = state.kind === 'draft' && !state.isRevising && run.state === 'waiting'

  return (
    <section className="stage stage-setup-draft" aria-label="Setup draft">
      <h3>Setup draft {state.kind === 'written' && <span className="badge sync-ok">approved</span>}</h3>
      {line !== null && (
        <p className="muted loading" role="status">
          {line}
        </p>
      )}
      <p className="muted small">Approve writes these files in {path}, uncommitted, and runs these commands. Nothing is committed: no branch, no pull request.</p>
      {files.length === 0 && <p className="small">It writes no file.</p>}
      {files.map(({ path: file, before, contents }) => (
        <DiffView
          key={file}
          file={editDiff({ kind: 'doc-edit', path: file, before: before ?? '', after: contents })}
          mode="unified"
          comments={[]}
          label={`${before === null ? 'New file' : 'Changes to'} ${file}`}
        />
      ))}
      <h4 id="setup-commands">Commands</h4>
      {commands.length === 0 ? (
        <p className="small">It runs no command.</p>
      ) : (
        <ul className="setup-commands" aria-labelledby="setup-commands">
          {commands.map((argv, at) => (
            <li key={at}>
              <code>{shown(argv)}</code>
            </li>
          ))}
        </ul>
      )}
      {canAct && !isRevising && (
        <div className="stage-actions">
          <Button className="btn btn-small btn-primary" disabled={isPending} onClick={onApprove}>
            Approve and write
          </Button>
          <Button className="btn btn-small" disabled={isPending} onClick={() => setRevising(true)}>
            Revise
          </Button>
        </div>
      )}
      {canAct && isRevising && (
        <Revise
          isPending={isPending}
          onClose={() => setRevising(false)}
          onSend={text => {
            setRevising(false)
            onRevise(text)
          }}
        />
      )}
    </section>
  )
}
