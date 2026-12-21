// Starting a program under the guard (guard.ts), and ending it together with
// everything it started. Both the harness (stream-program.ts) and the
// commands this server runs itself for an agent (run-program.ts) go this way,
// so a server that is killed outright takes them all with it.

import { spawn } from 'node:child_process'
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { endTree } from './end-tree.ts'
import type { Env } from './programs.ts'

// Node says on stderr that running TypeScript is experimental, where the
// program's own errors are read.
const GUARD = ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./guard.ts', import.meta.url))]

// `program` is what findProgram gave, then the arguments. The fourth pipe is
// the one the guard watches.
export const spawnGuarded = (program: readonly string[], { cwd, env }: { cwd: string; env: Env }): ChildProcessWithoutNullStreams =>
  // Its first three pipes are there, as they are without the fourth.
  spawn(process.execPath, [...GUARD, ...program], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    windowsHide: true,
    // Its own process group. On Windows, also out of the group of children
    // that Node ends with itself: the guard has to outlive the server.
    detached: true,
  }) as ChildProcessWithoutNullStreams

// Ends the program and everything it started, and settles once they are gone.
export const stopProgram = async (child: ChildProcess, env: Env): Promise<void> => {
  if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
    await endTree(child.pid, env)
    // Does nothing when the tree is gone, as it should be.
    child.kill('SIGKILL')
  }
}
