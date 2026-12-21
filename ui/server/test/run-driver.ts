// Driving Skill runs through the API, for every test file that needs one.

import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

import { issue, projectFiles } from './fixture.ts'
import { DATA, fake, PLUGIN, when } from './harness.ts'
import type { Answer, Fake } from './harness.ts'
import type { RunReply, SkillRun } from '../types.ts'

export const SETTINGS = `${DATA}/skill-run-settings.json`
export const ON = { [SETTINGS]: JSON.stringify({ machine: { enabled: true } }) }
const SIGNED_IN = JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' })
export const idea = (over: Record<string, unknown> = {}) =>
  JSON.stringify(issue({ number: 42, title: 'Offline mode', labels: [{ name: 'idea' }, { name: 'idea:development' }], ...over }))

// The repo has every Idea label, so a write needs none made.
export const IDEA_LABELS = JSON.stringify(['idea', ...['new', 'planning', 'grooming', 'has-spec', 'has-tickets', 'development', 'done', 'shipped', 'rejected'].map(one => `idea:${one}`)].map(name => ({ name })))

export const answers = (over: Answer[] = []): Answer[] => [
  ...over,
  when(['claude', '--setting-sources', '', 'auth', 'status'], SIGNED_IN),
  when(['gh', 'issue', 'view', '42'], idea()),
  when(['gh', 'issue', 'view', '43'], JSON.stringify(issue({ number: 43, labels: [{ name: 'idea' }, { name: 'idea:new' }] }))),
  when(['gh', 'label', 'list'], IDEA_LABELS),
]

export const server = (options: { answers?: Answer[]; files?: Record<string, string>; env?: Record<string, string> } = {}) =>
  fake({ files: projectFiles({ ...ON, ...options.files }), answers: answers(options.answers), ...(options.env === undefined ? {} : { env: options.env }) })

export const start = (on: Fake, body: Record<string, unknown> = { skill: 'check', idea: 42 }) => on.post('/_/api/projects/app/runs', body)
export const runOf = async (answer: Response) => {
  assert.equal(answer.status, 200)

  return ((await answer.json()) as { run: SkillRun }).run
}
export const read = async (on: Fake, id = 42) => ((await (await on.get(`/_/api/projects/app/ideas/${id}/run`)).json()) as { run: SkillRun | null }).run
export const tell = (on: Fake, verb: 'stop' | 'decline' | 'answer' | 'draft' | 'reply' | 'retry', body: unknown, id = 42) => on.post(`/_/api/projects/app/ideas/${id}/run/${verb}`, body)

// The run once it is no longer working.
export const settled = async (on: Fake, id = 42): Promise<SkillRun> => {
  for (let tries = 0; tries < 200; tries += 1) {
    const run = await read(on, id)

    if (run !== null && run.state !== 'working') {
      return run
    }

    await wait(5)
  }

  throw new Error('the run never settled')
}

export const RIGHT: RunReply = { message: 'The status is right.', evidence: [{ text: 'PR #7 is open', url: 'https://github.com/acme/app/pull/7' }], isFinished: true, questions: [] }
export const WRONG: RunReply = {
  message: 'Everything is merged.',
  evidence: [{ text: 'PR #7 is merged', url: null }],
  isFinished: false,
  questions: [
    {
      text: 'Move #42 Offline mode from development to done?',
      recommended: 'Yes',
      choices: ['No'],
      change: { kind: 'idea-status', idea: 42, from: 'development', to: 'done' },
    },
  ],
}

export const result = (reply: unknown, over: Record<string, unknown> = {}) => ({ type: 'result', subtype: 'success', is_error: false, structured_output: reply, ...over })
export const use = (id: string, name: string, input: unknown) => ({ type: 'assistant', session_id: 'talk-1', message: { content: [{ type: 'tool_use', id, name, input }] } })

// Starts a check and ends its first turn with `reply`.
export const checked = async (reply: unknown, on?: Fake) => {
  const one = on ?? (await server())

  await runOf(await start(one))
  one.programs.at(-1)?.print({ type: 'system', subtype: 'init', session_id: 'talk-1' }, result(reply))
  one.programs.at(-1)?.end()

  return { on: one, run: await settled(one) }
}

// ---------------------------------------------------------------- permission

export const FIELDS = '<fields>'
export const SCRIPT = `${PLUGIN}/skills/engineering/sync-shipped/scripts/sync-shipped.mjs`

export const READING = [
  ['gh', 'repo', 'view', '--json', FIELDS],
  ['gh', 'issue', 'view', '<n>', '--json', FIELDS],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', 'parent-issue:acme/app#<n>', '--json', FIELDS],
  ['gh', 'issue', 'list', '--state', 'all', '--limit', '200', '--search', '<n> in:body', '--json', FIELDS],
  ['gh', 'pr', 'list', '--state', 'all', '--limit', '100', '--search', '<n>', '--json', FIELDS],
  ['gh', 'pr', 'view', '<n>', '--json', FIELDS],
  ['gh', 'release', 'list', '--limit', '100', '--json', FIELDS],
  ['git', 'ls-remote', '--heads', 'origin'],
  ['git', 'fetch', 'origin', '--tags'],
  ['git', 'log', '--oneline', 'origin/<branch>..origin/<branch>'],
  ['git', 'tag', '--contains', '<commit>'],
  ['git', 'branch', '-vv'],
  ['git', 'worktree', 'list'],
  ['node', SCRIPT, '42', '--preview'],
]

// An argument vector with the JSON arguments parsed and the reply format,
// which is not a permission, left out.
export const readable = (argv: string[]) => {
  const value = (name: string) => argv[argv.indexOf(name) + 1] ?? ''
  const { mcpServers } = JSON.parse(value('--mcp-config')) as { mcpServers: Record<string, { command: string; args: string[] }> }

  return {
    argv: argv.map((word, at) => (['--mcp-config', '--json-schema', '--append-system-prompt'].includes(argv[at - 1] ?? '') ? '…' : word.replaceAll('\\', '/'))),
    servers: Object.keys(mcpServers),
    tool: mcpServers['dev-skills'],
  }
}

// The commands a turn was given beyond those of a reading turn, which every
// turn starts with; and whether it could call skills.
export const unlocked = (argv: string[] = []) => {
  const commands = JSON.parse(readable(argv).tool?.args[4] ?? '') as string[][]

  assert.deepEqual(commands.slice(0, READING.length), READING)

  return { commands: commands.slice(READING.length), tools: argv[argv.indexOf('--tools') + 1], allowed: argv[argv.indexOf('--allowedTools') + 1] }
}
