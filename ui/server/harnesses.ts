// The harnesses a Skill run can use: the user's own installed programs,
// asked about themselves. Nothing here reads a login or a token, and the
// account details a program prints (email, organization) go no further.

import type { Deps } from './deps.ts'
import type { Billing, HarnessId, HarnessStatus } from './types.ts'

type Harness = { id: HarnessId; status: (deps: Deps) => Promise<HarnessStatus> }

// The user's own Claude settings that share the session's prefix. Everything
// else with it is dropped, so a variable a later Claude Code adds is too.
const USERS_OWN =
  /^CLAUDE_(CONFIG_DIR|CODE_(USE_(BEDROCK|VERTEX|FOUNDRY)|SKIP_(BEDROCK|VERTEX|FOUNDRY)_AUTH|GIT_BASH_PATH|SHELL|CLIENT_(CERT|KEY|KEY_PASSPHRASE)))$/i

// The server is started from a Claude Code session. A harness that inherits
// that session's variables could attach to it, or use its login.
export const harnessEnv = (env: Deps['env']): Deps['env'] =>
  Object.fromEntries(Object.entries(env).filter(([name]) => USERS_OWN.test(name) || !/^(CLAUDE|AI_AGENT$)/i.test(name)))

const claudeBilling = (status: Record<string, unknown>): Billing => {
  // A Console login reads as `claude.ai` too, but names the key it made.
  if (typeof status.apiKeySource === 'string' || status.authMethod === 'api_key' || status.authMethod === 'api_key_helper') {
    return 'api-key'
  }

  return status.authMethod === 'claude.ai' ? 'subscription' : 'other'
}

const claude: Harness = {
  id: 'claude',
  status: async deps => {
    const about = { id: 'claude', name: 'Claude', loginCommand: 'claude auth login' } as const
    // Without the user's setting files, as a Skill run starts it: an API key
    // set in one of them is not what a run would be billed to.
    const result = await deps.run(['claude', '--setting-sources', '', 'auth', 'status'], { cwd: deps.dataDir, env: harnessEnv(deps.env) })

    if (result.isNotFound) {
      return { ...about, state: 'not-installed', billing: null }
    }

    // Signed out, it exits with 1 and still prints its status.
    let status: Record<string, unknown> | null = null

    try {
      status = JSON.parse(result.stdout) as Record<string, unknown> | null
    } catch {
      // Not a status: a version without the command, or a failure.
    }

    return status?.loggedIn === true
      ? { ...about, state: 'signed-in', billing: claudeBilling(status) }
      : { ...about, state: status?.loggedIn === false ? 'signed-out' : 'unknown', billing: null }
  },
}

const HARNESSES: readonly Harness[] = [claude]

export const HARNESS_IDS: readonly HarnessId[] = HARNESSES.map(one => one.id)

export const harnessStatuses = (deps: Deps): Promise<HarnessStatus[]> => Promise.all(HARNESSES.map(one => one.status(deps)))
