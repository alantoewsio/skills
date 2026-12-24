import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DATA, fake, notFound, registryWith, when } from './harness.ts'
import type { Fake } from './harness.ts'
import type { HarnessStatus, SkillRunSettings } from '../types.ts'

const files = (extra: Record<string, string> = {}) => ({
  [`${DATA}/ui-registry.json`]: registryWith({ slug: 'app', path: '/repo/app' }, { slug: 'notes', path: '/repo/notes' }),
  '/repo/app/.keep': '',
  '/repo/notes/.keep': '',
  ...extra,
})

const SAVED = `${DATA}/skill-run-settings.json`
// The Permission modes, none saved, and what that means for a run.
const NO_MODES = { claude: null, codex: null }
const DEFAULT_MODES = { claude: 'auto', codex: 'auto-review' }

const read = async (server: Fake, slug = 'app') => (await (await server.get(`/_/api/projects/${slug}/settings`)).json()) as SkillRunSettings

const save = async (server: Fake, body: unknown, slug = 'app') => {
  const answer = await server.post(`/_/api/projects/${slug}/settings`, body)

  assert.equal(answer.status, 200)

  return (await answer.json()) as SkillRunSettings
}

test('Skill runs are off, with no model chosen, until someone changes that', async () => {
  const server = await fake({ files: files() })

  assert.deepEqual(await read(server), {
    machine: { enabled: null, harness: null, models: { claude: null, codex: null }, permissionModes: NO_MODES },
    project: { enabled: null, harness: null, models: { claude: null, codex: null }, permissionModes: NO_MODES },
    effective: { enabled: false, harness: null, models: { claude: null, codex: null }, permissionModes: DEFAULT_MODES },
  })
  assert.equal(server.files.has(SAVED), false)
})

test('a machine default applies to every project', async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'machine', enabled: true, models: { claude: 'opus' } })

  assert.deepEqual((await read(server, 'app')).effective, { enabled: true, harness: null, models: { claude: 'opus', codex: null }, permissionModes: DEFAULT_MODES })
  assert.deepEqual((await read(server, 'notes')).effective, { enabled: true, harness: null, models: { claude: 'opus', codex: null }, permissionModes: DEFAULT_MODES })
})

test('a project overrides the machine, setting by setting, and only for itself', async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'machine', enabled: true, models: { claude: 'opus' } })
  await save(server, { scope: 'project', enabled: false })
  assert.deepEqual((await read(server, 'app')).effective, { enabled: false, harness: null, models: { claude: 'opus', codex: null }, permissionModes: DEFAULT_MODES })

  await save(server, { scope: 'project', models: { claude: 'claude-sonnet-5-5' } })
  assert.deepEqual((await read(server, 'app')).effective, { enabled: false, harness: null, models: { claude: 'claude-sonnet-5-5', codex: null }, permissionModes: DEFAULT_MODES })
  assert.deepEqual((await read(server, 'notes')).effective, { enabled: true, harness: null, models: { claude: 'opus', codex: null }, permissionModes: DEFAULT_MODES })
})

test('clearing an override brings the machine default back', async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'machine', enabled: true, models: { claude: 'opus' } })
  await save(server, { scope: 'project', enabled: false, models: { claude: 'haiku' } })

  const cleared = await save(server, { scope: 'project', enabled: null, models: { claude: null } })

  assert.deepEqual(cleared.project, { enabled: null, harness: null, models: { claude: null, codex: null }, permissionModes: NO_MODES })
  assert.deepEqual(cleared.effective, { enabled: true, harness: null, models: { claude: 'opus', codex: null }, permissionModes: DEFAULT_MODES })
})

test("a project can go back to the harness's own model when the machine names one", async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'machine', models: { claude: 'opus' } })

  const own = await save(server, { scope: 'project', models: { claude: '' } })

  assert.equal(own.project.models.claude, '')
  assert.equal(own.effective.models.claude, null)
})

