// The same interface as ui/server/guarded.ts, with a Windows job object in
// place of the guard. Windows only: elsewhere guarded.ts's process group stays.
//
// This process, the app's main one, makes a job for each program and holds
// its only handle. The program is put in the job by the call that creates it,
// so it is never outside, and neither is anything it starts. When the handle
// closes, Windows ends everything in the job. It closes on stop, when the
// program has ended, and by itself when this process ends in any way.

import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { connect } from 'node:net'
import type { Socket } from 'node:net'
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process'

import koffi from 'koffi'

import type { Env } from '../../../ui/server/programs.ts'

const kernel = koffi.load('kernel32.dll')
const CreateJobObjectW = kernel.func('intptr_t __stdcall CreateJobObjectW(void *security, void *name)')
const SetInformationJobObject = kernel.func('int __stdcall SetInformationJobObject(intptr_t job, int kind, void *info, uint32_t size)')
const TerminateJobObject = kernel.func('int __stdcall TerminateJobObject(intptr_t job, uint32_t code)')
const CreateNamedPipeW = kernel.func('intptr_t __stdcall CreateNamedPipeW(str16 name, uint32_t open, uint32_t mode, uint32_t most, uint32_t outSize, uint32_t inSize, uint32_t timeout, void *security)')
const GetNamedPipeClientProcessId = kernel.func('int __stdcall GetNamedPipeClientProcessId(intptr_t pipe, void *pid)')
const InitializeProcThreadAttributeList = kernel.func('int __stdcall InitializeProcThreadAttributeList(void *list, uint32_t count, uint32_t flags, void *size)')
const UpdateProcThreadAttribute = kernel.func('int __stdcall UpdateProcThreadAttribute(void *list, uint32_t flags, uintptr_t attribute, void *value, size_t size, void *previous, void *returned)')
const DeleteProcThreadAttributeList = kernel.func('void __stdcall DeleteProcThreadAttributeList(void *list)')
const CreateProcessW = kernel.func('int __stdcall CreateProcessW(str16 file, void *line, void *process, void *thread, int inherit, uint32_t flags, void *env, str16 cwd, void *startup, void *info)')
const WaitForSingleObject = kernel.func('uint32_t __stdcall WaitForSingleObject(intptr_t handle, uint32_t ms)')
const GetExitCodeProcess = kernel.func('int __stdcall GetExitCodeProcess(intptr_t process, void *code)')
const CloseHandle = kernel.func('int __stdcall CloseHandle(intptr_t handle)')
const GetLastError = kernel.func('uint32_t __stdcall GetLastError()')

const JOB_EXTENDED_LIMITS = 9
const JOB_LIMITS_SIZE = 144 // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, 64-bit
const KILL_ON_JOB_CLOSE = 0x2000 // and no breakaway flag
const HANDLE_LIST = 0x20002
const JOB_LIST = 0x2000d
const PROCESS_FLAGS = 0x08000000 | 0x00080000 | 0x00000400 // no window, extended startup info, UTF-16 environment
const PIPE_OPEN = 0x3 | 0x00080000 // both ways, and only if no pipe has this name yet
const PIPE_MODE = 0x8 // bytes, blocking, no remote clients
const PIPE_BUFFER = 65536
const INVALID = -1
const EXIT_LOOK_MS = 25

type Handle = number | bigint

const check = (isDone: unknown, what: string) => {
  if (!isDone) {
    throw new Error(`${what} failed: Windows error ${GetLastError()}`)
  }
}

// As Windows programs split their command line again.
const quoted = (arg: string) => (arg !== '' && !/[\s"]/.test(arg) ? arg : `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`)

const environment = (env: Env) => {
  const named = new Map<string, string>()

  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !named.has(name.toUpperCase())) {
      named.set(name.toUpperCase(), `${name}=${value}\0`)
    }
  }

  // Windows programs rely on these; Node adds them too.
  for (const name of ['SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERPROFILE', 'WINDIR']) {
    if (!named.has(name) && process.env[name] !== undefined) {
      named.set(name, `${name}=${process.env[name]}\0`)
    }
  }

  return Buffer.from(`${[...named].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, line]) => line).join('')}\0`, 'utf16le')
}

// A job that ends everything in it when its last handle closes. The handle is
// not inheritable (no security attributes), so no program gets one.
const makeJob = (): Handle => {
  const job = CreateJobObjectW(null, null)

  check(job, 'CreateJobObject')
  const limits = Buffer.alloc(JOB_LIMITS_SIZE)

  limits.writeUInt32LE(KILL_ON_JOB_CLOSE, 16)
  check(SetInformationJobObject(job, JOB_EXTENDED_LIMITS, limits, limits.length), 'SetInformationJobObject')

  return job
}

