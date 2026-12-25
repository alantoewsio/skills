// The comparison: today's unchanged code on plain Node.js, with no Electron.
//
//   node plain-server.ts --spike-run=<folder> --spike-mode=<mode>

import { appendFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

import { harnessEnv } from '../../../ui/server/programs.ts'
import { realStreamer } from '../../../ui/server/stream-program.ts'

const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
const run = option('spike-run')
const here = join(import.meta.dirname, '..')
const PATH = `${join(here, 'bin')}${delimiter}${process.env.PATH}`

for (const name of ['one', 'two']) {
  void realStreamer(['claude', join(here, 'stand-in-harness.cjs'), run, name, option('spike-mode')], {
    cwd: run,
    env: { ...harnessEnv(process.env), PATH },
    input: 'hello\n',
    onLine: () => undefined,
  })
}

appendFileSync(join(run, 'app.log'), `${Date.now()} started\n`)