test('changes saved at the same moment all land', async () => {
  const server = await fake({ files: files() })

  await Promise.all([
    save(server, { scope: 'machine', enabled: true }),
    save(server, { scope: 'machine', models: { claude: 'opus' } }),
    save(server, { scope: 'project', enabled: false }),
    save(server, { scope: 'project', enabled: false }, 'notes'),
  ])

  assert.deepEqual((await read(server)).machine, { enabled: true, harness: null, models: { claude: 'opus', codex: null }, permissionModes: NO_MODES })
  assert.equal((await read(server)).effective.enabled, false)
  assert.equal((await read(server, 'notes')).effective.enabled, false)
})

test("settings live apart from the server's address and token, and outlive a restart", async () => {
  const address = JSON.stringify({ host: '127.0.0.1', port: 4747, token: 'x'.repeat(48) })
  const first = await fake({ files: files({ [`${DATA}/ui-settings.json`]: address }) })

  await save(first, { scope: 'machine', enabled: true })
  assert.equal(first.files.get(`${DATA}/ui-settings.json`), address)
  assert.doesNotMatch(first.files.get(SAVED) ?? '', /token|x{48}/)

  // /dev-skills-ui writes the address again before it restarts the server.
  const second = await fake({ files: { ...Object.fromEntries(first.files), [`${DATA}/ui-settings.json`]: '{}' } })

  assert.equal((await read(second)).effective.enabled, true)
})

test('a slug given to another folder does not hand over the settings', async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'project', enabled: true })
  server.files.set(`${DATA}/ui-registry.json`, registryWith({ slug: 'app', path: '/elsewhere/app' }))

  assert.equal((await read(server)).effective.enabled, false)
})

test('an unreadable settings file means off', async () => {
  for (const text of ['{ not json', 'null', '{"machine":{"enabled":"yes","models":{"claude":"--flag"}},"projects":7}']) {
    const server = await fake({ files: files({ [SAVED]: text }) })

    assert.deepEqual((await read(server)).effective, { enabled: false, harness: null, models: { claude: null, codex: null }, permissionModes: DEFAULT_MODES })
  }
})

test('a change that is not one is refused and saves nothing', async () => {
  const server = await fake({ files: files() })

  for (const body of [
    null,
    {},
    { scope: 'everyone', enabled: true },
    { scope: 'machine', enabled: 'yes' },
    { scope: 'machine', models: { gpt: 'x' } },
    { scope: 'machine', models: { claude: 7 } },
    // Would read as an option on the harness's command line.
    { scope: 'machine', models: { claude: '--dangerously-skip-permissions' } },
    { scope: 'machine', models: { claude: 'opus and more' } },
  ]) {
    assert.equal((await server.post('/_/api/projects/app/settings', body)).status, 400, JSON.stringify(body))
  }

  assert.equal(server.files.has(SAVED), false)
})

test('turning Skill runs on starts nothing', async () => {
  const server = await fake({ files: files() })

  await save(server, { scope: 'machine', enabled: true })

  assert.deepEqual(server.ran, [])
})

// ---------------------------------------------------------------- harnesses

const STATUS = ['claude', '--setting-sources', '', 'auth', 'status']

// What `claude auth status` prints, account details included.
const signedIn = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    loggedIn: true,
    authMethod: 'claude.ai',
    apiProvider: 'firstParty',
    configDirectory: '/home/someone/.claude',
    email: 'someone@example.com',
    orgId: 'org-0000',
    orgName: 'Someone Org',
    subscriptionType: 'max',
    ...extra,
  })

const harnesses = async (server: Fake) => {
  const answer = await server.get('/_/api/harnesses')

  assert.equal(answer.status, 200)

  return (await answer.json()) as HarnessStatus[]
}

