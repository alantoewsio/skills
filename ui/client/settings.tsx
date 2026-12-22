// The Settings page: whether Skill runs are on, in which harness and with
// which model, for the machine and for this project, how long the server
// waits idle before it stops, and whether each harness is ready. Every choice is the app's own Filter; a model's name is
// a Field with an Input.
import * as React from 'react'
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field'
import { Input } from '@ui-sdk/react/input'

import { useHarnesses, useServerSettings, useSettings } from './api.ts'
import type { SettingsChange } from './api.ts'
import { Button, CopyCommand, Filter } from './components.tsx'
import type { HarnessId, HarnessStatus, Project, SkillRunChoices, SkillRunSettings } from '../server/types.ts'

type Scope = SettingsChange['scope']
type Save = (change: SettingsChange, done: string) => Promise<boolean>

const onOff = (isOn: boolean | null) => (isOn ? 'on' : 'off')

export function SettingsBlock({ project }: { project: Project }) {
  const { data, error, change } = useSettings(project.slug)
  const harnesses = useHarnesses()

  if (data === null) {
    return <p className={error ? 'notice' : 'loading'}>{error ?? 'Reading the settings…'}</p>
  }

  return (
    <div className="settings">
      <h2>Settings</h2>
      <p className="muted">
        A Skill run is a skill this page starts in your own Claude or Codex, on your own login. Turning them on starts nothing by itself. In {project.name} they are{' '}
        <strong>{onOff(data.effective.enabled)}</strong>.
      </p>
      <ScopeSettings title="This machine" note="Every project uses these unless it has its own." scope="machine" settings={data} harnesses={harnesses.data ?? []} onSave={change} />
      <ScopeSettings title="This project" note={`Only for ${project.name}.`} scope="project" settings={data} harnesses={harnesses.data ?? []} onSave={change} />
      <ServerSetting />
      <section className="panel-block" aria-label="Sign-in">
        <h3>Sign-in</h3>
        {harnesses.data === null ? (
          <p className={harnesses.error ? 'notice' : 'muted'}>{harnesses.error ?? 'Checking what is installed and signed in…'}</p>
        ) : (
          harnesses.data.map(harness => <HarnessState key={harness.id} harness={harness} />)
        )}
      </section>
    </div>
  )
}

