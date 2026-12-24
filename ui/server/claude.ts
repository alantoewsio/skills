// Claude Code as a harness: the user's own `claude`, in print mode.
//
// A Build turn (ADR 0011) keeps Claude Code's own tools, shell and
// sub-agents included, under its sandbox and the user's own settings and
// permission rules, in the Build's worktree. It speaks stream-json both ways,
// so that each permission prompt comes to the server as a control request,
// which waits for the user's answer in the page (`--permission-prompt-tool
// stdio`, as the Agent SDK starts it).
//
// Every other turn gets no shell. Its built-in tools are cut down to reading files, in the
// project and the plugin only, and commands go through our own tool
// (command-tool.ts), which holds the turn's list. Claude Code's permission
// rules match a command by its start and let some commands through unasked,
// so they are not what holds it here.

import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isAllowed, shown, TOOL_NAME } from './commands.ts'
import type { Command } from './commands.ts'
import type { Deps } from './deps.ts'
import { isModel } from './harness.ts'
import type { Harness, PermissionAsk, TurnEnd, TurnEvents, TurnRequest } from './harness.ts'
import { harnessEnv } from './programs.ts'
import { addTokens, claudeModelUsage, claudeUsage, NO_TOKENS } from './tokens.ts'
import type { Billing, ClaudePermissionModeId, ModeFallback, PermissionModeId, PermissionModes, RunStep, Tokens } from './types.ts'

const COMMAND_TOOL = fileURLToPath(new URL('./command-tool.ts', import.meta.url))
const SERVER = 'dev-skills'
const RUN_TOOL = `mcp__${SERVER}__${TOOL_NAME}`
const FILE_TOOLS = ['Read', 'Glob', 'Grep']

// A Build turn's Permission modes, by the name `--permission-mode` takes.
// Plan mode is left out: Build can't build in it.
const PERMISSION_MODES: PermissionModes = {
  choices: [
    { id: 'default', label: 'Ask permissions', description: 'Asks before every edit and command it is not already allowed.', isDangerous: false },
    { id: 'acceptEdits', label: 'Accept edits', description: 'Edits files in the worktree without asking; asks before commands.', isDangerous: false },
    { id: 'auto', label: 'Auto', description: 'Approves safe actions itself; asks only about the ones Claude flags as risky.', isDangerous: false },
    { id: 'bypassPermissions', label: 'Bypass permissions', description: 'Never asks: the worktree and the sandbox are the only guards.', isDangerous: true },
  ],
  default: 'auto',
}

// When Claude can't use Auto (an older `claude`, or a plan, model or setup
// without it), a Build turn runs in `default` and says why. The saved choice
// is left alone.
const AUTO: ClaudePermissionModeId = 'auto'
const FALLBACK: ClaudePermissionModeId = 'default'

const SOME_REASON = "Claude can't use Auto with this plan, model or setup."

// Whether what Claude said is an error naming Auto as a Permission mode: the
// option refusing `auto` (`option '--permission-mode <mode>' argument 'auto'
// is invalid`), or Auto mode by name. Not just any line with "auto" in it.
const isAboutAuto = (said: string): boolean => /(--permission-mode|permission mode)\b[^\n]*\bauto\b|\bauto mode\b/i.test(said)

// What Claude said, as a sentence the page can show.
const sentence = (said: string): string => {
  const text = said.trim().replace(/\s+/g, ' ')

  return text === '' ? "Claude didn't say why." : /[.!?]$/.test(text) ? text : `${text}.`
}

// Why, in words, from what Claude said. An older version refuses the option's
// value, and lists the ones it knows (with `plan` among them), so it comes first.
const reasonOf = (said: string): string =>
  /invalid|allowed choices|unknown option/i.test(said)
    ? 'This claude is too old for Auto: update it to use Auto.'
    : /\bplan\b|subscription/i.test(said)
      ? "Your Claude plan doesn't include Auto."
      : /\bmodel\b/i.test(said)
        ? "Auto isn't available with this model."
        : /opt.?in|enable|turn(ed)? on/i.test(said)
          ? 'Auto has to be turned on in Claude first.'
          : SOME_REASON

