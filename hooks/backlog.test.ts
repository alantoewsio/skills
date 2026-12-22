import { expect, test } from 'claude-code/testing'

import {
  commandFor,
  composeBody,
  draftProblem,
  fillArgv,
  findRecordCommands,
  parseRecord,
  findListCommand,
  LISTED_STATUSES,
  listArgv,
  nextSkills,
  parseIdeas,
  parseSkill,
  skillPaths,
  sortIdeas,
} from './backlog'

const GITHUB_DOC = [
  '## Idea operations',
  '- **Read**: `gh issue view <n> --json number,title,body,labels,state,createdAt`.',
  '- **List by status**: `gh issue list --label idea --label idea:<status> --state all --limit 1000 --json number,title,body,createdAt`.',
].join('\n')

test('the GitHub list operation is found and filled in per status', async () => {
  const command = findListCommand(GITHUB_DOC)

  expect(command).not.toBeNull()
  expect(listArgv(command ?? '', 'new')).toEqual([
    'gh', 'issue', 'list', '--label', 'idea', '--label', 'idea:new',
    '--state', 'all', '--limit', '1000', '--json', 'number,title,body,createdAt',
  ])
})

test('a list operation that is no single command falls back', async () => {
  const local = '- **List by status**: scan `.scratch/ideas/*.md` for files with the matching `Status:` line.'
  const piped = '- **List by status**: `gh issue list --label idea:<status> | jq .`.'

  expect(findListCommand(local)).toBeNull()
  expect(findListCommand(piped)).toBeNull()
  expect(findListCommand('# no idea operations here')).toBeNull()
})

test('quoted arguments stay whole', async () => {
  expect(listArgv(`tool list --label "idea:<status>" --title 'a b'`, 'new')).toEqual([
    'tool', 'list', '--label', 'idea:new', '--title', 'a b',
  ])
})

test('GitHub and GitLab issues read as Ideas, sorted as /view-ideas sorts them', async () => {
  const github = JSON.stringify([
    { number: 5, title: 'ui plugin', body: 'Score: 0\nLinked: none\n\nA pane.', createdAt: '2026-12-01T21:21:03Z' },
    { number: 9, title: 'offline mode', body: 'Score: 3\nLinked: none\n\nWorks offline.', createdAt: '2026-12-02T10:00:00Z' },
    { number: 7, title: 'older tie', body: 'Score: 3\nLinked: none\nAdded: 2026-11-01\n\nMerged.', createdAt: '2026-12-02T09:00:00Z' },
  ])
  const gitlab = JSON.stringify([
    { iid: 12, title: 'from gitlab', description: 'Score: 2\nLinked: none', created_at: '2026-10-01T00:00:00Z' },
  ])

  const ideas = sortIdeas([...parseIdeas(github, 'new'), ...parseIdeas(gitlab, 'planning')])

  expect(ideas.map(one => one.id)).toEqual([7, 9, 12, 5])
  expect(ideas[0]).toEqual({ id: 7, name: 'older tie', status: 'new', score: 3, added: '2026-11-01', hasSpec: false })
  expect(ideas[2]?.status).toBe('planning')
})

test('one link on the Linked line is a spec, several are tickets, whatever separates them', async () => {
  const hasSpec = (linked: string): boolean | undefined =>
    parseIdeas(JSON.stringify([{ number: 1, title: 'x', body: `Score: 0\nLinked: ${linked}\n\nX.` }]), 'has-tickets')[0]?.hasSpec

  expect(hasSpec('#42')).toBe(true)
  expect(hasSpec('.scratch/pane/spec.md')).toBe(true)
  expect(hasSpec('none')).toBe(false)
  expect(hasSpec('#43, #44')).toBe(false)
  expect(hasSpec('#43 #44')).toBe(false)
  expect(hasSpec('#43,#44')).toBe(false)
  expect(hasSpec('#43; #44')).toBe(false)
  expect(hasSpec('#43 and #44')).toBe(false)
  expect(hasSpec('.scratch/pane/01-a.md .scratch/pane/02-b.md')).toBe(false)
})

test('a list that is not a JSON array is refused', async () => {
  expect(() => parseIdeas('{"message":"Bad credentials"}', 'new')).toThrow()
})

test('skill frontmatter says whether only the person invokes it', async () => {
  const userInvoked = parseSkill('---\nname: add-idea\ndescription: "Capture an idea."\ndisable-model-invocation: true\n---\n\n# Add Idea')
  const modelInvoked = parseSkill('---\r\nname: tdd\r\ndescription: Test-driven development.\r\n---\r\n')

  expect(userInvoked).toEqual({ name: 'add-idea', description: 'Capture an idea.', isUserInvoked: true })
  expect(modelInvoked?.isUserInvoked).toBe(false)
  expect(parseSkill('# no frontmatter')).toBeNull()
})

test('the manifest lists skill paths', async () => {
  expect(skillPaths('{"name":"dev-skills","skills":["./skills/planning/add-idea",3]}')).toEqual([
    './skills/planning/add-idea',
  ])
  expect(skillPaths('{"name":"x"}')).toEqual([])
})

test('a skill runs by its namespaced command where the plugin provides it', async () => {
  expect(commandFor('add-idea', ['add-idea', 'dev-skills:add-idea'], 'dev-skills')).toBe('dev-skills:add-idea')
  expect(commandFor('add-idea', ['add-idea'], 'dev-skills')).toBe('add-idea')
  expect(commandFor('add-idea', ['compact'], 'dev-skills')).toBeNull()
})

