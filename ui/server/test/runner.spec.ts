import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { after, test } from 'node:test'

import { runProgram } from '../run-program.ts'

// The real runner against a stand-in program installed the way npm installs
// one: a .cmd shim on Windows, an executable script elsewhere.
const install = async () => {
  const bin = await mkdtemp(join(tmpdir(), 'dev-skills-ui-test-'))
  const script = join(bin, 'node_modules', 'stand-in', 'cli.js')

  after(() => rm(bin, { recursive: true, force: true }))
  await mkdir(dirname(script), { recursive: true })
  await writeFile(script, 'console.log(JSON.stringify({ args: process.argv.slice(2), mark: process.env.MARK }))')

  if (process.platform === 'win32') {
    await writeFile(join(bin, 'stand-in.cmd'), '@ECHO off\r\nendLocal & "%_prog%"  "%dp0%\\node_modules\\stand-in\\cli.js" %*\r\n')
  } else {
    await writeFile(join(bin, 'stand-in'), `#!/bin/sh\nexec node "${script}" "$@"\n`)
    await chmod(join(bin, 'stand-in'), 0o755)
  }

  return bin
}

test('a program npm installed runs, with its arguments and environment as given', async () => {
  const bin = await install()
  const env = { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, SystemRoot: process.env.SystemRoot, MARK: 'mine' }
  const result = await runProgram(['stand-in', '', 'a b', '"&calc%PATH%'], { cwd: tmpdir(), env })

  assert.equal(result.code, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { args: ['', 'a b', '"&calc%PATH%'], mark: 'mine' })
})

test('a program that is not there is told apart from one that fails', async () => {
  assert.equal((await runProgram(['no-such-program-here'], { cwd: tmpdir() })).isNotFound, true)
  assert.equal((await runProgram(['node', '-e', 'process.exit(1)'], { cwd: tmpdir() })).isNotFound, undefined)
})
