// A stand-in for a harness: it starts a child of its own, detached, as
// ui/server/test/stand-in-claude.cjs does, and works until it is ended. It
// keeps writing to a file and ignores broken pipes, so nothing but being
// ended stops it.
const { spawn } = require('node:child_process')
const { appendFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const [run, name] = process.argv.slice(2)
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', run, name, 'the-harness-child'], { stdio: 'ignore', detached: true, windowsHide: true })

process.stdout.on('error', () => undefined)
process.stdin.on('error', () => undefined).resume()
process.stdout.write('{"type":"system"}\n')
writeFileSync(join(run, `${name}.json`), JSON.stringify({ harness: process.pid, guard: process.ppid, child: child.pid, electronEnv: Object.keys(process.env).filter(key => /electron/i.test(key)) }))
setInterval(() => appendFileSync(join(run, `${name}.beat`), '.'), 100)
