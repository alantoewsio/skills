// Ends a program together with everything it started.

import { execFile } from 'node:child_process'
import { join } from 'node:path'

import type { Env } from './programs.ts'

// On Windows any running program will do; elsewhere `pid` leads a process
// group. Settles once Windows has ended them, and at once elsewhere.
export const endTree = (pid: number, env: Env): Promise<void> => {
  if (process.platform === 'win32') {
    const root = Object.entries(env).find(([name]) => name.toUpperCase() === 'SYSTEMROOT')?.[1] ?? 'C:\\Windows'

    return new Promise(resolve => {
      execFile(join(root, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve())
    })
  }

  // Nothing in it has a write to finish: it is ended at once.
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // Already gone.
  }

  return Promise.resolve()
}