const GITHUB_WRITE_DOC = [
  GITHUB_DOC,
  // The GitHub template's own line, as setup-dev-skills writes it.
  '- **Edit name, description, score or links**: write the title and the whole body back in one command, every body line you are not changing kept as it was: `gh issue edit <n> --title "<name>" --body "<body>"`.',
].join('\n')

test('the read and edit operations fill whole arguments, never a shell', async () => {
  const ops = findRecordCommands(GITHUB_WRITE_DOC)

  expect(ops).not.toBeNull()
  expect(fillArgv(ops?.read ?? '', { n: '11' })).toEqual([
    'gh', 'issue', 'view', '11', '--json', 'number,title,body,labels,state,createdAt',
  ])
  expect(fillArgv(ops?.edit ?? '', { n: '11', name: 'say "hi"; rm -rf', body: 'Score: 1\n\nA $HOME `x`' })).toEqual([
    'gh', 'issue', 'edit', '11', '--title', 'say "hi"; rm -rf', '--body', 'Score: 1\n\nA $HOME `x`',
  ])
})

test('an edit operation without its placeholders, or without a read, is not the pane\'s to run', async () => {
  const prose = [
    GITHUB_DOC,
    '- **Edit name, description, score or links**: rewrite the title or the body lines in place with `gh issue edit <n> --title "..."` / `--body "..."`.',
  ].join('\n')
  const noRead = GITHUB_WRITE_DOC.replace(/^- \*\*Read\*\*.*$/m, '')

  expect(findRecordCommands(prose)).toBeNull()
  expect(findRecordCommands(noRead)).toBeNull()
  expect(findRecordCommands('- **Edit name, description, score or links**: rewrite the heading or the lines in place.')).toBeNull()
})

test('a read Idea gives its name, description, Score and the record to compare', async () => {
  const github = parseRecord(JSON.stringify({ number: 11, title: 'edit ui', body: 'Score: 2\nLinked: #4\nAdded: 2026-01-02\n\nFirst line.\nSecond line.\n' }))
  const gitlab = parseRecord(JSON.stringify({ iid: 3, title: 'x', description: 'Score: 0\nLinked: none\n\n' }))

  expect(github).toEqual({
    id: 11,
    name: 'edit ui',
    description: 'First line.\nSecond line.',
    score: 2,
    title: 'edit ui',
    body: 'Score: 2\nLinked: #4\nAdded: 2026-01-02\n\nFirst line.\nSecond line.\n',
  })
  expect(gitlab.description).toBe('')
  expect(gitlab.id).toBe(3)
})

test('a written body keeps the record lines it does not own', async () => {
  const body = 'Score: 2\r\nLinked: #4\r\nAdded: 2026-01-02\r\n\r\nOld words.'

  expect(composeBody(body, 7, 'New words.\nMore.')).toBe('Score: 7\nLinked: #4\nAdded: 2026-01-02\n\nNew words.\nMore.')
  expect(composeBody('Linked: none\n\nOld.', 1, 'New.')).toBe('Score: 1\nLinked: none\n\nNew.')
  expect(composeBody('', 0, 'Only a description.')).toBe('Score: 0\nLinked: none\n\nOnly a description.')
})

test('a draft is valid with a one-line name and a whole Score of 0 or more', async () => {
  expect(draftProblem({ name: 'ok', description: '', score: '3' })).toBeNull()
  expect(draftProblem({ name: '  ', description: 'd', score: '3' })).toMatch(/name/i)
  expect(draftProblem({ name: 'a\nb', description: 'd', score: '3' })).toMatch(/one line/i)
  expect(draftProblem({ name: 'ok', description: '', score: '-1' })).toMatch(/score/i)
  expect(draftProblem({ name: 'ok', description: '', score: '1.5' })).toMatch(/score/i)
  expect(draftProblem({ name: 'ok', description: '', score: '' })).toMatch(/score/i)
})

test('a body with no record lines is all description, and record lines keep their order', async () => {
  const plain = parseRecord(JSON.stringify({ number: 1, title: 't', body: 'Just words.\nNo header.' }))

  expect(plain.description).toBe('Just words.\nNo header.')
  expect(plain.score).toBe(0)
  expect(composeBody('Just words.', 2, 'New.')).toBe('Score: 2\nLinked: none\n\nNew.')
  expect(composeBody('Linked: #4\nScore: 1\n\nOld.', 6, 'New.')).toBe('Linked: #4\nScore: 6\n\nNew.')
})

test('uat Ideas are listed, offering their UAT plan and the implement skill that takes failures back', async () => {
  const [spec, tickets] = parseIdeas(
    JSON.stringify([
      { number: 40, title: 'csv import', body: 'Score: 6\nLinked: #41\n\nCSV in.', createdAt: '2026-12-07T10:00:00Z' },
      { number: 42, title: 'csv export', body: 'Score: 2\nLinked: #43, #44\n\nCSV out.', createdAt: '2026-12-07T11:00:00Z' },
    ]),
    'uat',
  )

  expect(LISTED_STATUSES).toContain('uat')
  expect(LISTED_STATUSES).not.toContain('development')
  expect(spec === undefined ? [] : nextSkills(spec)).toEqual(['to-uat-plan-idea', 'implement-spec-idea'])
  expect(tickets === undefined ? [] : nextSkills(tickets)).toEqual(['to-uat-plan-idea', 'implement-idea'])
})