function ScopeSettings({ title, note, scope, settings, harnesses, onSave }: {
  title: string
  note: string
  scope: Scope
  settings: SkillRunSettings
  harnesses: HarnessStatus[]
  onSave: Save
}) {
  const chosen: SkillRunChoices = settings[scope]
  const where = title.toLowerCase()
  const isProject = scope === 'project'
  const enabled = chosen.enabled === null ? (isProject ? 'inherit' : 'off') : onOff(chosen.enabled)

  return (
    <section className="panel-block" aria-label={title}>
      <h3>{title}</h3>
      <p className="muted small">{note}</p>
      <div className="setting">
        <span className="field-label">Skill runs</span>
        <Filter
          label={`Skill runs, ${where}`}
          value={enabled}
          onChange={value =>
            onSave(
              { scope, enabled: value === 'inherit' ? null : value === 'on' },
              value === 'inherit' ? 'Skill runs follow the machine default here.' : `Skill runs are ${value} for ${where}.`,
            )
          }
          options={[
            ...(isProject ? [{ value: 'inherit', label: `Machine default (${onOff(settings.machine.enabled)})` }] : []),
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
      </div>
      <HarnessSetting scope={scope} where={where} settings={settings} harnesses={harnesses} onSave={onSave} />
      {harnesses.map(harness => (
        <ModelSetting
          key={harness.id}
          harness={harness}
          where={where}
          value={chosen.models[harness.id]}
          inherited={isProject ? settings.machine.models[harness.id] || 'its own setting' : null}
          onSave={(model, done) => onSave({ scope, models: { [harness.id]: model } }, done)}
        />
      ))}
    </section>
  )
}

// Unset on the machine is whichever harness is installed; unset on a
// project is the machine's choice.
function HarnessSetting({ scope, where, settings, harnesses, onSave }: {
  scope: Scope
  where: string
  settings: SkillRunSettings
  harnesses: HarnessStatus[]
  onSave: Save
}) {
  const nameOf = (id: HarnessId | null) => harnesses.find(harness => harness.id === id)?.name ?? id ?? ''
  const isProject = scope === 'project'
  const machine = settings.machine.harness === null ? 'the one installed' : nameOf(settings.machine.harness)

  return (
    <div className="setting">
      <span className="field-label">Harness</span>
      <Filter
        label={`Harness, ${where}`}
        value={settings[scope].harness ?? 'unset'}
        onChange={value =>
          onSave(
            { scope, harness: value === 'unset' ? null : (value as HarnessId) },
            value !== 'unset' ? `Skill runs use ${nameOf(value as HarnessId)} for ${where}.` : isProject ? 'The harness follows the machine default here.' : 'Skill runs use the harness that is installed.',
          )
        }
        options={[
          { value: 'unset', label: isProject ? `Machine default (${machine})` : 'The one installed' },
          ...harnesses.map(harness => ({ value: harness.id, label: harness.name })),
        ]}
      />
    </div>
  )
}

const IDLE_CHOICES = [1, 4, 8, 24, 72, 168]

const hours = (count: number) => (count % 24 === 0 && count > 24 ? `${count / 24} days` : count === 1 ? '1 hour' : `${count} hours`)

// How long the server waits, idle, before it stops by itself. A value saved
// by hand that isn't one of the choices still shows as one.
function ServerSetting() {
  const { data, error, change } = useServerSettings()
  // The choice on screen while it saves, so the control doesn't jump back.
  const [picked, setPicked] = React.useState<number | null>(null)

  React.useEffect(() => setPicked(null), [data])

  if (data === null) {
    return <p className={error ? 'notice' : 'loading'}>{error ?? 'Reading the server settings…'}</p>
  }

  const idleHours = picked ?? data.idleHours
  const choices = IDLE_CHOICES.includes(data.idleHours) ? IDLE_CHOICES : [...IDLE_CHOICES, data.idleHours].sort((a, b) => a - b)

  return (
    <section className="panel-block" aria-label="Server">
      <h3>Server</h3>
      <p className="muted small">For every project on this machine. A check that is working keeps the server up; one that waits for your answer doesn't, because it is saved.</p>
      <div className="setting">
        <span className="field-label">Stop when idle for</span>
        <Filter
          label="Stop when idle for"
          value={String(idleHours)}
          onChange={value => {
            setPicked(Number(value))
            void change({ idleHours: Number(value) }, `The server stops after ${hours(Number(value))} with nothing to do.`)
          }}
          options={choices.map(count => ({ value: String(count), label: hours(count) }))}
        />
      </div>
    </section>
  )
}

type ModelKind = 'inherit' | 'own' | 'named'

// `inherited` is what the machine default comes to, or null where there is
// nothing to inherit from. Picking "A model I name" saves only once it has one.
function ModelSetting({ harness, where, value, inherited, onSave }: {
  harness: HarnessStatus
  where: string
  value: string | null
  inherited: string | null
  onSave: (model: string | null, done: string) => Promise<boolean>
}) {
  const [isNaming, setNaming] = React.useState(false)
  const [draft, setDraft] = React.useState<string | null>(null)
  const saved: ModelKind = value ? 'named' : value === null && inherited !== null ? 'inherit' : 'own'
  const name = draft ?? value ?? ''

  const pick = (kind: ModelKind) => {
    setNaming(kind === 'named')
    setDraft(null)

    if (kind !== 'named') {
      onSave(
        kind === 'inherit' || inherited === null ? null : '',
        kind === 'inherit' ? `${harness.name}'s model follows the machine default here.` : `${harness.name} uses its own model setting for ${where}.`,
      )
    }
  }

  return (
    <>
      <div className="setting">
        <span className="field-label">{harness.name} model</span>
        <Filter
          label={`${harness.name} model, ${where}`}
          value={isNaming ? 'named' : saved}
          onChange={pick}
          options={[
            ...(inherited === null ? [] : [{ value: 'inherit' as const, label: `Machine default (${inherited})` }]),
            { value: 'own', label: `${harness.name}'s own setting` },
            { value: 'named', label: 'A model I name' },
          ]}
        />
      </div>
      {(isNaming || saved === 'named') && (
        <form
          className="setting-model"
          onSubmit={async event => {
            event.preventDefault()

            // A refused name stays in the field to be corrected.
            if (name.trim() !== '' && (await onSave(name.trim(), `${harness.name} uses ${name.trim()} for ${where}.`))) {
              setDraft(null)
              setNaming(false)
            }
          }}
        >
          <Field className="field">
            <FieldLabel className="field-label">Model name</FieldLabel>
            <Input className="input" value={name} onChange={event => setDraft(event.target.value)} autoComplete="off" spellCheck={false} />
            <FieldDescription className="field-desc">As you would give it to {harness.name}, such as an alias or a full model id.</FieldDescription>
          </Field>
          <Button type="submit" className="btn" disabled={name.trim() === ''}>
            Save
          </Button>
        </form>
      )}
    </>
  )
}

function HarnessState({ harness }: { harness: HarnessStatus }) {
  const { name, state, billing, loginCommand, planName, apiKeyHelp } = harness

  return (
    <div className="harness">
      <p>
        <strong>{name}</strong>{' '}
        {state === 'not-installed' ? (
          <span className="badge">not installed</span>
        ) : (
          <>
            <span className="badge sync-ok">installed</span>{' '}
            {state === 'signed-in' && <span className="badge sync-ok">signed in</span>}
            {state === 'signed-out' && <span className="badge sync-behind">not signed in</span>}
            {state === 'unknown' && <span className="badge sync-behind">sign-in unknown</span>}
          </>
        )}
      </p>
      {state === 'not-installed' && <p className="muted">There is no {name} program on this server's PATH. Install its command-line program, then run /dev-skills-ui stop and /dev-skills-ui again.</p>}
      {state === 'signed-out' && (
        <div className="next-commands">
          <span>Run this in a terminal, then come back to this page:</span>
          <CopyCommand command={loginCommand} />
          <span className="muted">Being signed in to the desktop app doesn't count.</span>
        </div>
      )}
      {state === 'unknown' && <p className="notice">{name} didn't say whether it is signed in. Updating it may help. To sign in again, run {loginCommand} in a terminal.</p>}
      {billing === 'subscription' && <p className="muted">Skill runs use your {planName}.</p>}
      {billing === 'api-key' && (
        <p className="notice">
          Skill runs would be billed to an API key, not to your {planName}. {apiKeyHelp}
        </p>
      )}
      {billing === 'other' && <p className="notice">{name} is signed in with a token or through a cloud provider, so Skill runs may be billed outside your subscription.</p>}
    </div>
  )
}
