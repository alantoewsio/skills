// Runs a program to its end and returns what it printed.

import { execFile } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'

import { findProgram } from './programs.ts'
import type { Env } from './programs.ts'

// `isNotFound`: there is no such program on this machine.
export type RunResult = { code: number; stdout: string; stderr: string; isNotFound?: boolean }

// `running` holds the program while it runs, for a caller that may end it.
export const runProgram = async (
  [name = '', ...args]: readonly string[],
  { cwd, env = process.env, running }: { cwd: string; env?: Env; running?: Set<ChildProcess> },
): Promise<RunResult> => {
  const program = await findProgram(name, env)

  if (program === null) {
    return { code: 1, stdout: '', stderr: `There is no ${name} program on the PATH.`, isNotFound: true }
  }

  const [file = '', ...before] = program

  return new Promise(resolve => {
    const child = execFile(
      file,
      [...before, ...args],
      { cwd, env, maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 120_000, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1

        running?.delete(child)
        resolve({
          code,
          stdout,
          stderr: stderr || (error !== null && code !== 0 ? error.message : ''),
          ...(error?.code === 'ENOENT' ? { isNotFound: true } : {}),
        })
      },
    )

    child.stdin?.end()
    running?.add(child)
  })
}
