// The harnesses a Skill run can use: the user's own installed programs.
// Nothing here reads a login or a token.

import { claude } from './claude.ts'
import { codex } from './codex.ts'
import type { Deps } from './deps.ts'
import type { Harness } from './harness.ts'
import type { HarnessId, HarnessStatus } from './types.ts'

const HARNESSES: readonly Harness[] = [claude, codex]

export const HARNESS_IDS: readonly HarnessId[] = HARNESSES.map(one => one.id)

export const isHarness = (value: unknown): value is HarnessId => HARNESS_IDS.some(one => one === value)

export const harnessOf = (id: HarnessId): Harness => HARNESSES.find(one => one.id === id) as Harness

export const harnessStatuses = (deps: Deps): Promise<HarnessStatus[]> => Promise.all(HARNESSES.map(one => one.status(deps)))
