// The flyout's token footer: what every run, Lookup and agent of the Idea
// used, input and output with cache reads apart, and no cost. Hovering or
// focusing the total breaks it down by stage, in a ui-sdk Tooltip, as the
// Stage panels Interaction spec on #8 says. `end` sits bottom-right, on the
// same row: the Permission mode dropdown.
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'

import type * as React from 'react'

import type { RunStage, StageTokens, Tokens } from '../server/types.ts'

const STAGE_NAMES: { key: RunStage; label: string }[] = [
  { key: 'rounds', label: 'Rounds' },
  { key: 'prototype', label: 'Prototype' },
  { key: 'spec', label: 'Spec' },
  { key: 'tickets', label: 'Tickets' },
  { key: 'build', label: 'Build' },
  { key: 'uat', label: 'UAT' },
]

// 950, 12.3k, 4.1M.
export const fmtTokens = (n: number): string => {
  const short = (value: number, unit: string) => `${Number(value.toFixed(1))}${unit}`

  return n < 1000 ? String(n) : n < 1_000_000 ? short(n / 1000, 'k') : short(n / 1_000_000, 'M')
}

const NONE: Tokens = { input: 0, output: 0, cacheRead: 0 }

export function TokenFooter({ tokens, idea, end = null }: { tokens: StageTokens | null; idea: number; end?: React.ReactNode }) {
  const rows = STAGE_NAMES.map(stage => ({ ...stage, used: tokens?.[stage.key] ?? NONE }))
  const sum = (pick: (used: Tokens) => number) => rows.reduce((total, row) => total + pick(row.used), 0)
  const input = sum(used => used.input)
  const output = sum(used => used.output)

  return (
    <footer className="fly-foot">
      <Tooltip delay={200}>
        <TooltipTrigger className="btn btn-ghost btn-small tokens">
          <strong>{fmtTokens(input + output)} tokens</strong> <span className="muted">({fmtTokens(input)} in, {fmtTokens(output)} out) + {fmtTokens(sum(used => used.cacheRead))} cache reads</span>
        </TooltipTrigger>
        <TooltipContent className="tooltip token-breakdown" side="top">
          <table className="token-table">
            <thead>
              <tr>
                <th>Stage</th>
                <th className="num">In</th>
                <th className="num">Out</th>
                <th className="num">Cache reads</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, label, used }) => (
                <tr key={key}>
                  <td>{label}</td>
                  <td className="num">{fmtTokens(used.input)}</td>
                  <td className="num">{fmtTokens(used.output)}</td>
                  <td className="num">{fmtTokens(used.cacheRead)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TooltipContent>
      </Tooltip>
      <span className="muted small">across every run, Lookup and agent of #{idea}</span>
      {end !== null && <span className="fly-foot-end">{end}</span>}
    </footer>
  )
}
