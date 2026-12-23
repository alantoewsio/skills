// A stand-in for the `codex` program: `codex login status`, and `codex
// app-server` speaking JSON lines as Codex CLI 0.163.0 does (shapes recorded
// from it, shortened; ids made up). STAND_IN names a JSON file with what a
// turn does; every process notes what it was started with and what it read
// in `<file>.seen`.
// CommonJS, so it runs from any folder.
const { spawn } = require('node:child_process')
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
const { createInterface } = require('node:readline')

const args = process.argv.slice(2)
const plan = JSON.parse(readFileSync(process.env.STAND_IN, 'utf8'))
const THREAD = '01a29a4e-dc49-7ad3-98aa-000000000001'
const print = message => process.stdout.write(`${JSON.stringify(message)}\n`)
// One line per process when it starts, and one per message it reads, at
// once: the server may end it any moment.
const note = entry => appendFileSync(`${process.env.STAND_IN}.seen`, `${JSON.stringify({ pid: process.pid, ...entry })}\n`)

note({ args, cwd: process.cwd(), env: Object.keys(process.env) })

if (args[0] === 'login') {
  process.stderr.write('Logged in using ChatGPT\n')
  process.exit(0)
}

let asked = 0
const waiting = new Map()
// A request to the client, as Codex sends one: the answer comes back by id.
const ask = (method, params) =>
  new Promise(resolve => {
    const id = asked
    asked += 1
    waiting.set(id, resolve)
    print({ method, id, params })
  })

const item = (method, thing, turnId) => print({ method, params: { item: thing, threadId: THREAD, turnId, startedAtMs: 1 } })

const turn = async (turnId, params) => {
  print({ method: 'thread/status/changed', params: { threadId: THREAD, status: { type: 'active', activeFlags: [] } } })
  print({ method: 'turn/started', params: { threadId: THREAD, turn: { id: turnId, items: [], status: 'inProgress', error: null } } })
  const user = { type: 'userMessage', id: 'u-1', clientId: null, content: params.input }

  item('item/started', user, turnId)
  item('item/completed', user, turnId)

  if (plan.isEndless) {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true })

    writeFileSync(`${process.env.STAND_IN}.pids`, JSON.stringify([process.pid, child.pid]))

    return
  }

  if (plan.model === 'no-such-model') {
    const message = JSON.stringify({ type: 'error', status: 400, error: { type: 'invalid_request_error', message: "The 'no-such-model' model is not supported when using Codex with a ChatGPT account.", code: 'model_not_found' } })

    print({ method: 'error', params: { error: { message, codexErrorInfo: 'other' }, willRetry: false, threadId: THREAD, turnId } })

    return print({ method: 'turn/completed', params: { threadId: THREAD, turn: { id: turnId, items: [], status: 'failed', error: { message, codexErrorInfo: 'other' } } } })
  }

  const commentary = { type: 'agentMessage', id: 'msg-1', text: 'I’ll read the Idea first.', phase: 'commentary', memoryCitation: null, delivery: null, questions: null }

  item('item/started', { ...commentary, text: '' }, turnId)
  item('item/completed', commentary, turnId)
  const results = []

  for (const [at, call] of (plan.calls ?? []).entries()) {
    const tool = call.tool ?? 'run'
    const callId = `exec-${at}`
    const toolItem = { type: 'dynamicToolCall', id: callId, namespace: null, tool, arguments: call.arguments, status: 'inProgress', contentItems: null, success: null, durationMs: null }

    item('item/started', toolItem, turnId)
    const asking = ask('item/tool/call', { threadId: THREAD, turnId, callId, namespace: null, tool, arguments: call.arguments })

    // A call Codex doesn't wait for: the turn goes on.
    if (call.isNotWaiting) {
      continue
    }

    const answer = await asking

    item('item/completed', { ...toolItem, status: answer.result?.success ? 'completed' : 'failed', contentItems: answer.result?.contentItems ?? null, success: answer.result?.success ?? null }, turnId)
    results.push({ text: `${answer.result?.success ? 'ok' : 'error'}: ${answer.result?.contentItems?.[0]?.text}`, url: null })
  }

  // Goes on only once this file is there.
  while (plan.waitFor !== undefined && !existsSync(plan.waitFor)) {
    await new Promise(resolve => setTimeout(resolve, 25))
  }

  // Something a Skill run must never see.
  if (plan.request !== undefined) {
    const answer = await ask(plan.request.method, plan.request.params ?? {})

    results.push({ text: JSON.stringify(answer), url: null })
  }

  if (plan.item !== undefined) {
    item('item/started', plan.item, turnId)
  }

  // Token usage after each model call: that call's in `last`, the thread's so far in `total`.
  const total = { totalTokens: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 }

  for (const { turnId: other, ...last } of plan.usage ?? []) {
    for (const name of Object.keys(total)) {
      total[name] += last[name] ?? 0
    }

    print({ method: 'thread/tokenUsage/updated', params: { threadId: THREAD, turnId: other ?? turnId, tokenUsage: { total: { ...total }, last, modelContextWindow: 258400 } } })
  }

  const reply = plan.reply ?? { message: 'done', evidence: results, isFinished: true, questions: [] }
  const final = { type: 'agentMessage', id: 'msg-2', text: JSON.stringify(reply), phase: 'final_answer', memoryCitation: null, delivery: null, questions: null }

  item('item/started', { ...final, text: '' }, turnId)
  item('item/completed', final, turnId)
  print({ method: 'thread/status/changed', params: { threadId: THREAD, status: { type: 'idle' } } })
  print({ method: 'turn/completed', params: { threadId: THREAD, turn: { id: turnId, items: [final], status: 'completed', error: null } } })
}

