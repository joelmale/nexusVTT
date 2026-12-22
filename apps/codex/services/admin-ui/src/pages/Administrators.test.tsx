import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import Administrators from './Administrators'
import { json, meWith, renderPage, stubFetch } from '@/test/utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Administrators page', () => {
  it('uses updated Google or local copy for user_not_found and field label', async () => {
    stubFetch([
      ['GET', '/control-api/v1/administrators', () => json(200, { administrators: [] })],
      ['POST', '/control-api/v1/administrators/grants', () => json(404, { error: 'user_not_found' })],
    ])

    renderPage(<Administrators />, {
      me: meWith('platform_admin'),
      route: '/administrators',
      path: '/administrators',
    })

    expect(screen.getByLabelText('User email')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('User email'), { target: { value: 'missing@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Grant' }))

    expect(
      await screen.findByText(
        'No active Google or local Nexus user has that email. They must have an active Google or local account first.',
      ),
    ).toBeTruthy()
  })
})