// The choices, with Auto greyed out for `reason` when there is one.
const modesFor = (reason: string | undefined): PermissionModes =>
  reason === undefined ? PERMISSION_MODES : { ...PERMISSION_MODES, choices: PERMISSION_MODES.choices.map(one => (one.id === AUTO ? { ...one, unavailable: reason } : one)) }

// What `claude --version` prints, or '' when it can't be told.
const versionOf = async (deps: Deps): Promise<string> => {
  try {
    const result = await deps.run(['claude', '--version'], { cwd: deps.dataDir, env: harnessEnv(deps.env) })

    return result.code === 0 ? result.stdout.trim() : ''
  } catch {
    return ''
  }
}

const billingOf = (status: Record<string, unknown>): Billing => {
  // A Console login reads as `claude.ai` too, but names the key it made.
  if (typeof status.apiKeySource === 'string' || status.authMethod === 'api_key' || status.authMethod === 'api_key_helper') {
    return 'api-key'
  }

  return status.authMethod === 'claude.ai' ? 'subscription' : 'other'
}

// The model the user picked in Claude itself. It is kept in their settings
// file, which a run leaves out, so this one value is read from it and named
// on the command line. An ANTHROPIC_MODEL variable still reaches Claude and
// wins over that file, as it does in the user's own sessions.
const ownModel = async (deps: Deps): Promise<string | null> => {
  if (deps.env.ANTHROPIC_MODEL) {
    return null
  }

  const folder = deps.env.CLAUDE_CONFIG_DIR || join(deps.env.USERPROFILE || deps.env.HOME || homedir(), '.claude')

  try {
    const { model } = JSON.parse(await deps.files.read(join(folder, 'settings.json'))) as { model?: unknown }

    return isModel(model) && model !== '' ? model : null
  } catch {
    // No settings file: Claude's default.
    return null
  }
}

// The permission rules of the main checkout's own `.claude` settings, which
// a Build's worktree lacks whenever they are gitignored or local. Only the
// allow, deny and ask lists: no hooks, MCP servers or other settings. Null
// when there are none, or no file can be read.
const RULE_LISTS = ['allow', 'deny', 'ask'] as const
const SETTINGS_FILES = ['settings.json', 'settings.local.json']

const checkoutRules = async (deps: Deps, checkout: string | undefined): Promise<string | null> => {
  if (checkout === undefined) {
    return null
  }

  const rules = new Map<string, Set<string>>(RULE_LISTS.map(list => [list, new Set()]))

  for (const name of SETTINGS_FILES) {
    let permissions: Record<string, unknown> = {}

    try {
      const settings = JSON.parse(await deps.files.read(join(checkout, '.claude', name))) as { permissions?: unknown }

      permissions = typeof settings.permissions === 'object' && settings.permissions !== null ? (settings.permissions as Record<string, unknown>) : {}
    } catch {
      // Missing or unreadable: it adds no rules.
    }

    for (const list of RULE_LISTS) {
      const said = permissions[list]

      for (const rule of Array.isArray(said) ? said : []) {
        if (typeof rule === 'string' && rule.trim() !== '') {
          rules.get(list)?.add(rule)
        }
      }
    }
  }

  const kept = Object.fromEntries([...rules].filter(([, one]) => one.size > 0).map(([list, one]) => [list, [...one]]))

  return Object.keys(kept).length === 0 ? null : JSON.stringify({ permissions: kept })
}

