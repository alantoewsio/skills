// The Skill run settings: whether the UI may start skills, in which harness,
// with which model, and (per project) in which Permission mode a Build runs.
// The machine has defaults and each project may override them. They have a
// file of their own, because /dev-skills-ui rewrites ui-settings.json (the
// server's address and token).

import { join } from 'node:path'

import type { Deps } from './deps.ts'
import { isModel, isPermissionMode } from './harness.ts'
import { HARNESS_IDS, harnessOf, isHarness } from './harness-list.ts'
import { samePath } from './registry.ts'
import type { HarnessId, PermissionModeId, SkillRunChoices, SkillRunSettings } from './types.ts'

type Saved = { machine: SkillRunChoices; projects: ({ path: string } & SkillRunChoices)[] }
type Change = {
  scope: 'machine' | 'project'
  enabled?: boolean | null
  harness?: HarnessId | null
  models: Partial<Record<HarnessId, string | null>>
  permissionModes: Partial<Record<HarnessId, PermissionModeId | null>>
}

const settingsPath = (dataDir: string): string => join(dataDir, 'skill-run-settings.json')

const perHarness = <T>(of: (id: HarnessId) => T): Record<HarnessId, T> =>
  Object.fromEntries(HARNESS_IDS.map(id => [id, of(id)])) as Record<HarnessId, T>

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const choices = (value: unknown): SkillRunChoices => {
  const { enabled, harness, models, permissionModes } = isObject(value) ? value : {}

  return {
    enabled: typeof enabled === 'boolean' ? enabled : null,
    harness: isHarness(harness) ? harness : null,
    models: perHarness(id => {
      const model = isObject(models) ? models[id] : null

      return isModel(model) ? model : null
    }),
    permissionModes: perHarness(id => {
      const mode = isObject(permissionModes) ? permissionModes[id] : null

      return isPermissionMode(harnessOf(id), mode) ? mode : null
    }),
  }
}

const readSaved = async ({ files, dataDir }: Deps): Promise<Saved> => {
  let parsed: unknown = null

  try {
    parsed = JSON.parse(await files.read(settingsPath(dataDir)))
  } catch {
    // Nothing saved yet, or nothing readable: everything is unset, so off.
  }

  const { machine, projects } = isObject(parsed) ? parsed : {}

  return {
    // A Permission mode is the project's alone.
    machine: { ...choices(machine), permissionModes: perHarness(() => null) },
    projects: (Array.isArray(projects) ? projects : []).flatMap(one =>
      isObject(one) && typeof one.path === 'string' ? [{ path: one.path, ...choices(one) }] : [],
    ),
  }
}

// Projects are kept by folder: a slug is given out again after `forget`.
const viewOf = (saved: Saved, path: string): SkillRunSettings => {
  const { machine } = saved
  const project = choices(saved.projects.find(one => samePath(one.path, path)))

  return {
    machine,
    project,
    effective: {
      enabled: project.enabled ?? machine.enabled ?? false,
      harness: project.harness ?? machine.harness,
      models: perHarness(id => (project.models[id] ?? machine.models[id]) || null),
      permissionModes: perHarness(id => project.permissionModes[id] ?? harnessOf(id).permissionModes.default),
    },
  }
}

export const readSettings = async (deps: Deps, path: string): Promise<SkillRunSettings> => viewOf(await readSaved(deps), path)

// A change names its scope and only what it changes; null clears a choice.
// Null when the input isn't one.
export const parseChange = (input: unknown): Change | null => {
  if (!isObject(input) || (input.scope !== 'machine' && input.scope !== 'project')) {
    return null
  }

  const { scope, enabled, harness, models = {}, permissionModes = {} } = input
  const isEnabledValid = enabled === undefined || enabled === null || typeof enabled === 'boolean'
  const isHarnessValid = harness === undefined || harness === null || isHarness(harness)

  if (
    !isEnabledValid ||
    !isHarnessValid ||
    !isObject(models) ||
    !Object.entries(models).every(([id, model]) => isHarness(id) && (model === null || isModel(model))) ||
    !isObject(permissionModes) ||
    (scope === 'machine' && Object.keys(permissionModes).length > 0) ||
    !Object.entries(permissionModes).every(([id, mode]) => isHarness(id) && (mode === null || isPermissionMode(harnessOf(id), mode)))
  ) {
    return null
  }

  return { scope, ...(enabled === undefined ? {} : { enabled }), ...(harness === undefined ? {} : { harness }), models, permissionModes }
}

const applied = (before: SkillRunChoices, change: Change): SkillRunChoices => ({
  enabled: change.enabled === undefined ? before.enabled : change.enabled,
  harness: change.harness === undefined ? before.harness : change.harness,
  models: { ...before.models, ...change.models },
  permissionModes: { ...before.permissionModes, ...change.permissionModes },
})

// Saves run one after another, so two at once can't drop each other's change.
export const createSettingsWriter = (deps: Deps) => {
  let last: Promise<unknown> = Promise.resolve()

  const save = async (path: string, change: Change) => {
    const saved = await readSaved(deps)
    const next: Saved =
      change.scope === 'machine'
        ? { ...saved, machine: applied(saved.machine, change) }
        : {
            ...saved,
            projects: [
              ...saved.projects.filter(one => !samePath(one.path, path)),
              { path, ...applied(choices(saved.projects.find(one => samePath(one.path, path))), change) },
            ],
          }

    await deps.files.write(settingsPath(deps.dataDir), `${JSON.stringify(next, null, 2)}\n`)

    return { before: viewOf(saved, path), after: viewOf(next, path) }
  }

  // The project's settings as they were just before this change, and after.
  return (path: string, change: Change): Promise<{ before: SkillRunSettings; after: SkillRunSettings }> => {
    const mine = last.then(() => save(path, change))

    last = mine.catch(() => undefined)

    return mine
  }
}
