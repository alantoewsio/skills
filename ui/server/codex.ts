// Codex as a harness: the user's own `codex`, through its app-server, one
// process per turn, spoken to in JSON lines on stdin and stdout.
//
// It gets no shell and no file tools. Codex's own approvals can't hold it:
// a command that matches one of the user's own Codex rules runs without a
// request (ADR 0010). So every built-in tool that reaches the machine is
// turned off, and Codex is given two tools that this server answers itself:
// `run`, which runs only the turn's listed commands (listed.ts), and
// `read_file`, inside the project and the plugin only (read-file.ts).
// Turning tools off is a list, so a later Codex may add one: anything the
// turn does that isn't one of the expected items ends it.

import type { ChildProcess } from 'node:child_process'
import { join } from 'node:path'

import { isAllowed, REFUSED, shown, TOOL_INPUT, TOOL_NAME } from './commands.ts'
import type { Deps } from './deps.ts'
import type { Harness, TurnEnd, TurnEvents, TurnRequest } from './harness.ts'
import { runListed } from './listed.ts'
import type { ListedResult } from './listed.ts'
import { harnessEnv } from './programs.ts'
import type { Env } from './programs.ts'
import { READ_INPUT, READ_TOOL, readDescription, readInside } from './read-file.ts'
import type { Billing, HarnessStatus, RunStep } from './types.ts'

// The Codex version these flags and the expected items were checked against.
export const CODEX_CHECKED = '0.163.0'

// Features that reach the machine, the network or other agents.
const OFF = [
  'plugins',
  'apps',
  'hooks',
  'multi_agent',
  'goals',
  'image_generation',
  'shell_tool',
  'unified_exec',
  'skill_search',
  'tool_suggest',
  'memories',
  'browser_use',
  'computer_use',
]

// `agents.enabled=false` removes the sub-agent tools that `multi_agent` leaves.
const SET = ['agents.enabled=false', 'skills.include_instructions=false', 'web_search="disabled"', 'notify=[]', 'project_doc_max_bytes=0', 'developer_instructions=""']

// What a turn may hold. Anything else ends it.
const EXPECTED_ITEMS = new Set(['userMessage', 'reasoning', 'agentMessage', 'dynamicToolCall', 'contextCompaction'])

const APPROVALS = new Set(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval', 'applyPatchApproval', 'execCommandApproval'])

const tomlKey = (name: string): string => (/^[\w-]+$/.test(name) ? name : JSON.stringify(name))

// Codex's flags for a turn in `cwd`. The project is marked untrusted, so its
// own `.codex` folder (rules, settings, MCP servers) counts for nothing, and
// each MCP server the user's settings name is turned off by name: an empty
// `mcp_servers` table would merge with theirs and leave them on.
const flagsOf = (cwd: string, mcpServers: readonly string[]): string[] => [
  'app-server',
  ...OFF.flatMap(feature => ['--disable', feature]),
  ...SET.flatMap(value => ['-c', value]),
  '-c',
  `projects={${JSON.stringify(process.platform === 'win32' ? cwd.replaceAll('/', '\\') : cwd)}={trust_level="untrusted"}}`,
  ...mcpServers.flatMap(name => ['-c', `mcp_servers.${tomlKey(name)}.enabled=false`]),
]

// The session's variables are dropped, and so are API keys, so that a run is
// billed to the login `codex login status` reports and nothing else.
const codexEnv = (env: Env): Env => Object.fromEntries(Object.entries(harnessEnv(env)).filter(([name]) => !/^(OPENAI_API_KEY|CODEX_API_KEY)$/i.test(name)))

const TOOLS = (roots: readonly string[]) => [
  {
    type: 'function',
    name: TOOL_NAME,
    description:
      'Runs one command in the project and returns what it printed. It is the only way to run a command here, and there is no shell: pass the command as `argv`, one array item per word, without quotes, pipes, redirects or variables. Only the commands the latest message lists run, exactly as written there. Anything else is refused, and trying other forms of it will not help.',
    inputSchema: TOOL_INPUT,
  },
  { type: 'function', name: READ_TOOL, description: readDescription(roots), inputSchema: READ_INPUT },
]

type Message = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message?: string } }
type Item = { type?: string; id?: string; text?: string; phase?: string | null; tool?: string; arguments?: Record<string, unknown> }