// A Build turn's command line: none of what holds a reading turn to our
// command tool, and prompts asked of the server on stdin.
const ownArgvOf = (deps: Deps, request: TurnRequest, model: string | null, rules: string | null): string[] => [
  'claude',
  '--print',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--permission-prompts',
  'host',
  '--permission-prompt-tool',
  'stdio',
  ...(request.permissionMode === undefined ? [] : ['--permission-mode', request.permissionMode]),
  '--plugin-dir',
  deps.pluginRoot,
  '--add-dir',
  deps.pluginRoot,
  // The run's attachments, as in a run with only our tools.
  ...request.readDirs.flatMap(dir => ['--add-dir', dir]),
  '--json-schema',
  JSON.stringify(request.schema),
  '--append-system-prompt',
  request.instructions,
  ...(model === null ? [] : ['--model', model]),
  ...(request.conversation === null ? [] : ['--resume', request.conversation]),
  // On top of what Claude reads in the worktree, nothing written into it.
  ...(rules === null ? [] : ['--settings', rules]),
]

// The most of a file write a prompt keeps to show.
const EDIT_KEPT = 20_000

const kept = (text: string): string => (text.length > EDIT_KEPT ? `${text.slice(0, EDIT_KEPT)}\n… (${text.length - EDIT_KEPT} more characters)` : text)

// What a permission prompt would let a tool do: the command itself first,
// or the path it touches; the agent's own description apart, never in
// front of the command; and for a file write, what it would write.
const promptOf = (input: Record<string, unknown>): Omit<PermissionAsk, 'id' | 'tool'> => {
  const said = (name: string, from: Record<string, unknown> = input) => (typeof from[name] === 'string' && (from[name] as string).trim() !== '' ? (from[name] as string).trim() : null)
  const raw = (name: string, from: Record<string, unknown> = input) => (typeof from[name] === 'string' ? (from[name] as string) : null)
  const command = said('command')

  if (command !== null) {
    const description = said('description')

    return description === null ? { text: command } : { text: command, said: description }
  }

  const path = said('file_path') ?? said('notebook_path')
  const what = path ?? ['url', 'path', 'pattern', 'prompt'].map(name => said(name)).find(one => one !== null)
  const text = what ?? JSON.stringify(input).slice(0, 300)

  if (path === null) {
    return { text }
  }

  const replacements = Array.isArray(input.edits) ? input.edits.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null) : [input]
  const edits = replacements.flatMap(one => {
    const after = raw('new_string', one) ?? raw('content', one) ?? raw('new_source', one)

    return after === null ? [] : [{ path, before: kept(raw('old_string', one) ?? ''), after: kept(after) }]
  })

  return edits.length === 0 ? { text } : { text, edits }
}

const argvOf = (deps: Deps, request: TurnRequest, model: string | null): string[] => [
  'claude',
  '--print',
  // Neither the user's nor the project's settings, rules, hooks and MCP
  // servers. `--restricted` also keeps the file tools inside the working folders.
  '--restricted',
  '--setting-sources',
  '',
  '--strict-mcp-config',
  '--mcp-config',
  JSON.stringify({
    mcpServers: {
      [SERVER]: {
        type: 'stdio',
        command: process.execPath,
        args: [COMMAND_TOOL, '--cwd', request.cwd, '--commands', JSON.stringify(request.commands)],
        alwaysLoad: true,
      },
    },
  }),
  '--plugin-dir',
  deps.pluginRoot,
  '--add-dir',
  deps.pluginRoot,
  // The run's attachments, read with the file tools like any other file.
  ...request.readDirs.flatMap(dir => ['--add-dir', dir]),
  '--tools',
  [...FILE_TOOLS, ...(request.skills.length === 0 ? [] : ['Skill'])].join(','),
  '--allowedTools',
  [RUN_TOOL, ...request.skills.map(skill => `Skill(dev-skills:${skill})`)].join(','),
  // What isn't allowed is refused, never asked.
  '--permission-mode',
  'dontAsk',
  '--permission-prompts',
  'none',
  '--output-format',
  'stream-json',
  '--verbose',
  '--json-schema',
  JSON.stringify(request.schema),
  '--append-system-prompt',
  request.instructions,
  ...(model === null ? [] : ['--model', model]),
  ...(request.conversation === null ? [] : ['--resume', request.conversation]),
  ...(request.conversation !== null && request.isBranch === true ? ['--fork-session'] : []),
]

