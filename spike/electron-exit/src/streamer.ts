// Today's streamer, unchanged. build.mjs bundles it twice: with guarded.ts as
// it is, and with in-job.ts in its place.
export { harnessEnv } from '../../../ui/server/programs.ts'
export { realStreamer } from '../../../ui/server/stream-program.ts'
