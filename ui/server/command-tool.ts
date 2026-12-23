// The one tool through which an agent runs commands in a Skill run: a small
// MCP server on stdin and stdout, started by the harness.
//
//   node command-tool.ts --cwd <project folder> --commands <JSON list>
//
// It holds the turn's whole list and refuses everything else (listed.ts).

import { createInterface } from 'node:readline'

import { REFUSED, TOOL_INPUT, TOOL_NAME, toolDescription } from './commands.ts'
import type { Command, ToolResult } from './commands.ts'
import { runListed } from './listed.ts'
import { harnessEnv } from './programs.ts'

type Message = { id?: number | string; method?: string; params?: Record<string, unknown> }

const option = (name: string): string => process.argv[process.argv.indexOf(`--${name}`) + 1] ?? ''

const cwd = option('cwd')
const commands = JSON.parse(option('commands')) as Command[]
// Aborted when the harness is gone: the commands still running end with it.
const stopping = new AbortController()
const calls = new Set<Promise<unknown>>()

const answer = ({ text, isError }: ToolResult) => ({ content: [{ type: 'text', text }], isError })

const call = async (params: Record<string, unknown> = {}) => {
  const { argv } = (params.arguments ?? {}) as { argv?: unknown }

  if (params.name !== TOOL_NAME) {
    return answer({ text: REFUSED, isError: true })
  }

  const { result } = runListed(commands, argv, { cwd, env: harnessEnv(process.env), signal: stopping.signal })

  calls.add(result)
  void result.finally(() => calls.delete(result))

  return answer(await result)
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
  .on('close', async () => {
    stopping.abort()
    await Promise.allSettled(calls)
    process.exit(0)
  })
