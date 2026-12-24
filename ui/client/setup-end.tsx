// The list a Setup run ends on (#99): what its approved writes came to, as
// the server saw them, never as the agent tells it. Files written, labels
// created, the other commands run, and every failure with its error, such
// as a label create that GitHub refused. Nothing is committed, and nothing
// here offers to.
import * as React from 'react'

import { setupEndOf } from '../server/shared.ts'
import type { SkillRun } from '../server/types.ts'

// One write: its name, the word for how it went, and the error when it failed.
function Outcome({ name, word, isFailed, error }: { name: string; word: string; isFailed: boolean; error?: string | null }) {
  return (
    <li className={isFailed ? 'is-failed' : undefined}>
      <code>{name}</code> <span className={`badge ${isFailed ? 'badge-failed' : 'sync-ok'}`}>{word}</span>
      {error != null && error !== '' && <pre className="setup-error">{error}</pre>}
    </li>
  )
}

function Outcomes({ id, title, children }: { id: string; title: string; children: React.ReactNode[] }) {
  if (children.length === 0) {
    return null
  }

  return (
    <>
      <h4 id={id}>{title}</h4>
      <ul className="setup-commands setup-outcomes" aria-labelledby={id}>
        {children}
      </ul>
    </>
  )
}

export function SetupEndList({ run }: { run: SkillRun }) {
  const end = setupEndOf(run)

  if (end === null) {
    return null
  }

  const { files, labels, commands, refused, failures } = end

  return (
    <section className="stage stage-setup-end" aria-label="What setup did">
      <h3>What setup did</h3>
      <p className={failures === 0 ? 'small' : 'notice'}>{failures === 0 ? 'Everything was written.' : `${failures} ${failures === 1 ? 'write' : 'writes'} failed.`}</p>
      <Outcomes id="setup-end-files" title="Files written">
        {files.map(({ path, error }) => (
          <Outcome key={path} name={path} word={error === null ? 'written' : 'not written'} isFailed={error !== null} error={error} />
        ))}
      </Outcomes>
      <Outcomes id="setup-end-labels" title="Labels created">
        {labels.map(({ name, isRun, error }, at) => (
          <Outcome key={at} name={name} word={!isRun ? 'not run' : error === null ? 'created' : 'failed'} isFailed={!isRun || error !== null} error={error} />
        ))}
      </Outcomes>
      <Outcomes id="setup-end-commands" title="Commands run">
        {commands.map(({ text, isRun, error }, at) => (
          <Outcome key={at} name={text} word={!isRun ? 'not run' : error === null ? 'run' : 'failed'} isFailed={!isRun || error !== null} error={error} />
        ))}
      </Outcomes>
      <Outcomes id="setup-end-refused" title="Refused">
        {refused.map((text, at) => (
          <Outcome key={at} name={text} word="refused: the draft didn't hold it" isFailed />
        ))}
      </Outcomes>
      <p className="muted small">Nothing was committed. The files are in the project folder for you to review and commit. Close this when you're done.</p>
    </section>
  )
}
