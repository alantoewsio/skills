// The writes of a Setup run's approved draft (#97). The server writes the
// drafted files itself, in the project's own folder and uncommitted, exactly
// as the page showed them; the turn after Approve gets exactly the drafted
// commands. What became of each is kept on that turn, from what the server
// and the commands saw, never from what the agent says.

import { join } from 'node:path'

import { shown } from './commands.ts'
import type { Deps } from './deps.ts'
import { identify } from './project.ts'
import { readRegistry, register, samePath, writeRegistry } from './registry.ts'
import type { Entry } from './registry.ts'
import { withEndings } from './run-files.ts'
import type { RunStep, SetupDraft, SetupWrite } from './types.ts'

const fileOf = (deps: Deps, entry: Entry, path: string): Promise<string | null> => deps.files.read(join(entry.path, path)).catch(() => null)

// The draft with each file as it is now in the project's folder, for the
// page's diff, in `\n` line endings like the draft's own.
export const withBefore = async (deps: Deps, entry: Entry, draft: SetupDraft): Promise<SetupDraft> => ({
  ...draft,
  files: await Promise.all(draft.files.map(async file => ({ ...file, before: (await fileOf(deps, entry, file.path))?.replaceAll('\r\n', '\n') ?? null }))),
})

// The first drafted file that is no longer as the page showed it (changed,
// made or removed since the draft arrived), or null when none is. Approve
// writes nothing then: the user would overwrite what they never saw.
export const changedSinceDraft = async (deps: Deps, entry: Entry, draft: SetupDraft): Promise<string | null> => {
  for (const { path, before } of draft.files) {
    if (((await fileOf(deps, entry, path))?.replaceAll('\r\n', '\n') ?? null) !== before) {
      return path
    }
  }

  return null
}

// Writes each drafted file whole, in the order drafted, keeping the line
// endings of a file that is there already, and tells what became of each.
// Each drafted command waits to be run by the turn.
export const writeDraft = async (deps: Deps, entry: Entry, draft: SetupDraft): Promise<SetupWrite[]> => {
  const written: SetupWrite[] = []

  for (const { path, contents } of draft.files) {
    const current = await fileOf(deps, entry, path)
    const error = await deps.files.write(join(entry.path, path), current === null ? contents : withEndings(contents, current)).then(
      () => null,
      (failed: unknown) => `it couldn't be saved (${failed instanceof Error ? failed.message : String(failed)})`,
    )

    written.push({ kind: 'file', path, error })
  }

  return [...written, ...draft.commands.map(argv => ({ kind: 'command' as const, argv, isRun: false, output: null, error: null }))]
}

// The writes once the turn has ended: each drafted command as its step
// shows it (the first not yet matched, so a command drafted twice is told
// twice), and every command the turn tried that the draft didn't hold.
export const afterTurn = (writes: readonly SetupWrite[], steps: readonly RunStep[]): SetupWrite[] => {
  const used = new Set<string>()
  const commands = steps.filter(step => step.kind === 'command')

  const outcomes = writes.map((write): SetupWrite => {
    if (write.kind !== 'command') {
      return write
    }

    const step = commands.find(one => !one.isRefused && !used.has(one.id) && one.text === shown(write.argv))

    if (step === undefined) {
      return { ...write, isRun: false, output: null, error: null }
    }

    used.add(step.id)
    const output = step.output?.text ?? null

    return { ...write, isRun: true, output, error: step.output?.isError === true ? (output ?? 'it failed') : null }
  })

  return [...outcomes, ...commands.filter(step => step.isRefused).map(step => ({ kind: 'refused' as const, text: step.text }))]
}

// Once the writes are made, the project's GitHub repo (owner, name, URL,
// default branch) is worked out again from its remote and saved over its
// registry entry, which keeps its slug: a remote that setup has just added
// works without the project being removed and added again. A project no
// longer in the registry is left out of it.
export const reidentify = async (deps: Deps, entry: Entry): Promise<void> => {
  try {
    const identified = await identify(deps, entry.path)
    const registry = await readRegistry(deps.files, deps.dataDir)
    const known = registry.projects.find(one => samePath(one.path, entry.path))

    if (known !== undefined) {
      await writeRegistry(deps.files, deps.dataDir, register(registry, identified, known.lastUsedAt).registry)
    }
  } catch {
    // The entry stays as it was; the setup itself is done.
  }
}
