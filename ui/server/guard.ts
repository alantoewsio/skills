// Starts a harness for the server and ends it when the server is gone.
//
//   node guard.ts <program> [<argument> ...]
//
// The harness has this process's own stdin, stdout and stderr, so the server
// reads it as if there were nothing in between. The server holds the other
// end of a fourth pipe and never writes to it: it closes when the server
// ends in any way, killed outright included, and then the harness and
// everything it started is ended too. Without this, a harness could go on
// working, and writing, with nobody watching it.

import { spawn } from 'node:child_process'
import { Socket } from 'node:net'

import { endTree } from './end-tree.ts'

const [file = '', ...args] = process.argv.slice(2)
const harness = spawn(file, args, { stdio: 'inherit', windowsHide: true })

harness.on('error', error => {
  process.stderr.write(error.message)
  process.exitCode = 1
  server.destroy()
})
harness.on('exit', code => process.exit(code ?? 1))

const server = new Socket({ fd: 3 })
let isServerGone = false

const end = async () => {
  if (!isServerGone && harness.pid !== undefined) {
    isServerGone = true
    // Elsewhere than on Windows the harness is in this process's own group.
    await endTree(process.platform === 'win32' ? harness.pid : process.pid, process.env)
    process.exit(1)
  }
}

server.on('error', end).on('close', end).resume()
