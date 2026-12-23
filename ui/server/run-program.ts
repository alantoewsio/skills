// Runs a program to its end and returns what it printed.

import { spawn } from 'node:child_process'

import { spawnGuarded, stopProgram } from './guarded.ts'
import { findProgram } from './programs.ts'
import type { Env } from './programs.ts'

// `isNotFound`: there is no such program on this machine.
export type RunResult = { code: number; stdout: string; stderr: string; isNotFound?: boolean }

const MOST_PRINTED = 64 * 1024 * 1024
const LONGEST_MS = 120_000

// With a `signal`, the program can be stopped: it runs under the guard, so it
// also ends when the server does, and stopping it ends it with everything it
// started. Stopped before it began, it never starts. A program that runs too
// long or prints too much is ended the same way.
export const runProgram = async (
  [name = '', ...args]: readonly string[],
  { cwd, env = process.env, signal }: { cwd: string; env?: Env; signal?: AbortSignal },
): Promise<RunResult> => {
  const program = await findProgram(name, env)

  if (program === null) {
    return { code: 1, stdout: '', stderr: `There is no ${name} program on the PATH.`, isNotFound: true }
  }

  if (signal?.aborted === true) {
    return { code: 1, stdout: '', stderr: 'Stopped before it began.' }
  }

  const [file = '', ...before] = program
  const child = signal === undefined ? spawn(file, [...before, ...args], { cwd, env, windowsHide: true }) : spawnGuarded([...program, ...args], { cwd, env })
  const printed = { stdout: '', stderr: '' }
  let why = ''

  const end = (reason: string) => {
    why ||= reason
    void stopProgram(child, env)
  }
  const onAbort = () => end('Stopped.')
  const timer = setTimeout(() => end(`It ran for longer than ${LONGEST_MS / 1000} seconds.`), LONGEST_MS)

  signal?.addEventListener('abort', onAbort, { once: true })
  child.stdin.on('error', () => undefined)
  child.stdin.end()

  for (const stream of ['stdout', 'stderr'] as const) {
    child[stream].setEncoding('utf8').on('data', (text: string) => {
      printed[stream] += text

      if (printed[stream].length > MOST_PRINTED) {
        end('It printed more than this server reads.')
      }
    })
  }

  const [code, error] = await new Promise<[number, NodeJS.ErrnoException | null]>(resolve => {
    child.on('error', failed => resolve([1, failed]))
    child.on('close', exit => resolve([exit ?? 1, null]))
  })

  clearTimeout(timer)
  signal?.removeEventListener('abort', onAbort)

  return {
    // An ended program may still say 0 on some systems.
    code: why === '' ? code : code || 1,
    stdout: printed.stdout,
    stderr: [printed.stderr, why || (code !== 0 ? (error?.message ?? '') : '')].filter(Boolean).join('\n'),
    ...(error?.code === 'ENOENT' ? { isNotFound: true } : {}),
  }
}
