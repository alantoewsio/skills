// Runs a program that prints lines as it works, takes its input on stdin,
// and can be ended together with everything it started.

import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { findProgram } from './programs.ts'
import type { Env } from './programs.ts'

export type StreamOptions = { cwd: string; env: Env; input: string; onLine: (line: string) => void }
export type StreamEnd = { code: number; stderr: string; isNotFound?: boolean }

export type Streamed = {
  // Settles once the program has ended and its last line was handed over.
  done: Promise<StreamEnd>
  // Ends the program and everything it started, and waits until it is gone.
  stop: () => Promise<void>
}

export type Streamer = (argv: readonly string[], options: StreamOptions) => Streamed

const STDERR_KEPT = 8_000

const endTree = (child: ChildProcess, env: Env): Promise<void> => {
  const { pid } = child

  if (pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve()
  }

  if (process.platform === 'win32') {
    const root = Object.entries(env).find(([name]) => name.toUpperCase() === 'SYSTEMROOT')?.[1] ?? 'C:\\Windows'

    return new Promise(resolve => {
      execFile(join(root, 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        // Does nothing when the tree is gone, as it should be.
        child.kill()
        resolve()
      })
    })
  }

  // The program leads its own process group, so the signal reaches all of it.
  // Nothing in it has a write to finish: it is ended at once.
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // Already gone.
  }

  return Promise.resolve()
}

export const realStreamer: Streamer = ([name = '', ...args], { cwd, env, input, onLine }) => {
  let child: ChildProcess | null = null
  let isStopped = false

  const run = async (): Promise<StreamEnd> => {
    const program = await findProgram(name, env)

    if (program === null) {
      return { code: 1, stderr: `There is no ${name} program on the PATH.`, isNotFound: true }
    }

    // Stopped before it began.
    if (isStopped) {
      return { code: 1, stderr: '' }
    }

    const [file = '', ...before] = program
    const started = spawn(file, [...before, ...args], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
    let stderr = ''

    child = started
    started.stderr.setEncoding('utf8').on('data', (text: string) => {
      stderr = (stderr + text).slice(-STDERR_KEPT)
    })
    // A program that ends without reading its input breaks the pipe.
    started.stdin.on('error', () => undefined)
    started.stdin.end(input)
    const lines = createInterface({ input: started.stdout }).on('line', onLine)
    const linesEnd = new Promise<void>(resolve => lines.on('close', () => resolve()))

    const code = await new Promise<number>(resolve => {
      started.on('error', error => {
        stderr ||= error.message
        resolve(1)
      })
      started.on('close', exit => resolve(exit ?? 1))
    })

    if (started.pid !== undefined) {
      await linesEnd
    }

    return { code, stderr }
  }

  const done = run()

  return {
    done,
    stop: async () => {
      isStopped = true

      if (child !== null) {
        await endTree(child, env)
      }

      await done
    },
  }
}
