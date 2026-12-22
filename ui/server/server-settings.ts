// The server's own settings, for every project on this machine: how many idle
// hours it waits before it stops by itself. A file of their own, like the
// Skill run settings, because /dev-skills-ui rewrites ui-settings.json.

import { join } from 'node:path'

import type { Deps } from './deps.ts'
import type { ServerSettings } from './types.ts'

export const DEFAULT_IDLE_HOURS = 24
// Thirty days: a setting past that is a mistake, not a choice.
const MOST_IDLE_HOURS = 30 * 24

const settingsPath = (dataDir: string): string => join(dataDir, 'server-settings.json')

const isIdleHours = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MOST_IDLE_HOURS

// Nothing saved, or nothing readable, is the default.
export const readServerSettings = async ({ files, dataDir }: Deps): Promise<ServerSettings> => {
  let parsed: unknown = null

  try {
    parsed = JSON.parse(await files.read(settingsPath(dataDir)))
  } catch {
    // The default.
  }

  const idleHours = typeof parsed === 'object' && parsed !== null ? (parsed as { idleHours?: unknown }).idleHours : undefined

  return { idleHours: isIdleHours(idleHours) ? idleHours : DEFAULT_IDLE_HOURS }
}

// Null when the input isn't a change that can be saved.
export const parseServerChange = (input: unknown): ServerSettings | null => {
  const idleHours = typeof input === 'object' && input !== null ? (input as { idleHours?: unknown }).idleHours : undefined

  return isIdleHours(idleHours) ? { idleHours } : null
}

export const writeServerSettings = async ({ files, dataDir }: Deps, settings: ServerSettings): Promise<ServerSettings> => {
  await files.write(settingsPath(dataDir), `${JSON.stringify(settings, null, 2)}\n`)

  return settings
}