const thread = params => ({ thread: { id: THREAD, environments: params.environments ?? [], ephemeral: false, modelProvider: 'openai', model: params.model ?? 'gpt-6.1-terra' }, model: params.model ?? 'gpt-6.1-terra' })

const handle = async message => {
  const { id, method, params = {} } = message

  switch (method) {
    case 'initialize':
      return { userAgent: 'dev-skills-ui/0.163.0', codexHome: 'C:\\Users\\someone\\.codex', platformFamily: 'windows', platformOs: 'windows' }
    case 'config/read':
      return { config: { model: 'gpt-6.1-terra', mcp_servers: plan.mcpServers ?? {} }, origins: {}, layers: null }
    case 'thread/start':
      setImmediate(() => print({ method: 'thread/started', params: thread(params) }))

      return thread(params)
    case 'thread/resume':
      return params.threadId === THREAD ? thread(params) : Promise.reject(new Error(`no rollout found for thread id ${params.threadId}`))
    case 'turn/start': {
      const turnId = `turn-${id}`

      setImmediate(() => void turn(turnId, params))

      return { turn: { id: turnId, items: [], status: 'inProgress', error: null } }
    }
    case 'turn/interrupt':
      setImmediate(() => print({ method: 'turn/completed', params: { threadId: THREAD, turn: { id: params.turnId, items: [], status: 'interrupted', error: null } } }))

      return {}
    default:
      return Promise.reject(new Error(`unknown method ${method}`))
  }
}

print({ method: 'remoteControl/status/changed', params: { status: 'disabled', serverName: 'stand-in', installationId: '0', environmentId: null } })

createInterface({ input: process.stdin })
  .on('line', async line => {
    const message = JSON.parse(line)

    note({ message })

    // An answer to one of ours.
    if (message.method === undefined) {
      return waiting.get(message.id)?.(message)
    }

    if (message.id === undefined) {
      return
    }

    try {
      print({ id: message.id, result: await handle(message) })
    } catch (error) {
      print({ id: message.id, error: { code: -32600, message: error.message } })
    }
  })
  .on('close', () => process.exit(0))
