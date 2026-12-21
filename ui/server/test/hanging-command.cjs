// A stand-in for a listed command that never ends and has started a program
// of its own: it writes `[its pid, the other's pid]` to the file HANG names.
// On Windows Node ends its own children with itself, which a real command's
// children don't do: this one is started out of that, the way they are.
// CommonJS, so it runs from any folder.
const { spawn } = require('node:child_process')
const { writeFileSync } = require('node:fs')

const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true })

writeFileSync(process.env.HANG, JSON.stringify([process.pid, child.pid]))
setInterval(() => {}, 1000)
