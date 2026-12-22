import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { SKILLS, syncShippedScript } from '../skills.ts'
import type { SkillTarget } from '../skills.ts'

// /check-idea's "On GitHub" table and the list a reading turn may run are the
// same list, written twice. This fails when one gains a command the other
// lacks.

const SKILL = new URL('../../../skills/planning/check-idea/SKILL.md', import.meta.url)
const TARGET: SkillTarget = { idea: 42, repo: 'acme/app', releasesRepo: 'acme/releases', pluginRoot: '/plugin' }

// The words of a command as the skill writes it. A quoted part is one word,
// and so is a <placeholder> with spaces in it.
const wordsOf = (command: string): string[] => [...command.matchAll(/"([^"]*)"|((?:<[^>]*>|[^\s<])+)/g)].map(([, quoted, plain]) => quoted ?? plain ?? '')

// The same command in the server's terms: its slots, and the target's names.
const asListed = (words: string[]): string[] =>
  words.map((word, at) => {
    if (words[at - 1] === '--json') {
      return '<fields>'
    }

    if (words[0] === 'node' && at === 1) {
      return syncShippedScript(TARGET.pluginRoot)
    }

    return word
      .replaceAll('<owner>/<repo>', TARGET.repo)
      .replaceAll('<releases repo>', TARGET.releasesRepo ?? '')
      .replaceAll('<default branch>', '<branch>')
      .replaceAll('<id>', String(TARGET.idea))
  })

const skillCommands = (): string[] => {
  const text = readFileSync(SKILL, 'utf8').replace(/\r\n/g, '\n')
  const section = text.slice(text.indexOf('\n## On GitHub\n'))
  const table = section.slice(0, section.indexOf('\n\n', section.indexOf('\n|')))
  const cells = table.split('\n').flatMap(row => (row.startsWith('|') ? [row.split('|')[2] ?? ''] : []))

  return cells.flatMap(cell => [...cell.matchAll(/`([^`]+)`/g)].map(([, code]) => code ?? '')).filter(code => /^(gh|git|node) /.test(code))
}

test("/check-idea's On GitHub table lists exactly the commands a reading turn may run", () => {
  const written = skillCommands().map(command => JSON.stringify(asListed(wordsOf(command))))
  const listed = SKILLS.check.readCommands(TARGET).map(command => JSON.stringify(command))

  assert.ok(written.length > 10, 'the table was found')
  assert.deepEqual(
    { onlyInSkill: written.filter(one => !listed.includes(one)), onlyInServer: listed.filter(one => !written.includes(one)) },
    { onlyInSkill: [], onlyInServer: [] },
  )
})
