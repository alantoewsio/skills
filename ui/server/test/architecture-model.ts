// An Architecture Model in MODEL.md's shape, as map-architecture gives it,
// and where the groom worktree keeps it.

export const MODEL_FILE = 'docs/architecture/model.json'

export const MODEL = {
  system: 'App',
  summary: 'An app with a page and a server.',
  mappedAt: 'abc1234',
  layers: [
    { id: 'client', name: 'Client' },
    { id: 'server', name: 'Server' },
  ],
  components: [
    { id: 'web', name: 'Web page', layer: 'client', responsibility: 'Shows the Ideas', paths: ['ui/client/**'] },
    { id: 'api', name: 'API', layer: 'server', responsibility: 'Serves the page', paths: ['ui/server/**'] },
  ],
  externals: [{ id: 'github', name: 'GitHub' }],
  edges: [
    { from: 'web', to: 'api', kind: 'call' },
    { from: 'api', to: 'github', kind: 'call' },
  ],
}