// Without its Permission modes, which permission-mode.spec.ts reads.
const statusOf = async (server: Fake, id: string) => {
  const { permissionModes: _, ...rest } = (await harnesses(server)).find(one => one.id === id) ?? {}

  return rest
}

const CLAUDE = {
  id: 'claude',
  name: 'Claude',
  loginCommand: 'claude auth login',
  planName: 'Claude subscription',
  apiKeyHelp: 'If a variable such as ANTHROPIC_API_KEY holds the key, unset it and restart the UI from a new session.',
}

test('Claude signed in to a subscription, with the account details left out', async () => {
  const server = await fake({ files: files(), answers: [when(STATUS, signedIn())] })

  // The whole answer: no email, organization, plan or folder.
  assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'signed-in', billing: 'subscription' })
  assert.deepEqual(server.ran.filter(({ argv }) => argv[0] === 'claude').map(({ argv, cwd }) => ({ argv, cwd })), [{ argv: STATUS, cwd: DATA }])
  assert.doesNotMatch([...server.files.values()].join('\n'), /someone@example\.com|org-0000/)
})

test('Claude not installed', async () => {
  const server = await fake({ files: files(), answers: [when(['claude'], notFound)] })

  assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'not-installed', billing: null })
})

test('Claude not signed in, which its status command reports with exit code 1', async () => {
  const stdout = JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' })
  const server = await fake({ files: files(), answers: [when(STATUS, { code: 1, stdout, stderr: '' })] })

  assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'signed-out', billing: null })
})

test('Claude billed to an API key: from the environment, a helper, or a Console login', async () => {
  for (const extra of [
    { authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY' },
    { authMethod: 'api_key_helper' },
    { authMethod: 'claude.ai', apiKeySource: '/login managed key' },
  ]) {
    const server = await fake({ files: files(), answers: [when(STATUS, signedIn(extra))] })

    assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'signed-in', billing: 'api-key' })
  }
})

test('Claude signed in some other way does not claim the subscription', async () => {
  for (const authMethod of ['oauth_token', 'third_party', 'something_new']) {
    const server = await fake({ files: files(), answers: [when(STATUS, signedIn({ authMethod }))] })

    assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'signed-in', billing: 'other' })
  }
})

test('a status that cannot be read is unknown, and its text is not passed on', async () => {
  for (const answer of [{ code: 1, stdout: '', stderr: 'failed for someone@example.com' }, 'someone@example.com', 'null', '{}']) {
    const server = await fake({ files: files(), answers: [when(STATUS, answer)] })

    assert.deepEqual(await statusOf(server, 'claude'), { ...CLAUDE, state: 'unknown', billing: null })
  }
})

test("Claude is called without the environment of the session that started the server, but with the user's own", async () => {
  const own = {
    PATH: '/bin',
    HOME: '/home/someone',
    ANTHROPIC_API_KEY: 'k',
    CLAUDE_CONFIG_DIR: '/home/someone/other',
    CLAUDE_CODE_USE_BEDROCK: '1',
    CLAUDE_CODE_GIT_BASH_PATH: 'C:/git/bash.exe',
  }
  const session = {
    CLAUDECODE: '1',
    CLAUDE_CODE_SESSION_ID: 's',
    CLAUDE_CODE_CHILD_SESSION: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CLAUDE_CODE_OAUTH_TOKEN: 'session-login',
    CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/s',
    CLAUDE_CODE_A_LATER_ADDITION: '1',
    CLAUDE_PLUGIN_ROOT: '/plugin',
    CLAUDE_PID: '1',
    CLAUDE_EFFORT: 'high',
    AI_AGENT: 'claude-code',
    // Windows names ignore case.
    Claude_Code_Session_Id: 's',
  }
  const server = await fake({ files: files(), env: { ...own, ...session }, answers: [when(STATUS, signedIn())] })

  await harnesses(server)

  assert.deepEqual(server.ran.find(({ argv }) => argv[0] === 'claude')?.env, own)
})
