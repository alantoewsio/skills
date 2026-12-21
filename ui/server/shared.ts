// What the server and the browser client both go by. The client bundles this
// file, so it imports types only.

import type { IdeaStatus } from './types.ts'

// The longest answer, or reply, the user may type in a Skill run.
export const ANSWER_LENGTH = 10_000

// The statuses an Idea's Issue is closed in.
export const isClosingStatus = (status: IdeaStatus): boolean => status === 'done' || status === 'shipped'
