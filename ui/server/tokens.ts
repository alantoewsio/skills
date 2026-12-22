// Counting the tokens an Idea's runs use: per turn as the harness reports
// them, and per stage over the Idea's chain of runs, for the flyout's footer.

import type { RunStage, SkillRun, StageTokens, Tokens } from './types.ts'

export const NO_TOKENS: Tokens = { input: 0, output: 0, cacheRead: 0 }

export const STAGES: readonly RunStage[] = ['rounds', 'prototype', 'spec', 'tickets', 'build', 'uat']

export const addTokens = (a: Tokens, b: Tokens): Tokens => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead })

// A count a harness gave, or 0 for anything that isn't one.
const count = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0)

export const isTokens = (value: unknown): value is Tokens => {
  const given = value as Partial<Record<keyof Tokens, unknown>> | null

  return (
    typeof value === 'object' &&
    value !== null &&
    [given?.input, given?.output, given?.cacheRead].every(one => typeof one === 'number' && Number.isSafeInteger(one) && one >= 0)
  )
}

// One Claude API call's `usage`: cache writes are input.
export const claudeUsage = (usage: unknown): Tokens => {
  const { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens } = (usage ?? {}) as Record<string, unknown>

  return { input: count(input_tokens) + count(cache_creation_input_tokens), output: count(output_tokens), cacheRead: count(cache_read_input_tokens) }
}

// A Claude result line's `modelUsage`: the turn's total for each model it
// used, sub-agents included. Null when the line has none.
export const claudeModelUsage = (models: unknown): Tokens | null => {
  if (typeof models !== 'object' || models === null || Object.keys(models).length === 0) {
    return null
  }

  return Object.values(models as Record<string, Record<string, unknown> | null>).reduce<Tokens>(
    (sum, one) => addTokens(sum, { input: count(one?.inputTokens) + count(one?.cacheCreationInputTokens), output: count(one?.outputTokens), cacheRead: count(one?.cacheReadInputTokens) }),
    NO_TOKENS,
  )
}

// One Codex model call, as `thread/tokenUsage/updated` gives it in `last`:
// its input counts the cached tokens too.
export const codexUsage = (usage: unknown): Tokens => {
  const { inputTokens, cachedInputTokens, outputTokens } = (usage ?? {}) as Record<string, unknown>
  const cached = Math.min(count(cachedInputTokens), count(inputTokens))

  return { input: count(inputTokens) - cached, output: count(outputTokens), cacheRead: cached }
}

// The tokens of every turn of `runs`, by the stage each counts for: its
// own, else its skill's. A skill with no stage (Check) counts for none.
export const stageTokens = (runs: readonly SkillRun[], stageOf: (skill: string) => RunStage | undefined): StageTokens => {
  const sums = Object.fromEntries(STAGES.map(stage => [stage, NO_TOKENS])) as StageTokens

  for (const run of runs) {
    for (const turn of run.turns) {
      const stage = turn.stage ?? stageOf(run.skill)

      if (stage !== undefined && turn.tokens !== undefined) {
        sums[stage] = addTokens(sums[stage], turn.tokens)
      }
    }
  }

  return sums
}
