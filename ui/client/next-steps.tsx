// The next stages of an Idea, and their buttons: the same rule for the
// Shared understanding card, every stage screen of the grooming flyout and
// the Idea page, so a next step is found wherever the user is.
import * as React from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Switch, SwitchThumb } from '@ui-sdk/react/switch'

import { Button } from './components.tsx'
import { openRound, summaryOf } from './grooming.ts'
import { isSpecPublished } from './spec.tsx'
import { ticketsState } from './tickets.tsx'
import type { IdeaStatus, SkillRun } from '../server/types.ts'

export type NextStage = 'prototype' | 'spec' | 'tickets' | 'build'

export const NEXT: { key: NextStage; label: string; isPrimary?: boolean }[] = [
  { key: 'prototype', label: 'Prototype' },
  { key: 'spec', label: 'Write the spec', isPrimary: true },
  { key: 'tickets', label: 'Break into tickets' },
  { key: 'build', label: 'Build it' },
]

// Statuses an Idea is built from without a grooming to go on from: the
// commands the Idea page offers for them build it.
const BUILDABLE: ReadonlySet<IdeaStatus> = new Set(['has-spec', 'has-tickets', 'development', 'uat'])

export const isEndedRun = (run: SkillRun): boolean => run.state === 'finished' || run.state === 'declined' || run.state === 'stopped'

// The groom run and the Build of an Idea's chain, from its latest run and
// the ended runs before it: a Build goes on from grooming.
export const chainOf = (latest: SkillRun | null, earlier: readonly SkillRun[], groom: string, build: string): { run: SkillRun | null; build: SkillRun | null } => {
  const isBuild = latest?.skill === build

  return {
    run: latest?.skill === groom ? latest : isBuild ? (earlier.findLast(one => one.skill === groom) ?? null) : null,
    build: isBuild ? latest : null,
  }
}

// Whether the groom run waits at its Shared understanding or a stage's
// result, with no Round open: a next stage can start from it.
export const isAtStage = (run: SkillRun | null): run is SkillRun => run !== null && run.state === 'waiting' && openRound(run) === undefined && summaryOf(run) !== null

// The next stages a click can start now. A published spec leaves nothing
// for Prototype or Write the spec, tickets that moved the Idea to
// has-tickets nothing for Break into tickets either. Build it goes on from a grooming at a stage, or else from
// an Idea that has a spec or tickets and no run going.
export const nextStages = (run: SkillRun | null, build: SkillRun | null, status: IdeaStatus): NextStage[] => {
  const atStage = isAtStage(run)
  // A create turn that ended with the Idea not yet has-tickets made none,
  // or not all: Break into tickets stays to try again.
  const tickets = run === null ? null : ticketsState(run)
  const hasTicketsMade = tickets?.kind === 'created' && tickets.written?.isAsAccepted === true
  const isBuilding = build !== null && !isEndedRun(build)
  const isGrooming = run !== null && !isEndedRun(run) && build === null

  return [
    ...(atStage && !hasTicketsMade && !isSpecPublished(run) ? (['prototype', 'spec'] as const) : []),
    ...(atStage && !hasTicketsMade ? (['tickets'] as const) : []),
    ...(!isBuilding && (atStage || (!isGrooming && BUILDABLE.has(status))) ? (['build'] as const) : []),
  ]
}

// Include architecture visuals: whether Write the spec, and Break into
// tickets with no spec, run the visual variant. Shown while one of them can
// start and the choice is still open.
export type VisualChoice = { isOn: boolean; onChange: (isOn: boolean) => void }

export function VisualSwitch({ choice, isBusy = false }: { choice: VisualChoice; isBusy?: boolean }) {
  return (
    <Field className="visual-switch">
      <Switch className="switch" checked={choice.isOn} disabled={isBusy} onCheckedChange={isOn => choice.onChange(isOn)}>
        <SwitchThumb className="switch-thumb" />
      </Switch>
      <FieldLabel className="small">Include architecture visuals</FieldLabel>
    </Field>
  )
}

// The buttons of the next stages that can start, or say why they can't.
// `except` leaves out the stage on screen. Nothing shows when none can.
export function NextStepButtons({ next, unavailable = {}, except, isBusy = false, visual }: {
  next: Partial<Record<NextStage, () => void>>
  unavailable?: Partial<Record<NextStage, string>>
  except?: NextStage
  isBusy?: boolean
  visual?: VisualChoice
}) {
  const id = React.useId()
  const shown = NEXT.filter(({ key }) => key !== except && (next[key] !== undefined || unavailable[key] !== undefined))

  if (shown.length === 0) {
    return null
  }

  return (
    <div className="next-steps">
      {visual !== undefined && <VisualSwitch choice={visual} isBusy={isBusy} />}
      <div className="stage-actions">
        {shown.map(({ key, label: text, isPrimary }) => (
          <Button
            key={key}
            className={`btn btn-small ${isPrimary === true ? 'btn-primary' : ''}`}
            disabled={isBusy || next[key] === undefined || unavailable[key] !== undefined}
            aria-describedby={unavailable[key] === undefined ? undefined : `${id}-unavailable-${key}`}
            onClick={next[key]}
          >
            {text}
          </Button>
        ))}
      </div>
      {shown.flatMap(({ key }) =>
        unavailable[key] === undefined
          ? []
          : [
              <p key={key} id={`${id}-unavailable-${key}`} className="muted small">
                {unavailable[key]}
              </p>,
            ],
      )}
    </div>
  )
}