type Block = { type?: string; id?: string; name?: string; text?: string; input?: Record<string, unknown>; tool_use_id?: string; is_error?: boolean; content?: unknown }

// The tools that start a sub-agent: Claude Code's Task, named Agent since.
const AGENT_TOOLS = new Set(['Task', 'Agent'])

const agentLabel = (input: Record<string, unknown>): string =>
  [input.description, input.subagent_type].find((one): one is string => typeof one === 'string' && one.trim() !== '')?.trim() ?? 'Sub-agent'
type Line = {
  type?: string
  request_id?: string
  // On a control response: whether it worked, and Claude's error if not.
  response?: { subtype?: string; request_id?: string; error?: unknown }
  request?: { subtype?: string; tool_name?: string; input?: Record<string, unknown> }
  subtype?: string
  session_id?: string
  is_error?: boolean
  result?: unknown
  errors?: unknown
  structured_output?: unknown
  permission_denials?: { tool_use_id?: string }[]
  // On the init line: the Permission mode the session started in.
  permissionMode?: string
  usage?: unknown
  modelUsage?: unknown
  message?: { id?: string; content?: Block[] | string; usage?: unknown }
}

const stepOf = (block: Block, commands: readonly Command[]): RunStep | null => {
  const { id = '', input = {} } = block

  if (block.type === 'text') {
    return (block.text ?? '').trim() === '' ? null : { id, kind: 'note', text: (block.text ?? '').trim(), isRefused: false }
  }

  // Its structured reply arrives as a tool call too.
  if (block.type !== 'tool_use' || block.name === 'StructuredOutput') {
    return null
  }

  if (block.name === RUN_TOOL) {
    const argv = Array.isArray(input.argv) ? input.argv : [JSON.stringify(input)]

    return { id, kind: 'command', text: shown(argv), isRefused: !isAllowed(commands, argv) }
  }

  const what = [input.command, input.file_path, input.pattern, input.path, input.skill].filter(one => typeof one === 'string').join(' in ')

  return { id, kind: 'tool', text: `${block.name} ${what}`.trim(), isRefused: false }
}

// A tool result's text: given as a string, or as text blocks.
const resultText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.flatMap(one => (typeof one === 'object' && one !== null && typeof (one as Block).text === 'string' ? [(one as Block).text as string] : [])).join('\n')
      : ''

const errorOf = (last: Line | null, stderr: string, code: number): string => {
  const said = [last?.result, ...(Array.isArray(last?.errors) ? last.errors : [])].filter(one => typeof one === 'string' && one.trim() !== '')

  return said.join('\n') || stderr.trim() || (last?.subtype ? `Claude stopped: ${last.subtype.replaceAll('_', ' ')}.` : `Claude ended without a reply (exit code ${code}).`)
}

// Reads the lines Claude prints, one JSON object each. A permission prompt's
// input is kept until the user answers it.
// `onMode`: the Permission mode the init line names. `onRefused`: Claude
// answered one of the server's own control requests with an error.
type ReaderHooks = { onMode?: (mode: string) => void; onRefused?: (requestId: string, error: string) => void }

