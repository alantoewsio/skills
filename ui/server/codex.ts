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

import { join } from 'node:path'

import { asListed, REFUSED, shown, SLOTS_SAID, TOOL_INPUT, TOOL_NAME, toolDescriptionForMessages } from './commands.ts'
import type { ToolResult } from './commands.ts'
import type { Deps } from './deps.ts'
import type { Harness, TurnEnd, TurnEvents, TurnRequest } from './harness.ts'
import { runListed } from './listed.ts'
import { harnessEnv } from './programs.ts'
import type { Env } from './programs.ts'
import { READ_INPUT, READ_TOOL, readDescription, readInside } from './read-file.ts'
import { addTokens, codexUsage, NO_TOKENS } from './tokens.ts'
import type { Billing, HarnessStatus, PermissionModes, RunStep, Tokens } from './types.ts'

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

// The Permission modes a Build on Codex will offer, as Codex Desktop names
// them. Build is switched off on Codex (ADR 0011): they are listed and saved
// only. Once it runs there, they map to Codex's settings as follows:
//   ask: approval policy on-request, sandbox workspace-write, reviewer user
//   auto-review: on-request, workspace-write, Codex's auto-reviewer
//   full-access: approval policy never, sandbox danger-full-access
const PERMISSION_MODES: PermissionModes = {
  choices: [
    { id: 'ask', label: 'Ask for approval', description: 'Works in the worktree; asks you before anything outside it.', isDangerous: false },
    { id: 'auto-review', label: 'Approve for me', description: 'Works in the worktree; Codex reviews and approves what it would ask you.', isDangerous: false },
    { id: 'full-access', label: 'Full access', description: 'Never asks, and can reach the whole machine and the network.', isDangerous: true },
  ],
  default: 'auto-review',
}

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
    description: toolDescriptionForMessages,
    inputSchema: TOOL_INPUT,
  },
  { type: 'function', name: READ_TOOL, description: readDescription(roots), inputSchema: READ_INPUT },
]

export type Message = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message?: string } }
type Item = { type?: string; id?: string; text?: string; phase?: string | null; tool?: string; arguments?: Record<string, unknown> }