// One app-server process: requests out, answers and notifications in.
const connect = (deps: Deps, cwd: string, args: readonly string[], onMessage: (message: Message) => void) => {
  const waiting = new Map<number | string, { ok: (result: Record<string, unknown>) => void; no: (error: Error) => void }>()
  let next = 0

  const program = deps.stream(['codex', ...args], {
    cwd,
    env: codexEnv(deps.env),
    input: '',
    isTalking: true,
    onLine: line => {
      let message: Message

      try {
        message = JSON.parse(line) as Message
      } catch {
        return
      }

      const asked = message.id === undefined || message.method !== undefined ? undefined : waiting.get(message.id)

      if (asked !== undefined && message.id !== undefined) {
        waiting.delete(message.id)

        return message.error === undefined ? asked.ok(message.result ?? {}) : asked.no(new Error(errorText(message.error.message)))
      }

      onMessage(message)
    },
  })

  const send = (message: Record<string, unknown>) => program.write(`${JSON.stringify(message)}\n`)
  const ended = program.done.then(end => {
    waiting.forEach(one => one.no(new Error(end.stderr.trim() || `Codex ended (exit code ${end.code}).`)))
    waiting.clear()

    return end
  })

  const call = (method: string, params: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((ok, no) => {
      next += 1
      waiting.set(next, { ok, no })
      send({ id: next, method, params })
    })

  return {
    ended,
    stop: program.stop,
    call,
    answer: (id: number | string, result: unknown) => send({ id, result }),
    refuse: (id: number | string, text: string) => send({ id, error: { code: -32601, message: text } }),
    start: async () => {
      await call('initialize', {
        clientInfo: { name: 'dev-skills-ui', title: 'dev-skills UI', version: deps.version },
        capabilities: { experimentalApi: true, requestAttestation: false },
      })
      send({ method: 'initialized' })
    },
  }
}

// Codex's own error text. A model error comes as JSON with the text inside.
const errorText = (message: unknown): string => {
  const text = typeof message === 'string' ? message : 'Codex failed.'

  try {
    const inner = JSON.parse(text) as { error?: { message?: unknown } }

    return typeof inner.error?.message === 'string' ? inner.error.message : text
  } catch {
    return text
  }
}

// The MCP servers the user's settings name, as Codex itself reads them for
// this folder. No model is asked.
const mcpServersOf = async (deps: Deps, cwd: string): Promise<string[]> => {
  const codex = connect(deps, cwd, flagsOf(cwd, []), () => undefined)

  try {
    await codex.start()
    const { config } = (await codex.call('config/read', { cwd, includeLayers: false })) as { config?: { mcp_servers?: Record<string, unknown> } }

    return Object.keys(config?.mcp_servers ?? {})
  } finally {
    await codex.stop()
  }
}

// The plugin's skill by name, in whichever bucket folder holds it.
const BUCKETS = ['engineering', 'productivity', 'planning', 'misc', 'in-progress']

const skillFile = async (deps: Deps, name: string): Promise<string | null> => {
  for (const bucket of BUCKETS) {
    const file = join(deps.pluginRoot, 'skills', bucket, name, 'SKILL.md')

    if (await deps.files.exists(file)) {
      return file
    }
  }

  return null
}

// What Codex is told in a turn: the server's message, and what this harness
// has in place of Claude's Skill tool, with the turn's command list. The
// list is named in every turn, since the tool's description was fixed when
// the conversation began.
const messageOf = async (deps: Deps, request: TurnRequest): Promise<string> => {
  const { input } = request
  const parts: string[] = []

  if ('skill' in input) {
    const file = await skillFile(deps, input.skill)

    if (file === null) {
      throw new Error(`The plugin has no ${input.skill} skill.`)
    }

    parts.push(`Run the dev-skills skill ${input.skill} with these arguments: ${input.args}\n\nIts instructions are in ${file}. Read them with ${READ_TOOL} first, then follow them.`)
  } else {
    parts.push(input.text)
  }

  const skills = await Promise.all(request.skills.map(async skill => `${skill}: ${(await skillFile(deps, skill)) ?? '(not found)'}`))

  parts.push(
    [
      `There is no Skill tool here. Where a skill or a message says to call one of the plugin's skills, read its SKILL.md with ${READ_TOOL} and follow it. The plugin's files are under ${deps.pluginRoot}.`,
      ...(skills.length === 0 ? [] : [`The skills you may use in this turn:\n${skills.join('\n')}`]),
      `In this turn the ${TOOL_NAME} tool runs only these commands, exactly as written. In them <n> is a number, <fields> is a comma-separated list of field names, <branch> a branch name and <commit> a commit hash:`,
      ...request.commands.map(command => JSON.stringify(command)),
    ].join('\n\n'),
  )

  return parts.join('\n\n')
}

const billingOf = (said: string): Billing => (/using ChatGPT/i.test(said) ? 'subscription' : /API key/i.test(said) ? 'api-key' : 'other')

export const codex: Harness = {
  id: 'codex',
  status: async deps => {
    const about = { id: 'codex', name: 'Codex', loginCommand: 'codex login' } as const
    const result = await deps.run(['codex', 'login', 'status'], { cwd: deps.dataDir, env: codexEnv(deps.env) })

    if (result.isNotFound) {
      return { ...about, state: 'not-installed', billing: null }
    }

    // It writes its status to stderr. With an API key, part of the key is in
    // it: only these words are read, and the text goes no further.
    const said = `${result.stdout}\n${result.stderr}`
    const signedIn = said.match(/^Logged in using .*$/m)

    if (signedIn !== null && result.code === 0) {
      return { ...about, state: 'signed-in', billing: billingOf(signedIn[0]) } satisfies HarnessStatus
    }

    return { ...about, state: /Not logged in/i.test(said) ? 'signed-out' : 'unknown', billing: null }
  },
  turn: (deps, request, events) => {
    const roots = [request.cwd, deps.pluginRoot]
    const env = codexEnv(deps.env)
    const running = new Set<ChildProcess>()
    const steps = new Map<string, RunStep>()
    let reply: string | null = null
    let problem: string | null = null
    let finish: (end: TurnEnd) => void = () => undefined
    const finished = new Promise<TurnEnd>(resolve => {
      finish = resolve
    })
    let threadId: string | null = request.conversation
    let turnId: string | null = null
    let isTurnOver = false
    let isStopped = false
    let codexProcess: ReturnType<typeof connect> | null = null

    const step = (next: RunStep) => {
      steps.set(next.id, next)
      events.onStep(next)
    }

    // Ends the turn on our side: Codex is asked to stop, then ended.
    const end = (why: string) => {
      problem ??= why
      finish({ error: problem })
    }

    const onTool = async (params: Record<string, unknown>): Promise<ListedResult> => {
      const { tool, callId } = params as { tool?: string; callId?: string }
      const input = (params.arguments ?? {}) as { argv?: unknown; path?: unknown }
      const id = String(callId ?? '')

      if (tool === TOOL_NAME) {
        const argv = Array.isArray(input.argv) ? input.argv : [JSON.stringify(input)]

        step({ id, kind: 'command', text: shown(argv), isRefused: !isAllowed(request.commands, argv) })

        return runListed(request.commands, input.argv, { cwd: request.cwd, env, running })
      }

      if (tool === READ_TOOL) {
        const result = await readInside(roots, input.path)

        step({ id, kind: 'tool', text: `Read ${typeof input.path === 'string' ? input.path : ''}`.trim(), isRefused: result.isError })

        return result
      }

      step({ id, kind: 'tool', text: String(tool), isRefused: true })

      return { text: REFUSED, isError: true }
    }

    const onMessage = (message: Message) => {
      const codex = codexProcess
      const params = message.params ?? {}

      if (codex === null) {
        return
      }

      // A request from Codex.
      if (message.id !== undefined && message.method !== undefined) {
        const { id } = message

        if (message.method === 'item/tool/call') {
          return void onTool(params).then(({ text, isError }) => codex.answer(id, { contentItems: [{ type: 'inputText', text }], success: !isError }))
        }

        if (APPROVALS.has(message.method)) {
          // Nothing here asks: a turn that wants an approval used a tool it shouldn't have.
          codex.refuse(id, 'Refused: a Skill run approves nothing.')

          return end(`Codex asked to approve something (${message.method}), which a Skill run never does, so the turn was ended.`)
        }

        return codex.refuse(id, 'Refused: a Skill run answers no such request.')
      }

      if (message.method === 'hook/started') {
        return end('Codex started a hook, which a Skill run doesn\'t allow, so the turn was ended.')
      }

      if (message.method === 'item/started' || message.method === 'item/completed') {
        const item = (params.item ?? {}) as Item

        if (!EXPECTED_ITEMS.has(item.type ?? '')) {
          return end(`Codex used ${item.type ?? 'something unknown'}, which a Skill run doesn't allow, so the turn was ended.`)
        }

        if (message.method === 'item/completed' && item.type === 'agentMessage' && typeof item.text === 'string') {
          if (item.phase === 'final_answer' || item.phase === null || item.phase === undefined) {
            reply = item.text
          } else if (item.text.trim() !== '') {
            step({ id: item.id ?? `note-${steps.size}`, kind: 'note', text: item.text.trim(), isRefused: false })
          }
        }

        return
      }

      if (message.method === 'turn/completed') {
        const turn = (params.turn ?? {}) as { id?: string; status?: string; error?: { message?: unknown } | null }

        if (turnId !== null && turn.id !== turnId) {
          return
        }

        isTurnOver = true

        if (turn.status === 'completed') {
          if (reply === null) {
            return finish({ reply: null })
          }

          try {
            return finish({ reply: JSON.parse(reply) as unknown })
          } catch {
            return finish({ reply })
          }
        }

        return finish({ error: turn.status === 'interrupted' ? 'Stopped.' : errorText(turn.error?.message) })
      }
    }

    const run = async (): Promise<TurnEnd> => {
      const mcpServers = await mcpServersOf(deps, request.cwd)
      const text = await messageOf(deps, request)

      if (isStopped) {
        return { error: 'Stopped.' }
      }

      const codex = connect(deps, request.cwd, flagsOf(request.cwd, mcpServers), onMessage)

      codexProcess = codex
      void codex.ended.then(({ code, stderr }) => finish({ error: problem ?? (stderr.trim() || `Codex ended without a reply (exit code ${code}).`) }))

      const common = {
        cwd: request.cwd,
        approvalPolicy: 'untrusted',
        approvalsReviewer: 'user',
        sandbox: 'read-only',
        developerInstructions: request.instructions,
        ...(request.model === null ? {} : { model: request.model }),
      }

      try {
        await codex.start()
        // Resuming brings the conversation's tools back; it has no field for them.
        const { thread } = (await (threadId === null
          ? codex.call('thread/start', { ...common, environments: [], dynamicTools: TOOLS(roots) })
          : codex.call('thread/resume', { ...common, threadId }))) as { thread?: { id?: string } }

        threadId = String(thread?.id ?? '')
        events.onConversation(threadId)
        // `environments: []` keeps Codex's file tools away. It isn't kept with
        // the conversation, so every turn sends it.
        const started = (await codex.call('turn/start', {
          threadId,
          input: [{ type: 'text', text, text_elements: [] }],
          environments: [],
          outputSchema: request.schema,
          ...(request.model === null ? {} : { model: request.model }),
        })) as { turn?: { id?: string } }

        turnId = started.turn?.id ?? null
      } catch (error) {
        finish({ error: problem ?? (error instanceof Error ? error.message : String(error)) })
      }

      const ending = await finished

      await close()

      return ending
    }

    // Asks Codex to stop the turn, then ends it and the commands it asked for.
    const close = async () => {
      const codex = codexProcess

      running.forEach(child => child.kill())

      if (codex === null) {
        return
      }

      if (threadId !== null && turnId !== null && !isTurnOver) {
        await Promise.race([codex.call('turn/interrupt', { threadId, turnId }).catch(() => undefined), new Promise(resolve => setTimeout(resolve, 1000))])
      }

      await codex.stop()
    }

    const done = run()

    return {
      done,
      stop: async () => {
        isStopped = true
        finish({ error: 'Stopped.' })
        await done
      },
    }
  },
}