const createReader = (commands: readonly Command[], events: TurnEvents, { onMode = () => undefined, onRefused = () => undefined }: ReaderHooks = {}) => {
  const steps = new Map<string, RunStep>()
  const asked = new Map<string, Record<string, unknown>>()
  // The sub-agents started and not yet ended, by their tool call's id.
  const agents = new Set<string>()
  let last: Line | null = null
  let conversation = ''
  let texts = 0
  let hasStarted = false
  // Each API call's usage, by its message: a message prints a line per
  // block, each with the same usage.
  const calls = new Map<string, Tokens>()
  const tell = (tokens: Tokens) => events.onTokens?.(tokens)

  const refuse = (id: string | undefined) => {
    const step = steps.get(id ?? '')

    if (step !== undefined && !step.isRefused) {
      const refused = { ...step, isRefused: true }

      steps.set(step.id, refused)
      events.onStep(refused)
    }
  }

  return {
    onLine: (text: string) => {
      let line: Line

      try {
        line = JSON.parse(text) as Line
      } catch {
        return
      }

      if (typeof line.session_id === 'string' && line.session_id !== conversation) {
        conversation = line.session_id
        events.onConversation(conversation)
      }

      if (line.type === 'system' && line.subtype === 'init') {
        hasStarted = true

        if (typeof line.permissionMode === 'string') {
          onMode(line.permissionMode)
        }
      }

      if (line.type === 'assistant' && typeof line.message?.id === 'string' && line.message.usage !== undefined) {
        calls.set(line.message.id, claudeUsage(line.message.usage))
        tell([...calls.values()].reduce(addTokens, NO_TOKENS))
      }

      if (line.type === 'assistant' && Array.isArray(line.message?.content)) {
        for (const block of line.message.content) {
          if (block.type === 'tool_use' && AGENT_TOOLS.has(block.name ?? '') && typeof block.id === 'string' && !agents.has(block.id)) {
            agents.add(block.id)
            events.onAgent?.({ id: block.id, label: agentLabel(block.input ?? {}), isRunning: true })
          }

          const step = stepOf(block, commands)

          if (step !== null) {
            texts += 1
            const known = { ...step, id: step.id || `text-${texts}` }

            steps.set(known.id, known)
            events.onStep(known)
          }
        }
      }

      // A sub-agent ends with its tool call's result, and a command's result
      // is what it printed.
      if (line.type === 'user' && Array.isArray(line.message?.content)) {
        for (const block of line.message.content) {
          if (block.type === 'tool_result' && typeof block.tool_use_id === 'string' && agents.delete(block.tool_use_id)) {
            events.onAgent?.({ id: block.tool_use_id, label: '', isRunning: false })
          }

          const step = block.type === 'tool_result' ? steps.get(block.tool_use_id ?? '') : undefined

          if (step?.kind === 'command') {
            const printed = { ...step, output: { text: resultText(block.content), isError: block.is_error === true } }

            steps.set(step.id, printed)
            events.onStep(printed)
          }
        }
      }

      if (line.type === 'control_request' && line.request?.subtype === 'can_use_tool' && typeof line.request_id === 'string') {
        const input = line.request.input ?? {}

        asked.set(line.request_id, input)
        events.onPermission?.({ id: line.request_id, tool: line.request.tool_name ?? 'a tool', ...promptOf(input) })
      }

      if (line.type === 'control_response' && line.response?.subtype === 'error' && typeof line.response.request_id === 'string') {
        onRefused(line.response.request_id, typeof line.response.error === 'string' ? line.response.error : '')
      }

      if (line.type === 'result') {
        last = line
        line.permission_denials?.forEach(denied => refuse(denied.tool_use_id))
        // The turn's own total, every model and sub-agent in it.
        const total = claudeModelUsage(line.modelUsage) ?? (line.usage === undefined ? null : claudeUsage(line.usage))

        if (total !== null) {
          tell(total)
        }
      }
    },
    hasReplied: () => last !== null,
    // Whether the session started: its init line came.
    hasStarted: () => hasStarted,
    // The control response that answers prompt `id`, or null when it was
    // never asked or is answered.
    answer: (id: string, isAllowed: boolean): string | null => {
      const input = asked.get(id)

      if (input === undefined) {
        return null
      }

      asked.delete(id)
      const response = isAllowed ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The user denied this in the dev-skills UI.' }

      return `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })}\n`
    },
    end: (code: number, stderr: string): TurnEnd =>
      last !== null && last.is_error !== true && last.structured_output !== undefined
        ? { reply: last.structured_output }
        : last !== null && last.is_error !== true && last.subtype === 'success'
          ? { reply: null }
          : { error: errorOf(last, stderr, code) },
  }
}

