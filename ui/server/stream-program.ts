// Runs a program that prints lines as it works, takes its input on stdin,
// and can be ended together with everything it started. With `isTalking`,
// stdin stays open after `input`, for a program that is spoken to line by
// line while it runs.

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { endTree } from './end-tree.ts'
import { findProgram } from './programs.ts'
import type { Env } from './programs.ts'

export type StreamOptions = { cwd: string; env: Env; input: string; onLine: (line: string) => void; isTalking?: boolean }
export type StreamEnd = { code: number; stderr: string; isNotFound?: boolean }

export type Streamed = {
  // Settles once the program has ended and its last line was handed over.
  done: Promise<StreamEnd>
  // Ends the program and everything it started, and waits until it is gone.
  stop: () => Promise<void>
  // More input, for a program started with `isTalking`. Dropped once it has ended.
  write: (text: string) => void
}

export type Streamer = (argv: readonly string[], options: StreamOptions) => Streamed

const STDERR_KEPT = 8_000

// A guard stands between the server and the program (guard.ts), so that a
// server that is killed outright takes the program with it. Node says on
// stderr that running TypeScript is experimental, where the program's own
// errors are read.
const GUARD = ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./guard.ts', import.meta.url))]

const stopProgram = async (child: ChildProcess, env: Env): Promise<void> => {
  if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
    await endTree(child.pid, env)
    // Does nothing when the tree is gone, as it should be.
    child.kill('SIGKILL')
  }
}

export const realStreamer: Streamer = ([name = '', ...args], { cwd, env, input, onLine, isTalking = false }) => {
  let child: ChildProcess | null = null
  let isStopped = false
  // What was written before the program had started.
  let queued = ''

  const run = async (): Promise<StreamEnd> => {
    const program = await findProgram(name, env)

    if (program === null) {
      return { code: 1, stderr: `There is no ${name} program on the PATH.`, isNotFound: true }
    }

    // Stopped before it began.
    if (isStopped) {
      return { code: 1, stderr: '' }
    }

    const started = spawn(process.execPath, [...GUARD, ...program, ...args], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // Its own process group. On Windows, also out of the group of children
      // that Node ends with itself: the guard has to outlive the server.
      detached: true,
    })
    let stderr = ''

    child = started
    started.stderr.setEncoding('utf8').on('data', (text: string) => {
      stderr = (stderr + text).slice(-STDERR_KEPT)
    })
    // A program that ends without reading its input breaks the pipe.
    started.stdin.on('error', () => undefined)
    started.stdio[3]?.on('error', () => undefined)

    if (isTalking) {
      started.stdin.write(input + queued)
      queued = ''
    } else {
      started.stdin.end(input)
    }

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
        await stopProgram(child, env)
      }

      await done
    },
    write: text => {
      if (child === null) {
        queued += text
      } else if (child.stdin?.writable === true) {
        child.stdin.write(text)
      }
    },
  }
}
