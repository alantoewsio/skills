// Reload: updates the dev-skills plugin from where it was installed, through
// the `claude plugin` CLI, then reloads it in the session. register.tsx draws
// the button; this module owns the plugin lifecycle behind it. Functions that
// take `$` are declarations: the hooks loader follows `$` past an import only
// into a function declaration.

import type { EngineInterface } from 'claude-code'

const firstLine = (text: string): string => text.trim().split(/\r?\n/)[0] ?? ''

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// A plugin CLI run that failed: the command, for the toast, and its error.
class StepError extends Error {
  constructor(
    readonly step: string,
    message: string,
  ) {
    super(message)
  }
}

// Runs a `claude plugin ...` step; throws a StepError naming it when it
// can't start or exits non-zero. Updates fetch, so they get longer than 30 s.
async function runStep($: EngineInterface, argv: string[]): Promise<string> {
  const step = argv.join(' ')
  let result: Awaited<ReturnType<EngineInterface['process']['run']>>

  try {
    result = await $.process.run(argv, { timeoutMs: 120_000 })
  } catch (error) {
    throw new StepError(step, errorMessage(error))
  }

  if (result.exitCode !== 0) {
    throw new StepError(step, firstLine(result.stderr) || firstLine(result.stdout) || `exit code ${result.exitCode}`)
  }

  return result.stdout
}

// One row of `claude plugin list --json`. `readFromFolder` is there when
// the plugin's marketplace is a folder it is read from directly.
type InstalledPlugin = { id: string; version?: string; installPath?: string; readFromFolder?: string }

async function listInstalled($: EngineInterface): Promise<InstalledPlugin[]> {
  const argv = ['claude', 'plugin', 'list', '--json']
  const stdout = await runStep($, argv)

  try {
    const list: unknown = JSON.parse(stdout)

    return Array.isArray(list) ? (list as InstalledPlugin[]) : []
  } catch {
    throw new StepError(argv.join(' '), 'its output is not JSON')
  }
}

const samePath = (a: string | undefined, b: string): boolean => {
  const normal = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()

  return a !== undefined && normal(a) === normal(b)
}

// Updates this plugin from its marketplace and reloads it in the session.
// A marketplace install is the installed plugin whose copy this session
// runs (its install path is this plugin's root): its marketplace and then
// the plugin are updated first. One read from a folder (a folder
// marketplace, `--plugin-dir`, a mods folder) has nothing to fetch, so it is
// only reloaded. A failed step stops it there, with nothing reloaded.
export async function reloadPlugin($: EngineInterface): Promise<void> {
  const name = $.plugin.name
  const root = $.plugin.root

  try {
    const mine = (await listInstalled($)).find(
      one => one.id.startsWith(`${name}@`) && (samePath(one.installPath, root) || samePath(one.readFromFolder, root)),
    )
    let loaded: string

    if (mine === undefined || samePath(mine.readFromFolder, root)) {
      const version = await $.fs
        .read(`${root}/.claude-plugin/plugin.json`)
        .then(text => (JSON.parse(text) as { version?: unknown }).version)
        .catch(() => undefined)

      loaded = typeof version === 'string' ? `${name} ${version} from its folder` : `${name} from its folder`
    } else {
      await runStep($, ['claude', 'plugin', 'marketplace', 'update', mine.id.slice(name.length + 1)])
      await runStep($, ['claude', 'plugin', 'update', mine.id])
      // The update moved the copy, so it is found again by its id.
      const version = (await listInstalled($)).find(one => one.id === mine.id)?.version

      loaded = version === undefined ? name : `${name} ${version}`
    }

    await $.command.run({ command: 'reload-plugins', args: '' })
    $.ui.toast(`Reloaded ${loaded}.`)
  } catch (error) {
    $.ui.toast(
      error instanceof StepError
        ? `Reload failed at \`${error.step}\`: ${error.message}`
        : `Reload failed: ${errorMessage(error)}`,
    )
  }
}