// Why Auto can't be used, as the last turn to try it found, with the
// `claude --version` that found it: the status greys Auto out with it until
// the version changes (an update may bring Auto) or a turn starts in Auto.
type AutoMark = { reason: string; version: Promise<string> }

// The Claude harness. What it learns about Auto is its own, kept for each
// server it serves (by that server's Deps), and gone with the server.
export const createClaude = (): Harness => {
  const autoMarks = new WeakMap<Deps, AutoMark>()

  const markAutoUnavailable = (deps: Deps, reason: string) => {
    autoMarks.set(deps, { reason, version: versionOf(deps) })
  }

  // The reason Auto is unavailable, once a newer claude has dropped a mark
  // left by an older one.
  const autoReason = async (deps: Deps): Promise<string | undefined> => {
    const mark = autoMarks.get(deps)

    if (mark === undefined) {
      return undefined
    }

    const [then, now] = await Promise.all([mark.version, versionOf(deps)])

    if (then !== now && autoMarks.get(deps) === mark) {
      autoMarks.delete(deps)
    }

    return autoMarks.get(deps)?.reason
  }

  return {
    id: 'claude',
    canBranch: true,
    permissionModes: PERMISSION_MODES,
    status: async deps => {
      // Without the user's setting files, as a Skill run starts it: an API key
      // set in one of them is not what a run would be billed to.
      const [result, reason] = await Promise.all([deps.run(['claude', '--setting-sources', '', 'auth', 'status'], { cwd: deps.dataDir, env: harnessEnv(deps.env) }), autoReason(deps)])
      const about = {
        id: 'claude',
        name: 'Claude',
        loginCommand: 'claude auth login',
        planName: 'Claude subscription',
        apiKeyHelp: 'If a variable such as ANTHROPIC_API_KEY holds the key, unset it and restart the UI from a new session.',
        permissionModes: modesFor(reason),
      } as const

      if (result.isNotFound) {
        return { ...about, state: 'not-installed', billing: null }
      }

      // Signed out, it exits with 1 and still prints its status. The account
      // details in it (email, organization) go no further.
      let status: Record<string, unknown> | null = null

      try {
        status = JSON.parse(result.stdout) as Record<string, unknown> | null
      } catch {
        // Not a status: a version without the command, or a failure.
      }

      return status?.loggedIn === true
        ? { ...about, state: 'signed-in', billing: billingOf(status) }
        : { ...about, state: status?.loggedIn === false ? 'signed-out' : 'unknown', billing: null }
    },
    turn: (deps, request, events) => {
      const { input } = request
      const isOwn = request.tools === 'own'
      // Whether the turn's program was started in Auto, once it is.
      let isAuto = false
      let modeFallback: ModeFallback | null = null
      // The Permission mode a program of the turn starts in: a change before
      // it starts goes on its command line.
      let startMode = request.permissionMode
      // The one the program at work runs in, as far as the server knows.
      let runsIn: string | undefined = startMode
      // Each mode change sent, by its control request's id, with the mode it
      // left, so a refused one is put back.
      const sent = new Map<string, { mode: PermissionModeId; left: string | undefined }>()
      let modeChanges = 0

      const noteFallback = (next: ModeFallback) => {
        if (modeFallback?.mode === next.mode && modeFallback.used === next.used && modeFallback.reason === next.reason) {
          return
        }

        modeFallback = next

        if (next.mode === AUTO) {
          markAutoUnavailable(deps, next.reason)
        }

        events.onFallback?.(next)
      }

      const reader = createReader(request.commands, events, {
        onMode: mode => {
          runsIn = mode

          if (!isAuto) {
            return
          }

          if (mode === AUTO) {
            autoMarks.delete(deps)
          } else if (modeFallback === null) {
            // Claude started in another mode by itself, and ran on in it.
            noteFallback({ mode: AUTO, used: mode, reason: SOME_REASON })
          }
        },
        onRefused: (requestId, error) => {
          const change = sent.get(requestId)

          if (change === undefined) {
            return
          }

          sent.delete(requestId)
          runsIn = change.left
          noteFallback({ mode: change.mode, used: change.left ?? FALLBACK, reason: change.mode === AUTO && isAboutAuto(error) ? reasonOf(error) : sentence(error) })
        },
      })
      // A skill that takes no arguments is typed as its name alone.
      const said = 'skill' in input ? `/dev-skills:${input.skill}${input.args === '' ? '' : ` ${input.args}`}` : input.text
      let isStopped = false
      let program: ReturnType<Deps['stream']> | null = null

      const run = async (): Promise<TurnEnd> => {
        const model = request.model ?? (await ownModel(deps))
        const rules = isOwn ? await checkoutRules(deps, request.checkout) : null

        if (isStopped) {
          return { error: 'Stopped.' }
        }

        // One program of the turn, starting in `mode`.
        const once = (mode: PermissionModeId | undefined) => {
          const asked = mode === undefined ? request : { ...request, permissionMode: mode }

          runsIn = mode

          const started = deps.stream(isOwn ? ownArgvOf(deps, asked, model, rules) : argvOf(deps, request, model), {
            cwd: request.cwd,
            env: harnessEnv(deps.env),
            // On stdin, so what the user or an Issue wrote is never on a command line.
            input: isOwn ? `${JSON.stringify({ type: 'user', message: { role: 'user', content: said }, parent_tool_use_id: null, session_id: '' })}\n` : said,
            onLine: line => {
              reader.onLine(line)

              // In stream-json, Claude waits for more input once it has replied.
              if (isOwn && reader.hasReplied()) {
                started.endInput?.()
              }
            },
            keepStdinOpen: isOwn,
          })

          program = started

          return started.done
        }

        isAuto = isOwn && startMode === AUTO
        let { code, stderr } = await once(startMode)

        if (isAuto && !reader.hasStarted() && code !== 0 && isAboutAuto(stderr) && !isStopped) {
          // Refused before it started, naming Auto: the turn again, in default.
          noteFallback({ mode: AUTO, used: FALLBACK, reason: reasonOf(stderr) })
          startMode = FALLBACK
          ;({ code, stderr } = await once(FALLBACK))
        } else if (modeFallback !== null && modeFallback.mode === AUTO && modeFallback.reason === SOME_REASON && isAboutAuto(stderr)) {
          // It ran on in another mode, and said why only as it ended. A
          // reason already found is kept.
          noteFallback({ ...modeFallback, reason: reasonOf(stderr) })
        }

        return reader.end(code, stderr)
      }

      const done = run()

      return {
        done,
        stop: async () => {
          isStopped = true
          await program?.stop()
          await done
        },
        permit: (id, isAllowed) => {
          const response = reader.answer(id, isAllowed)

          if (response !== null) {
            program?.write(response)
          }
        },
        ...(isOwn
          ? {
              // Claude Code's control request, as the Agent SDK sends it: only
              // for a mode the program isn't in, and never Auto to one that
              // has refused it.
              setPermissionMode: (mode: PermissionModeId) => {
                if (mode === AUTO && modeFallback?.mode === AUTO) {
                  return
                }

                startMode = mode

                if (program === null || mode === runsIn) {
                  return
                }

                modeChanges += 1
                const id = `permission-mode-${modeChanges}`

                sent.set(id, { mode, left: runsIn })
                runsIn = mode
                program.write(`${JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'set_permission_mode', mode } })}\n`)
              },
            }
          : {}),
      }
    },
  }
}

export const claude: Harness = createClaude()
