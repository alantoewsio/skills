// The Permission mode dropdown, bottom-right of the flyout's footer: how much
// a Build run's harness may do without asking. The choices are the ones the
// harness lists, never written here; picking one saves it for the project.
// A ui-sdk Select, as the app's other pickers are, so it keeps their keyboard
// model: Enter, Space or the arrows open it, the arrows move, Enter picks,
// Escape closes, and focus goes back to the trigger. A choice the harness
// can't use now is greyed out with its reason in place of its description,
// and the keyboard and the pointer skip it.
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from '@ui-sdk/react/select'

import type { HarnessId, HarnessStatus, PermissionModeId, SkillRunSettings } from '../server/types.ts'

export function PermissionModeMenu({ harness, settings, onPick }: {
  // The project's harness, with the modes it offers.
  harness: HarnessStatus
  settings: SkillRunSettings
  onPick: (harness: HarnessId, mode: PermissionModeId) => void
}) {
  const { choices } = harness.permissionModes
  const current = settings.effective.permissionModes[harness.id]

  return (
    <Select value={current} onValueChange={value => value !== null && value !== current && onPick(harness.id, value)}>
      <SelectTrigger className="btn btn-ghost btn-small perm-trigger" aria-label="Permission mode">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="select-content perm-menu" side="top" align="end">
        <SelectGroup>
          <SelectGroupLabel className="perm-heading">Permission mode</SelectGroupLabel>
          {choices.map(choice => (
            <SelectItem
              key={choice.id}
              value={choice.id}
              label={choice.label}
              disabled={choice.unavailable !== undefined}
              className={`select-item perm-item${choice.isDangerous ? ' perm-danger' : ''}`}
            >
              <span className="perm-text">
                <span className="perm-title">{choice.label}</span>
                <span className="perm-description">{choice.unavailable ?? choice.description}</span>
              </span>
              <SelectItemIndicator className="perm-check">✓</SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
