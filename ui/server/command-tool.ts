// The one tool through which an agent runs commands in a Skill run: a small
// MCP server on stdin and stdout, started by the harness.
//
//   node command-tool.ts --cwd <project folder> --commands <JSON list>
//
// It holds the turn's whole list and refuses everything else. The agent is
// given no shell, so this check is the wall.

import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

import { isAllowed, REFUSED, TOOL_INPUT, TOOL_NAME, toolDescription } from './commands.ts'
import type { Command } from './commands.ts'
import { harnessEnv } from './programs.ts'
import { runProgram } from './run-program.ts'

type Message = { id?: number | string; method?: string; params?: Record<string, unknown> }

const option = (name: string): string => process.argv[process.argv.indexOf(`--${name}`) + 1] ?? ''

const cwd = option('cwd')
const commands = JSON.parse(option('commands')) as Command[]
const running = new Set<ChildProcess>()

// Nobody is there to answer a prompt, so a command that would ask fails.
const env = { ...harnessEnv(process.env), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1' }

const answer = (text: string, isError: boolean) => ({ content: [{ type: 'text', text }], isError })

const call = async (params: Record<string, unknown> = {}) => {
  const { argv } = (params.arguments ?? {}) as { argv?: unknown }

  if (params.name !== TOOL_NAME || !Array.isArray(argv) || !isAllowed(commands, argv)) {
    return answer(REFUSED, true)
  }

  const [name = '', ...args] = argv as string[]
  // The sync script runs in the server's own Node.
  const result = await runProgram([name === 'node' ? process.execPath : name, ...args], { cwd, env, running })
  const parts = [result.stdout.trimEnd(), result.stderr.trimEnd(), result.code === 0 ? '' : `(exit code ${result.code})`]

  return answer(parts.filter(Boolean).join('\n') || '(no output)', result.code !== 0)
}

const handle = async ({ method, params }: Message): Promise<unknown> => {
  switch (method) {
    case 'initialize':
      return { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'dev-skills', version: '1' } }
    case 'ping':
      return {}
    case 'tools/list':
      return {
        tools: [
          {
            name: TOOL_NAME,
            description: toolDescription(commands),
            inputSchema: TOOL_INPUT,
            // Issue lists are long; Claude Code cuts a result off well below this.
            _meta: { 'anthropic/maxResultSizeChars': 500_000 },
          },
        ],
      }
    case 'tools/call':
      return call(params)
    default:
      return undefined
  }
}

const send = (message: Record<string, unknown>) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)

createInterface({ input: process.stdin })
  .on('line', async line => {
    let message: Message

    try {
      message = JSON.parse(line) as Message
    } catch {
      return
    }

    // A notification wants no answer.
    if (message.id === undefined) {
      return
    }

    const { id } = message

    try {
      const result = await handle(message)

      send(result === undefined ? { id, error: { code: -32601, message: 'No such method.' } } : { id, result })
    } catch (error) {
      send({ id, error: { code: -32603, message: error instanceof Error ? error.message : String(error) } })
    }
  })
  // The harness is gone: end what it started.
  .on('close', () => {
    running.forEach(child => child.kill())
    process.exit(0)
  })
