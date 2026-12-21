// Runs one command an agent asked for, if the turn's list has it. Both
// harnesses come here: Claude through its MCP tool (command-tool.ts), Codex
// through the tool our server answers itself (codex.ts). The agent has no
// shell, so this check is the wall.

import { isAllowed, REFUSED } from './commands.ts'
import type { Command, ToolResult } from './commands.ts'
import type { Env } from './programs.ts'
import { runProgram } from './run-program.ts'

// Nobody is there to answer a prompt, so a command that would ask fails.
const quiet = (env: Env): Env => ({ ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1' })

// The verdict at once, and what the command printed once it has ended.
export type Listed = { isRefused: boolean; result: Promise<ToolResult> }

// `env` is the harness's environment, already without the session's variables.
// `signal` stops the turn: the command, with everything it started, is ended,
// or never starts (run-program.ts).
export const runListed = (commands: readonly Command[], argv: unknown, { cwd, env, signal }: { cwd: string; env: Env; signal: AbortSignal }): Listed => {
  if (!Array.isArray(argv) || !isAllowed(commands, argv)) {
    return { isRefused: true, result: Promise.resolve({ text: REFUSED, isError: true }) }
  }

  const [name = '', ...args] = argv as string[]

  const result = async (): Promise<ToolResult> => {
    // The sync script runs in the server's own Node.
    const ran = await runProgram([name === 'node' ? process.execPath : name, ...args], { cwd, env: quiet(env), signal })
    const parts = [ran.stdout.trimEnd(), ran.stderr.trimEnd(), ran.code === 0 ? '' : `(exit code ${ran.code})`]

    return { text: parts.filter(Boolean).join('\n') || '(no output)', isError: ran.code !== 0 }
  }

  return { isRefused: false, result: result() }
}
