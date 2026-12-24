// The "Shared understanding" card: the summary grilling ended with, pinned
// above the Rounds, with the next stages (Stage panels Interaction spec, on
// Idea #8). The user revises it through the Side chat. Each stage's button is
// wired up by that stage's own ticket: until it is, the button is disabled.
import { ActionBar, Button, Markdown } from './components.tsx'
import { NEXT, VisualSwitch } from './next-steps.tsx'
import type { NextStage, VisualChoice } from './next-steps.tsx'

// `next` holds what each stage's button does; one left out is disabled, as
// they all are while `isBusy` (a turn of the run is working). `unavailable`
// says why a stage can't run here: its button is disabled and says so.
// `visual`, while the spec or tickets can start: Include architecture visuals.
export function SharedUnderstanding({ summary, next = {}, isBusy = false, unavailable = {}, visual }: {
  summary: string
  next?: Partial<Record<NextStage, () => void>>
  isBusy?: boolean
  unavailable?: Partial<Record<NextStage, string>>
  visual?: VisualChoice
}) {
  return (
    <section className="stage stage-summary" aria-labelledby="shared-understanding">
      <h3 id="shared-understanding">Shared understanding</h3>
      <Markdown text={summary} />
      <p className="muted small">To change any of it, say so in the Side chat.</p>
      <ActionBar>
        <div>
          {visual !== undefined && <VisualSwitch choice={visual} isBusy={isBusy} />}
          <div className="stage-actions">
            {NEXT.map(({ key, label, isPrimary }) => {
              const press = next[key]
              const why = unavailable[key]

              return (
                <Button
                  key={key}
                  className={`btn btn-small ${isPrimary === true ? 'btn-primary' : ''}`}
                  disabled={isBusy || press === undefined || why !== undefined}
                  aria-describedby={why === undefined ? undefined : `unavailable-${key}`}
                  onClick={press}
                >
                  {label}
                </Button>
              )
            })}
          </div>
          {NEXT.flatMap(({ key }) =>
            unavailable[key] === undefined
              ? []
              : [
                  <p key={key} id={`unavailable-${key}`} className="muted small">
                    {unavailable[key]}
                  </p>,
                ],
          )}
        </div>
      </ActionBar>
    </section>
  )
}
