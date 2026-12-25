// The UAT stage of the flyout (Stage panels Interaction spec, on Idea #8):
// Generate test plan runs /to-uat-plan-idea in the Build conversation, the
// plan shows as a checklist read from its pull request comment, Pass and Fail
// (a ToggleGroup per step) edit that comment, and Send failures to Build
// sends the failed steps back as a revise.
import * as React from 'react'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Input } from '@ui-sdk/react/input'
import { Toggle, ToggleGroup } from '@ui-sdk/react/toggle'

import { ActionBar, Button, Markdown } from './components.tsx'
import type { SkillRun, UatPlan, UatResult, UatStep } from '../server/types.ts'

// Where the Build's UAT stands, by its last turn.
const stepOf = (run: SkillRun) => (run.state === 'working' ? run.turns.at(-1)?.step : undefined)

export const isUatBusy = (run: SkillRun): boolean => stepOf(run) === 'uat-plan'

// The UAT stage is reached once the Build has opened its pull request.
export const hasUat = (run: SkillRun | null): boolean => run?.pr != null

function StepRow({ step, isDisabled, onMark }: { step: UatStep; isDisabled: boolean; onMark: (result: UatResult, note: string) => void }) {
  const [note, setNote] = React.useState(step.result === 'fail' && step.note !== 'Failed' ? step.note : '')
  const field = React.useRef<HTMLInputElement>(null)
  const isFailing = step.result === 'fail'
  const label = `Step ${step.n}`

  return (
    <li className={`uat-step ${step.result === null ? 'is-todo' : `is-${step.result}`}`} aria-label={`${label}: ${step.action}`}>
      <div className="uat-step-head">
        <span className="num">{step.n}.</span>
        <Markdown className="uat-action" text={step.action} isInline />
        <ToggleGroup
          className="uat-result"
          aria-label={`${label} result`}
          value={step.result === null ? [] : [step.result]}
          disabled={isDisabled}
          onValueChange={value => {
            const result = (value[0] ?? null) as UatResult

            onMark(result, result === 'fail' ? note : '')

            // The note goes with a failure: its field is where to go next.
            if (result === 'fail') {
              requestAnimationFrame(() => field.current?.focus())
            }
          }}
        >
          <Toggle value="pass" className="btn btn-small uat-pass">
            Pass
          </Toggle>
          <Toggle value="fail" className="btn btn-small uat-fail">
            Fail
          </Toggle>
        </ToggleGroup>
      </div>
      <p className="muted small">
        Expected: <Markdown text={step.expected} isInline />
      </p>
      {step.checks !== '' && (
        <p className="muted small">
          Checks: <Markdown text={step.checks} isInline />
        </p>
      )}
      {isFailing && (
        <form
          className="uat-note"
          onSubmit={event => {
            event.preventDefault()
            onMark('fail', note)
          }}
        >
          <Input
            ref={field}
            className="input"
            aria-label={`What went wrong in step ${step.n}`}
            placeholder="What went wrong"
            value={note}
            maxLength={2000}
            disabled={isDisabled}
            onChange={event => setNote(event.target.value)}
          />
          <Button type="submit" className="btn btn-small" disabled={isDisabled}>
            Save note
          </Button>
        </form>
      )}
    </li>
  )
}

function Checklist({ plan, isDisabled, onMark }: { plan: UatPlan; isDisabled: boolean; onMark: (step: number, result: UatResult, note: string) => void }) {
  const areas = [...new Set(plan.steps.map(step => step.area))]

  return (
    <>
      {areas.map(area => (
        <section key={area} className="uat-area" aria-label={area}>
          <h3>{area}</h3>
          <ul className="uat-steps">
            {plan.steps.filter(step => step.area === area).map(step => (
              <StepRow key={step.n} step={step} isDisabled={isDisabled} onMark={(result, note) => onMark(step.n, result, note)} />
            ))}
          </ul>
        </section>
      ))}
      {plan.covered.length > 0 && (
        <Collapsible className="uat-covered">
          <CollapsibleTrigger className="btn btn-ghost btn-small">Covered by automated tests ({plan.covered.length})</CollapsibleTrigger>
          <CollapsiblePanel>
            <ul>
              {plan.covered.map((one, at) => (
                <li key={at}>
                  <Markdown text={one} isInline />
                </li>
              ))}
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      )}
    </>
  )
}

export function UatPanel({ run, who, plan, error, isPending, onGenerate, onMark, onSendFailures }: {
  run: SkillRun
  who: string
  plan: UatPlan | null
  error: string | null
  isPending: boolean
  onGenerate: () => void
  onMark: (step: number, result: UatResult, note: string) => void
  onSendFailures: () => void
}) {
  const doing = stepOf(run)
  const isWorking = run.state === 'working'
  const canStep = !isPending && (run.state === 'finished' || run.state === 'waiting') && run.pr != null
  const failed = plan?.steps.filter(step => step.result === 'fail') ?? []
  const passed = plan?.steps.filter(step => step.result === 'pass') ?? []

  return (
    <div className="stage stage-uat">
      {run.pr != null && (
        <p className="muted small">
          On pull request <a href={run.pr.url}>#{run.pr.number}</a>
          {plan !== null && plan.url !== '' && (
            <>
              , in <a href={plan.url}>its UAT plan comment</a>
            </>
          )}
        </p>
      )}
      {doing === 'uat-plan' && (
        <p className="muted loading" role="status">
          {who} is writing the test plan.
        </p>
      )}
      {doing === 'uat-failures' && (
        <p className="muted loading" role="status">
          Failures sent to Build: {who} is fixing them. The Idea is back in <span className="badge status-development">development</span> until it is done.
        </p>
      )}
      {error !== null && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {plan === null && doing === undefined && <p className="muted">No test plan yet.</p>}
      {plan !== null && (
        <>
          <p className="muted small" aria-live="polite">
            {passed.length} passed, {failed.length} failed, {plan.steps.length - passed.length - failed.length} to try
          </p>
          <Checklist plan={plan} isDisabled={isPending || isWorking} onMark={onMark} />
        </>
      )}
      <ActionBar>
        <div className="stage-actions">
          <Button className={`btn btn-small ${plan === null ? 'btn-primary' : ''}`} disabled={!canStep} onClick={onGenerate}>
            {plan === null ? 'Generate test plan' : 'Generate it again'}
          </Button>
          {plan !== null && (
            <Button className="btn btn-small btn-danger" disabled={!canStep || failed.length === 0} onClick={onSendFailures}>
              Send failures to Build
            </Button>
          )}
        </div>
      </ActionBar>
    </div>
  )
}
