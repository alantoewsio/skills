// Says what reached it: arguments, environment, folder, all of stdin. Prints
// more than a pipe holds, and ends with a code of its own.
const { createHash } = require('node:crypto')

const hash = createHash('sha256')
let length = 0

process.stdin.on('data', data => {
  hash.update(data)
  length += data.length
})
process.stdin.on('end', () => {
  for (let line = 0; line < 200_000; line += 1) process.stdout.write(`line ${line} é\n`)
  process.stdout.write(`${JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: process.env.SPIKE_TEXT, stdin: `${length} ${hash.digest('hex')}` })}\n`)
  process.stderr.write('something on stderr')
  process.exitCode = 7
})
