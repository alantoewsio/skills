// A harness with a job object of its own, as a sandbox may have: it puts a
// child in it, and then tries to start one outside every job.
//
//   claude.exe stand-in-nesting.cjs <folder> <name> <mode> <koffi>
const { spawn } = require('node:child_process')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const [run, name, , library] = process.argv.slice(2)
const koffi = require(library)
const kernel = koffi.load('kernel32.dll')
const f = text => kernel.func(text)
const job = f('intptr_t __stdcall CreateJobObjectW(void *a, void *b)')(null, null)
const limits = Buffer.alloc(144)

limits.writeUInt32LE(0x2000, 16)
const isLimited = f('int __stdcall SetInformationJobObject(intptr_t job, int kind, void *info, uint32_t size)')(job, 9, limits, 144)
const line = [run, name, 'the-harness-child'].map(arg => `"${arg}"`).join(' ')

const start = flags => {
  const startup = Buffer.alloc(104)
  const info = Buffer.alloc(24)

  startup.writeUInt32LE(104, 0)
  const isStarted = f('int __stdcall CreateProcessW(str16 file, void *line, void *a, void *b, int inherit, uint32_t flags, void *env, void *cwd, void *startup, void *info)')(
    process.execPath, Buffer.from(`"${process.execPath}" -e "setInterval(() => {}, 1000)" ${line}\0`, 'utf16le'), null, null, 0, flags | 0x08000000, null, null, startup, info)
  const error = f('uint32_t __stdcall GetLastError()')()

  return isStarted ? { process: info.readBigInt64LE(0), thread: info.readBigInt64LE(8), pid: info.readUInt32LE(16) } : { error }
}

const SUSPENDED = 0x4
const BREAKAWAY = 0x01000000
const nested = start(SUSPENDED)
const isAssigned = f('int __stdcall AssignProcessToJobObject(intptr_t job, intptr_t process)')(job, nested.process)
f('uint32_t __stdcall ResumeThread(intptr_t thread)')(nested.thread)
const isIn = Buffer.alloc(4)
f('int __stdcall IsProcessInJob(intptr_t process, intptr_t job, void *result)')(nested.process, job, isIn)
const outside = start(BREAKAWAY)
const plain = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', run, name, 'the-harness-child'], { stdio: 'ignore', detached: true, windowsHide: true })

process.stdin.on('error', () => undefined).resume()
process.stdout.on('error', () => undefined)
writeFileSync(join(run, `${name}.json`), JSON.stringify({ electronEnv: [], nesting: { isLimited, isAssigned, isInItsOwnJob: isIn.readInt32LE(), breakaway: outside.error ? `refused, error ${outside.error}` : `started ${outside.pid}`, plain: plain.pid } }))
writeFileSync(join(run, `${name}.beat`), '.')
setInterval(() => undefined, 1000)
