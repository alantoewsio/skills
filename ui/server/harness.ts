// What the server asks of a harness: how it stands, and one turn of a Skill
// run. Everything a harness needs to know comes in here as data; how its
// program is started, held to the commands and read stays behind it.

import type { Command } from './commands.ts'
import type { Deps } from './deps.ts'
import type { HarnessId, HarnessStatus, RunStep, Tokens } from './types.ts'

export type TurnRequest = {
  // The project's folder.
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
  // Folders the agent may read besides the project and the plugin: the
  // run's own folder of attachments, once it has any.
  readDirs: readonly string[]
  // The images attached to what this turn is given, by their paths in that
  // folder, for a harness that takes images as input.
  images: readonly string[]
}

export type TurnEvents = {
  // The conversation's id, as soon as the harness names it.
  onConversation: (id: string) => void
  // A step, or a later state of one already given (by its id).
  onStep: (step: RunStep) => void
  // The tokens the turn has used so far, sub-agents included, each time the
  // harness tells more.
  onTokens?: (tokens: Tokens) => void
}

export type TurnEnd = { reply: unknown } | { error: string }

export type RunningTurn = {
  done: Promise<TurnEnd>
  // Ends the harness and everything it started, and waits until it is gone.
  stop: () => Promise<void>
}

export type Harness = {
  id: HarnessId
  // Whether a turn can run on a branched copy of a conversation.
  canBranch: boolean
  status: (deps: Deps) => Promise<HarnessStatus>
  turn: (deps: Deps, request: TurnRequest, events: TurnEvents) => RunningTurn
}

// A model's name goes on the harness's command line, so it can't start like
// an option. The empty string is a choice too: the harness's own setting.
export const isModel = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && /^([a-z0-9][\w.:/@[\]-]*)?$/i.test(value)
