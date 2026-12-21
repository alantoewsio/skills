// For tests that start real processes.

import { chmod, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

// Puts a Node script on the PATH folder `bin` as the program `name`, the way
// npm installs one: a .cmd shim on Windows, an executable script elsewhere.
export const install = async (bin: string, name: string, script: string) => {
  if (process.platform === 'win32') {
    await writeFile(join(bin, `${name}.cmd`), `@ECHO off\r\nendLocal & "%_prog%"  "%dp0%\\${relative(bin, script)}" %*\r\n`)
  } else {
    await writeFile(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`)
    await chmod(join(bin, name), 0o755)
  }
}

export const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}
