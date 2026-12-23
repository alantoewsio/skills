// Ends a program together with everything it started.

import { execFile } from 'node:child_process'
import { windowsProgram } from './programs.ts'
import type { Env } from './programs.ts'

// On Windows any running program will do; elsewhere `pid` leads a process
// group. Settles once Windows has ended them, and at once elsewhere.
export const endTree = (pid: number, env: Env): Promise<void> => {
  if (process.platform === 'win32') {
    return new Promise(resolve => {
      execFile(windowsProgram(env, 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve())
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
