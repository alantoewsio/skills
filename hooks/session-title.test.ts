import { expect, test } from 'claude-code/testing'

import { mayRename, parseIdeaCommand, titleFor } from './session-title'

test('an Idea skill typed with an id names that Idea', () => {
  expect(parseIdeaCommand('/groom-idea 42')).toEqual({
    kind: 'id',
    verb: 'Grooming',
    id: 42,
    statuses: ['new', 'planning', 'grooming', 'has-spec', 'has-tickets', 'rejected'],
  })
  expect(parseIdeaCommand('/dev-skills:implement-idea #7 then stop')).toMatchObject({ verb: 'Implementing', id: 7 })
  expect(parseIdeaCommand('  /to-spec-idea-visual 3\n')).toMatchObject({ verb: 'Writing spec for', id: 3 })
})

test('every Idea skill kind names an Idea in any grooming status, planning included', () => {
  const grooming = ['planning', 'grooming', 'has-spec', 'has-tickets']

  for (const command of ['/groom-idea 1', '/to-spec-idea 1', '/to-tickets-idea-visual 1', '/implement-idea 1']) {
    const parsed = parseIdeaCommand(command)

    expect(parsed?.kind).toBe('id')
    for (const status of grooming) {
      expect(parsed?.kind === 'id' ? parsed.statuses : []).toContain(status)
    }
  }
  expect(parseIdeaCommand('/groom-idea 1')).toMatchObject({ statuses: expect.arrayContaining(['new', 'rejected']) })
  expect(parseIdeaCommand('/implement-spec-idea 1')).toMatchObject({ statuses: expect.arrayContaining(['development', 'uat']) })
})

test('groom-next-idea picks its own Idea', () => {
  expect(parseIdeaCommand('/groom-next-idea')).toEqual({ kind: 'next', verb: 'Grooming' })
  expect(parseIdeaCommand('/dev-skills:groom-next-idea-visual')).toEqual({ kind: 'next', verb: 'Grooming' })
})

test('anything else names nothing', () => {
  expect(parseIdeaCommand('groom idea 42')).toBeNull()
  expect(parseIdeaCommand('/tdd 42')).toBeNull()
  expect(parseIdeaCommand('/implement-idea .scratch/tickets/03-pane.md')).toBeNull()
  expect(parseIdeaCommand('/to-tickets-idea')).toBeNull()
  expect(parseIdeaCommand('/groom-idea 42abc')).toBeNull()
})

test('the title carries the Idea name when it is known', () => {
  expect(titleFor('Grooming', 42, 'Offline mode')).toBe('Grooming idea #42 - Offline mode')
  expect(titleFor('Implementing', 42)).toBe('Implementing idea #42')
  expect(titleFor('Implementing', 42, '  ')).toBe('Implementing idea #42')
})

test("a name the person chose is never replaced, the mod's own always is", () => {
  expect(mayRename(undefined)).toBe(true)
  expect(mayRename('')).toBe(true)
  expect(mayRename('Grooming idea #42 - Offline mode')).toBe(true)
  expect(mayRename('Writing tickets for idea #9')).toBe(true)
  expect(mayRename('auth refactor')).toBe(false)
  expect(mayRename('Grooming idea #42ish')).toBe(false)
})