// The program's end is a plain blocking pipe that it inherits; this side is a
// Node socket, connected before the program starts.
const makePipe = (): { theirs: Handle; ours: Socket } => {
  const name = `\\\\.\\pipe\\dev-skills-${randomUUID()}`
  const inheritable = Buffer.alloc(24)

  inheritable.writeUInt32LE(24, 0)
  inheritable.writeInt32LE(1, 16)
  const theirs = CreateNamedPipeW(name, PIPE_OPEN, PIPE_MODE, 1, PIPE_BUFFER, PIPE_BUFFER, 0, inheritable)

  check(theirs !== INVALID, 'CreateNamedPipe')
  const ours = connect(name)
  const client = Buffer.alloc(4)

  // It takes one client only, and that has to be this process.
  if (!GetNamedPipeClientProcessId(theirs, client) || client.readUInt32LE() !== process.pid) {
    CloseHandle(theirs)
    ours.destroy()
    throw new Error('The pipe to the program has no client, or another one.')
  }

  return { theirs, ours }
}

const create = ([file = '', ...args]: readonly string[], cwd: string, env: Env, job: Handle, stdio: readonly Handle[]) => {
  const size = Buffer.alloc(8)

  InitializeProcThreadAttributeList(null, 2, 0, size)
  // The list keeps pointers to these, so none of them may move.
  const list = koffi.alloc('uint8_t', Number(size.readBigUInt64LE()))
  const jobs = koffi.alloc('intptr_t', 1)
  const handles = koffi.alloc('intptr_t', stdio.length)

  try {
    koffi.encode(jobs, 'intptr_t', job)
    stdio.forEach((handle, index) => koffi.encode(handles, index * 8, 'intptr_t', handle))
    check(InitializeProcThreadAttributeList(list, 2, 0, size), 'InitializeProcThreadAttributeList')
    check(UpdateProcThreadAttribute(list, 0, JOB_LIST, jobs, 8, null, null), 'The job attribute')
    // It inherits these three and nothing else.
    check(UpdateProcThreadAttribute(list, 0, HANDLE_LIST, handles, 8 * stdio.length, null, null), 'The handle attribute')

    const startup = Buffer.alloc(112) // STARTUPINFOEXW

    startup.writeUInt32LE(112, 0)
    startup.writeUInt32LE(0x100, 60) // use the three handles
    stdio.forEach((handle, index) => startup.writeBigInt64LE(BigInt(handle), 80 + index * 8))
    startup.writeBigUInt64LE(koffi.address(list), 104)
    const info = Buffer.alloc(24)
    const line = Buffer.from(`${[file, ...args].map(quoted).join(' ')}\0`, 'utf16le')
    const isStarted = CreateProcessW(file, line, null, null, 1, PROCESS_FLAGS, environment(env), cwd, startup, info)

    check(isStarted, `Starting ${file}`)
    CloseHandle(info.readBigInt64LE(8))

    return { process: info.readBigInt64LE(0), pid: info.readUInt32LE(16) }
  } finally {
    DeleteProcThreadAttributeList(list)
    koffi.free(list)
    koffi.free(jobs)
    koffi.free(handles)
  }
}

class InJob extends EventEmitter {
  pid: number | undefined
  exitCode: number | null = null
  signalCode = null
  stdin: Socket
  stdout: Socket
  stderr: Socket
  stdio: Socket[]
  #job: Handle | null

  constructor(program: readonly string[], cwd: string, env: Env) {
    super()
    this.#job = makeJob()
    const pipes = [makePipe(), makePipe(), makePipe()] as const

    this.stdin = pipes[0].ours
    this.stdout = pipes[1].ours
    this.stderr = pipes[2].ours
    this.stdio = [this.stdin, this.stdout, this.stderr]
    // A pipe can't be closed one way: ended here means closed.
    this.stdin.on('finish', () => this.stdin.destroy())

    try {
      const started = create(program, cwd, env, this.#job, pipes.map(pipe => pipe.theirs))

      this.pid = started.pid
      this.#watch(started.process)
    } catch (error) {
      this.kill()
      process.nextTick(() => this.emit('error', error))
    } finally {
      // Only the program has its ends now, so they close with it.
      pipes.forEach(pipe => CloseHandle(pipe.theirs))
    }
  }

  // Ends the program and everything it started.
  kill() {
    if (this.#job !== null) {
      TerminateJobObject(this.#job, 1)
      CloseHandle(this.#job)
      this.#job = null
    }

    return true
  }

  #watch(program: Handle) {
    const ends = [this.stdout, this.stderr].map(stream => new Promise<void>(resolve => stream.once('close', () => resolve())))
    const timer = setInterval(() => {
      if (WaitForSingleObject(program, 0) === 0) {
        clearInterval(timer)
        const code = Buffer.alloc(4)

        GetExitCodeProcess(program, code)
        CloseHandle(program)
        this.exitCode = code.readUInt32LE()
        // What the program left running ends with it.
        this.kill()
        this.stdin.destroy()
        this.emit('exit', this.exitCode, null)
        void Promise.all(ends).then(() => this.emit('close', this.exitCode, null))
      }
    }, EXIT_LOOK_MS)
  }
}

export const spawnGuarded = (program: readonly string[], { cwd, env }: { cwd: string; env: Env }): ChildProcessWithoutNullStreams =>
  new InJob(program, cwd, env) as unknown as ChildProcessWithoutNullStreams

export const stopProgram = async (child: ChildProcess): Promise<void> => {
  if (child.pid !== undefined && child.exitCode === null) {
    const ended = new Promise(resolve => child.once('exit', resolve))

    child.kill()
    await ended
  }
}
