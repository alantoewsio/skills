import { expect, test } from 'claude-code/testing'

import {
  commandFor,
  findListCommand,
  listArgv,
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
  expect(ideas[0]).toEqual({ id: 7, name: 'older tie', status: 'new', score: 3, added: '2026-11-01' })
  expect(ideas[2]?.status).toBe('planning')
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
