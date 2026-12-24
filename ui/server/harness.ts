// What the server asks of a harness: how it stands, and one turn of a Skill
// run. Everything a harness needs to know comes in here as data; how its
// program is started, held to the commands and read stays behind it.

import type { Command } from './commands.ts'
import type { Deps } from './deps.ts'
import type { HarnessId, HarnessStatus, ModeFallback, PermissionModeId, PermissionModes, PromptEdit, RunStep, Tokens } from './types.ts'

export type TurnRequest = {
  // The project's folder, or a Build's worktree.
  cwd: string
  model: string | null
  // The conversation to continue, or null to begin one.
  conversation: string | null
  // Run on a branched copy of `conversation`, which stays as it was.
  isBranch?: boolean
  // A skill of the plugin with its arguments, or what the user answered.
  input: { skill: string; args: string } | { text: string }
  // The reply format, in words and as a JSON schema.
  instructions: string
  schema: Record<string, unknown>
  // Everything the agent may run in this turn. The rest is refused.
  commands: readonly Command[]
  // The plugin's skills the agent may call itself in this turn.
  skills: readonly string[]
  // 'own': the harness keeps its own tools, under its sandbox and the user's
  // permission rules, and asks through `onPermission` (ADR 0011). `commands`
  // and `skills` then hold nothing back. Left out, it has only ours.
  tools?: 'own'
  // In a turn with its own tools: the Permission mode it starts in, one of
  // the harness's `permissionModes`.
  permissionMode?: PermissionModeId
  // With 'own': the project's own folder (the main checkout a Build's
  // worktree was made from), whose permission rules the turn also keeps.
  checkout?: string
  // Folders the agent may read besides the project and the plugin: the
  // run's own folder of attachments, once it has any.
  readDirs: readonly string[]
  // The images attached to what this turn is given, by their paths in that
  // folder, for a harness that takes images as input.
  images: readonly string[]
}

// A permission prompt the harness raises, by its own id: the tool, and what
// it would do with it, in a few words.
export type PermissionAsk = { id: string; tool: string; text: string; said?: string; edits?: PromptEdit[] }

export type TurnEvents = {
  // The conversation's id, as soon as the harness names it.
  onConversation: (id: string) => void
  // A step, or a later state of one already given (by its id).
  onStep: (step: RunStep) => void
  // A permission prompt, in a turn with the harness's own tools. It waits
  // for `permit` with the same id.
  onPermission?: (ask: PermissionAsk) => void
  // The tokens the turn has used so far, sub-agents included, each time the
  // harness tells more.
  onTokens?: (tokens: Tokens) => void
  // A sub-agent the turn's agent starts (`isRunning`), or one that ended.
  onAgent?: (agent: { id: string; label: string; isRunning: boolean }) => void
  // The turn runs in another Permission mode than it was asked to start in,
  // or refused a change asked mid-turn, and why; again when the harness later
  // tells the reason more exactly.
  onFallback?: (fallback: ModeFallback) => void
}

export type TurnEnd = { reply: unknown } | { error: string }

export type RunningTurn = {
  done: Promise<TurnEnd>
  // Ends the harness and everything it started, and waits until it is gone.
  stop: () => Promise<void>
  // The user's answer to a prompt `onPermission` gave.
  permit?: (id: string, isAllowed: boolean) => void
  // In a turn with its own tools: a new Permission mode, from the agent's
  // next tool call on. A mode it already runs in is not sent again.
  setPermissionMode?: (mode: PermissionModeId) => void
}

export type Harness = {
  id: HarnessId
  // Whether a turn can run on a branched copy of a conversation.
  canBranch: boolean
  // What a Build run may be let do without asking, as the user picks it.
  permissionModes: PermissionModes
  status: (deps: Deps) => Promise<HarnessStatus>
  turn: (deps: Deps, request: TurnRequest, events: TurnEvents) => RunningTurn
}

// A model's name goes on the harness's command line, so it can't start like
// an option. The empty string is a choice too: the harness's own setting.
export const isModel = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && /^([a-z0-9][\w.:/@[\]-]*)?$/i.test(value)

// Whether `value` is one of the Permission modes `harness` offers.
export const isPermissionMode = (harness: Pick<Harness, 'permissionModes'>, value: unknown): value is PermissionModeId =>
  harness.permissionModes.choices.some(one => one.id === value)
