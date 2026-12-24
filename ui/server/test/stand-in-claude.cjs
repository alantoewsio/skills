// A stand-in for the `claude` program: it prints output recorded from Claude
// Code 2.1.353 (shortened, ids and paths made up) and drives the tool it was
// given on the command line, as the real one does. STAND_IN names a JSON file
// with what to do. CommonJS, so it runs from any folder.
const { spawn } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const { createInterface } = require('node:readline')

const args = process.argv.slice(2)
const plan = JSON.parse(readFileSync(process.env.STAND_IN, 'utf8'))
const print = line => process.stdout.write(`${JSON.stringify(line)}\n`)
let session_id = '00000000-0000-4000-8000-000000000001'

const useTool = async calls => {
  const { command, args: toolArgs } = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers['dev-skills']
  const tool = spawn(command, toolArgs, { stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  let id = 0

  createInterface({ input: tool.stdout }).on('line', line => {
    const message = JSON.parse(line)

    waiting.get(message.id)(message.result)
  })

  const ask = (method, params) =>
    new Promise(resolve => {
      id += 1
      waiting.set(id, resolve)
      tool.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })

  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stand-in', version: '1' } })
  tool.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
  const { tools } = await ask('tools/list')
  const results = []

  for (const input of calls) {
    const toolId = `toolu_${results.length}`

    print({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: toolId, name: 'mcp__dev-skills__run', input }] }, parent_tool_use_id: null, session_id })
    const result = await ask('tools/call', { name: 'run', arguments: input })

    print({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: result.content[0].text, is_error: result.isError, tool_use_id: toolId }] }, parent_tool_use_id: null, session_id })
    results.push({ text: `${result.isError ? 'error' : 'ok'}: ${result.content[0].text}`, url: null })
  }

  tool.stdin.end()
  await new Promise(resolve => tool.on('close', resolve))

  return { tools, results }
}

// A Build turn: stream-json both ways. It takes one user message, asks for
// each of `plan.permissions` with a control request and waits for each
// answer, replies, and ends once its input does. A control request the
// server sends it (a new permission mode) is answered at once, as Claude
// does. `.seen` holds the message, the answers, those requests and what
// deny rules refused. Its init line names the Permission mode it was
// started in. `plan.autoUnavailable: 'version'` refuses Auto as an older
// `claude` does, before it starts.
const streamed = async () => {
  const asked = args.includes('--permission-mode') ? args[args.indexOf('--permission-mode') + 1] : 'default'

  if (plan.autoUnavailable === 'version' && asked === 'auto') {
    process.stderr.write("error: option '--permission-mode <mode>' argument 'auto' is invalid. Allowed choices are acceptEdits, bypassPermissions, default, dontAsk, plan.\n")
    process.exit(1)
  }
  const lines = createInterface({ input: process.stdin })
  const queued = []
  const waiting = []
  const requests = []

  lines.on('line', text => {
    const line = JSON.parse(text)

    if (line.type === 'control_request') {
      requests.push(line.request)
      print({ type: 'control_response', response: { subtype: 'success', request_id: line.request_id, response: { mode: line.request.mode } } })
    } else if (waiting.length > 0) {
      waiting.shift()(line)
    } else {
      queued.push(line)
    }
  })
  const next = () => (queued.length > 0 ? Promise.resolve(queued.shift()) : new Promise(resolve => waiting.push(resolve)))
  const ended = new Promise(resolve => lines.once('close', resolve))
  const message = await next()
  const answers = []

  print({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id, tools: ['Bash', 'Edit', 'Read', 'Task'], mcp_servers: [], model: 'claude-haiku-5-5', permissionMode: asked })

  // A call the `--settings` deny rules match is refused unasked, as Claude
  // does: `Tool(command)`, or `Tool(start:*)` for any command it starts.
  const settings = args.includes('--settings') ? JSON.parse(args[args.indexOf('--settings') + 1]) : {}
  const deny = settings.permissions?.deny ?? []
  const isDenied = ask =>
    deny.some(rule => {
      const said = `${ask.tool}(${ask.input.command ?? ''})`

      return rule.endsWith(':*)') ? said.startsWith(rule.slice(0, -3)) : said === rule
    })
  const denied = []

  for (const [index, ask] of (plan.permissions ?? []).entries()) {
    if (isDenied(ask)) {
      denied.push(ask.input.command)
      continue
    }

    print({ type: 'control_request', request_id: `perm-${index}`, request: { subtype: 'can_use_tool', tool_name: ask.tool, input: ask.input, tool_use_id: `toolu_${index}` } })
    answers.push(await next())
  }

  writeFileSync(`${process.env.STAND_IN}.seen`, JSON.stringify({ args, message, answers, denied, requests, cwd: process.cwd() }))
  print({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: '', session_id, permission_denials: [], structured_output: plan.reply })
  await ended
}

const main = async () => {
  if (args.includes('auth')) {
    return print({ loggedIn: true, authMethod: 'claude.ai' })
  }

  if (args.includes('--input-format')) {
    return streamed()
  }

  let input = ''

  for await (const chunk of process.stdin) {
    input += chunk
  }

  if (args.includes('--resume')) {
    session_id = args[args.indexOf('--resume') + 1]
  }

  writeFileSync(`${process.env.STAND_IN}.seen`, JSON.stringify({ args, input, cwd: process.cwd(), env: Object.keys(process.env) }))
  print({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id, tools: ['Glob', 'Grep', 'Read', 'StructuredOutput', 'mcp__dev-skills__run'], mcp_servers: [{ name: 'dev-skills', status: 'connected', source: 'dynamic' }], model: 'claude-haiku-5-5', permissionMode: 'dontAsk' })

  if (plan.isEndless) {
    // A program it started, which would outlive it. Node ends its children
    // with itself on Windows, unless they are detached; Claude Code isn't Node.
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true })

    writeFileSync(`${process.env.STAND_IN}.pids`, JSON.stringify([process.pid, child.pid]))
    setInterval(() => undefined, 1000)

    return
  }

  if (plan.isSignedOut) {
    print({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Not logged in · Please run /login' }] }, error: 'authentication_failed', session_id })
    print({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, result: 'Not logged in · Please run /login', session_id, total_cost_usd: 0, permission_denials: [] })
    process.exitCode = 1

    return
  }

  const { tools, results } = await useTool(plan.calls)

  print({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 3,
    result: '',
    session_id,
    permission_denials: [],
    structured_output: plan.reply ?? { message: tools.map(tool => tool.name).join(), evidence: results, isFinished: true, questions: [] },
  })
}

main()
