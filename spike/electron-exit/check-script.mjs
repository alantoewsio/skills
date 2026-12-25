// Runs the plugin's own sync-shipped script, which only reads with --preview,
// on the packaged app's Node, with no Node.js on the PATH.
//
//   node check-script.mjs <x64|arm64>
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

const here = import.meta.dirname
const repo = join(here, '../..')
const [arch = process.arch] = process.argv.slice(2)
const exe = join(here, 'out', `electron-exit-spike-win32-${arch}`, 'electron-exit-spike.exe')
const script = join(repo, 'skills/engineering/sync-shipped/scripts/sync-shipped.mjs')

const all = process.env.PATH.split(delimiter).filter(dir => dir !== '')
const folderOf = file => all.find(dir => existsSync(join(dir, file)))
const path = [folderOf('gh.exe'), folderOf('git.exe'), join(process.env.SystemRoot, 'System32')]
const withNode = path.filter(dir => ['node.exe', 'node.cmd', 'node.com', 'node.bat'].some(file => existsSync(join(dir, file))))
if (withNode.length > 0) throw new Error(`Node.js is on the PATH: ${withNode}`)

const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'))
const run = (program, args) => spawnSync(program, args, { cwd: repo, encoding: 'utf8', windowsHide: true, env: { ...env, PATH: path.join(delimiter), ELECTRON_RUN_AS_NODE: '1' } })

const bare = run(join(process.env.SystemRoot, 'System32/where.exe'), ['node'])
const onApp = run(exe, [script, '--preview', '--json'])
const onNode = run(process.execPath, [script, '--preview', '--json'])

console.log(`PATH ${path.join(delimiter)}`)
console.log(`where node: exit ${bare.status}, ${(bare.stdout + bare.stderr).trim()}`)
console.log(`on the app: exit ${onApp.status}, ${onApp.stdout.length} characters, stderr ${JSON.stringify(onApp.stderr)}`)
console.log(onApp.stdout.slice(0, 300))
JSON.parse(onApp.stdout)
const isSame = onApp.stdout === onNode.stdout && onApp.status === onNode.status
console.log(`the same as on Node.js ${process.version}: ${isSame}`)
process.exitCode = onApp.status === 0 && isSame && bare.status !== 0 ? 0 : 1
