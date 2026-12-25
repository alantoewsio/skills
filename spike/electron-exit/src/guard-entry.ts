// The guard is started with ELECTRON_RUN_AS_NODE, and starts the harness with
// its own environment. The variable stops here, before guard.ts runs.
delete process.env.ELECTRON_RUN_AS_NODE

await import('../../../ui/server/guard.ts')