// One app-server process: requests out, answers and notifications in.
const connect = (deps: Deps, cwd: string, args: readonly string[], onMessage: (message: Message) => void) => {
  const waiting = new Map<number | string, { ok: (result: Record<string, unknown>) => void; no: (error: Error) => void }>()
  let next = 0

  const program = deps.stream(['codex', ...args], {
    cwd,
    env: codexEnv(deps.env),
    input: '',
    keepStdinOpen: true,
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

// The plugin's skill by name: `skills/<bucket>/<name>/SKILL.md`, in whichever
// bucket folder holds it.
const skillFile = async (deps: Deps, name: string): Promise<string | null> => {
  const skills = join(deps.pluginRoot, 'skills')
  const ending = `/${name}/SKILL.md`

  for (const file of await deps.files.list(skills)) {
    const way = file.slice(skills.length).replaceAll('\\', '/')

    if (way.endsWith(ending) && way.split('/').length === 4) {
      return join(skills, way.split('/')[1] ?? '', name, 'SKILL.md')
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

    parts.push(`Run the dev-skills skill ${input.skill} ${input.args === '' ? 'with no arguments.' : `with these arguments: ${input.args}`}\n\nIts instructions are in ${file}. Read them with ${READ_TOOL} first, then follow them.`)
  } else {
    parts.push(input.text)
  }

  const skills = await Promise.all(request.skills.map(async skill => `${skill}: ${(await skillFile(deps, skill)) ?? '(not found)'}`))

  parts.push(
    [
      `There is no Skill tool here. Where a skill or a message says to call one of the plugin's skills, read its SKILL.md with ${READ_TOOL} and follow it. The plugin's files are under ${deps.pluginRoot}.`,
      ...(skills.length === 0 ? [] : [`The skills you may use in this turn:\n${skills.join('\n')}`]),
      `In this turn the ${TOOL_NAME} tool runs only these commands, exactly as written. ${SLOTS_SAID}`,
      ...request.commands.map(asListed),
    ].join('\n\n'),
  )

  return parts.join('\n\n')
}

// What a message from Codex means for a Skill run's turn, before anything
// is done with it: a call to one of our tools, a request to refuse (with
// what to say), and whether it ends the turn. Anything not named here is
// left to the turn.
export type Verdict = { isToolCall?: true; refuse?: string; end?: string }

export const vetMessage = (message: Message): Verdict => {
  const { method } = message

  // A request from Codex.
  if (message.id !== undefined && method !== undefined) {
    if (method === 'item/tool/call') {
      return { isToolCall: true }
    }

    // Nothing here asks: a turn that wants an approval used a tool it shouldn't have.
    if (APPROVALS.has(method)) {
      return { refuse: 'Refused: a Skill run approves nothing.', end: `Codex asked to approve something (${method}), which a Skill run never does, so the turn was ended.` }
    }

    return { refuse: 'Refused: a Skill run answers no such request.' }
  }

  if (method === 'hook/started') {
    return { end: "Codex started a hook, which a Skill run doesn't allow, so the turn was ended." }
  }

  if (method === 'item/started' || method === 'item/completed') {
    const { type } = (message.params?.item ?? {}) as Item

    if (!EXPECTED_ITEMS.has(type ?? '')) {
      return { end: `Codex used ${type ?? 'something unknown'}, which a Skill run doesn't allow, so the turn was ended.` }
    }
  }

  return {}
}

const billingOf = (said: string): Billing => (/using ChatGPT/i.test(said) ? 'subscription' : /API key/i.test(said) ? 'api-key' : 'other')

export const codex: Harness = {
  id: 'codex',
  permissionModes: PERMISSION_MODES,
  // app-server 0.163.0 has no branched conversation.
  canBranch: false,
  status: async deps => {
    const about = {
      id: 'codex',
      name: 'Codex',
      loginCommand: 'codex login',
      planName: 'ChatGPT plan',
      apiKeyHelp: 'Codex was signed in with one: run codex logout, then codex login, to use your ChatGPT plan.',
      permissionModes: PERMISSION_MODES,
    } as const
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
    const roots = [request.cwd, deps.pluginRoot, ...request.readDirs]
    const env = codexEnv(deps.env)
    // Aborted once the turn is over, in any way: the commands still running
    // end with everything they started, and nothing more starts.
    const over = new AbortController()
    // Our tools' answers still being worked out.
    const calls = new Set<Promise<unknown>>()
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
    // What the turn's model calls used so far.
    let tokens: Tokens = NO_TOKENS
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

    const onTool = async (params: Record<string, unknown>): Promise<ToolResult> => {
      const { tool, callId } = params as { tool?: string; callId?: string }
      const input = (params.arguments ?? {}) as { argv?: unknown; path?: unknown }
      const id = String(callId ?? '')

      if (tool === TOOL_NAME) {
        const listed = runListed(request.commands, input.argv, { cwd: request.cwd, env, signal: over.signal })

        const told: RunStep = { id, kind: 'command', text: shown(Array.isArray(input.argv) ? input.argv : [JSON.stringify(input)]), isRefused: listed.isRefused }

        step(told)
        const printed = await listed.result

        // What it printed, once it has ended.
        step({ ...told, output: printed })

        return printed
      }

      if (tool === READ_TOOL) {
        const result = await readInside(roots, input.path)

        step({ id, kind: 'tool', text: `Read ${typeof input.path === 'string' ? input.path : ''}`.trim(), isRefused: result.isError })

        return result
      }

      step({ id, kind: 'tool', text: String(tool), isRefused: true })

      return { text: REFUSED, isError: true }
    }

    // Answers one of our tools, unless the turn is over by then: Codex is
    // being stopped, and is told nothing more.
    const callTool = (codex: ReturnType<typeof connect>, id: number | string, params: Record<string, unknown>) => {
      const call = onTool(params).then(({ text, isError }) => {
        if (!over.signal.aborted) {
          codex.answer(id, { contentItems: [{ type: 'inputText', text }], success: !isError })
        }
      })

      calls.add(call)
      void call.finally(() => calls.delete(call))
    }

    const onMessage = (message: Message) => {
      const codex = codexProcess

      if (codex === null || over.signal.aborted) {
        return
      }

      const verdict = vetMessage(message)

      if (verdict.refuse !== undefined && message.id !== undefined) {
        codex.refuse(message.id, verdict.refuse)
      }

      if (verdict.end !== undefined) {
        return end(verdict.end)
      }

      if (verdict.isToolCall && message.id !== undefined) {
        return callTool(codex, message.id, message.params ?? {})
      }

      const params = message.params ?? {}

      if (message.method === 'item/completed') {
        const item = (params.item ?? {}) as Item

        if (item.type === 'agentMessage' && typeof item.text === 'string') {
          if (item.phase === 'final_answer' || item.phase === null || item.phase === undefined) {
            reply = item.text
          } else if (item.text.trim() !== '') {
            step({ id: item.id ?? `note-${steps.size}`, kind: 'note', text: item.text.trim(), isRefused: false })
          }
        }

        return
      }

      // After each model call: that call's usage is in `last`.
      if (message.method === 'thread/tokenUsage/updated') {
        const { turnId: of, tokenUsage } = params as { turnId?: string; tokenUsage?: { last?: unknown } }

        if (turnId === null || of === turnId) {
          tokens = addTokens(tokens, codexUsage(tokenUsage?.last))
          events.onTokens?.(tokens)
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
          // Attached images come as image input; documents are read with read_file.
          input: [{ type: 'text', text, text_elements: [] }, ...request.images.map(path => ({ type: 'localImage', path }))],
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

    // Ends the commands Codex asked for, with all they started, then asks
    // Codex to stop the turn and ends it.
    const close = async () => {
      const codex = codexProcess

      over.abort()
      await Promise.allSettled(calls)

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
