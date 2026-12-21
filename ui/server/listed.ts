// Runs one command an agent asked for, if the turn's list has it. Both
// harnesses come here: Claude through its MCP tool (command-tool.ts), Codex
// through the tool our server answers itself (codex.ts). The agent has no
// shell, so this check is the wall.

import type { ChildProcess } from 'node:child_process'

import { isAllowed, REFUSED } from './commands.ts'
import type { Command } from './commands.ts'
import type { Env } from './programs.ts'
import { runProgram } from './run-program.ts'

export type ListedResult = { text: string; isError: boolean }

// Nobody is there to answer a prompt, so a command that would ask fails.
const quiet = (env: Env): Env => ({ ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1' })

// `env` is the harness's environment, already without the session's variables.
// `running` holds the command while it runs, so whoever stops the turn can end it.
export const runListed = async (
  commands: readonly Command[],
  argv: unknown,
  { cwd, env, running }: { cwd: string; env: Env; running: Set<ChildProcess> },
): Promise<ListedResult> => {
  if (!Array.isArray(argv) || !isAllowed(commands, argv)) {
    return { text: REFUSED, isError: true }
  }

  const [name = '', ...args] = argv as string[]
  // The sync script runs in the server's own Node.
  const result = await runProgram([name === 'node' ? process.execPath : name, ...args], { cwd, env: quiet(env), running })
  const parts = [result.stdout.trimEnd(), result.stderr.trimEnd(), result.code === 0 ? '' : `(exit code ${result.code})`]

  return { text: parts.filter(Boolean).join('\n') || '(no output)', isError: result.code !== 0 }
}
