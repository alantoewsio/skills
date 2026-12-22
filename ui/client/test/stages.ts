// Opening a stage of the flyout's rail, as a user would once they can: a
// stage's button is enabled only after the run is read, and a click before
// then does nothing. Waiting for it, not for a time, keeps the tests steady
// under load.
import { screen, waitFor, within } from '@testing-library/react'
import type userEvent from '@testing-library/user-event'
import { expect } from 'vitest'

export const openStage = async (name: string, user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  const button = await waitFor(() => {
    const found = within(screen.getByRole('navigation', { name: 'Stages' })).getByRole('button', { name })

    expect(found).toBeEnabled()

    return found
  })

  await user.click(button)
}
