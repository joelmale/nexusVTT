import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import UserDetail from './UserDetail'
import { json, meWith, renderPage, stubFetch } from '@/test/utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const TARGET_ID = '22222222-2222-4222-8222-222222222222'

function makeDetail(overrides: Record<string, unknown> = {}) {
  return {
    user: {
      id: TARGET_ID,
      email: 'local@example.com',
      name: 'Local Player',
      displayName: 'Local Hero',
      provider: 'local',
      isActive: true,
      lastLogin: '2026-12-01T12:00:00.000Z',
      createdAt: '2026-10-01T12:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
      roles: [],
      bio: null,
      avatarUrl: null,
      hasAdminIdentity: false,
      ...overrides,
    },
    impact: {
      campaignsOwned: 2,
      charactersOwned: 5,
      hostedSessions: 3,
      activeVttSessions: 1,
      activeAdminSessions: 1,
    },
  }
}

describe('UserDetail page', () => {
  it('displays impact counts and supports suspend, force sign-out, password reset, and guarded delete', async () => {
    const deleteMock = vi.fn(() => json(200, { deleted: true, userId: TARGET_ID, impact: makeDetail().impact }))
    stubFetch([
      ['GET', `/control-api/v1/users/${TARGET_ID}`, () => json(200, makeDetail())],
      [
        'PATCH',
        `/control-api/v1/users/${TARGET_ID}`,
        () => json(200, { user: { ...makeDetail().user, isActive: false }, revokedSessions: { adminSessions: 1, vttSessions: 1 } }),
      ],
      [
        'POST',
        `/control-api/v1/users/${TARGET_ID}/revoke-sessions`,
        () => json(200, { userId: TARGET_ID, adminSessions: 1, vttSessions: 1 }),
      ],
      [
        'POST',
        `/control-api/v1/users/${TARGET_ID}/reset-password`,
        () => json(200, { userId: TARGET_ID, generatedPassword: 'Reset!Password42', adminSessions: 1, vttSessions: 1 }),
      ],
      ['DELETE', `/control-api/v1/users/${TARGET_ID}`, deleteMock],
    ])

    renderPage(<UserDetail />, {
      me: meWith('platform_admin'),
      route: `/users/${TARGET_ID}`,
      path: '/users/:id',
    })

    expect(await screen.findByText('Campaigns owned')).toBeTruthy()
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(2)

    // Suspend
    fireEvent.click(screen.getByRole('button', { name: 'Suspend account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm suspend' }))
    expect(await screen.findByText(/Account suspended/)).toBeTruthy()

    // Force sign-out
    fireEvent.click(screen.getByRole('button', { name: 'Force sign-out' }))
    expect(await screen.findByText(/Signed out user/)).toBeTruthy()

    // Password reset
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    expect(await screen.findByText('Reset!Password42')).toBeTruthy()

    // Guarded delete button disabled until email matches
    const deleteBtn = screen.getByRole('button', { name: 'Permanently delete user' }) as HTMLButtonElement
    expect(deleteBtn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Type .* to confirm deletion/i), {
      target: { value: 'local@example.com' },
    })
    expect(deleteBtn.disabled).toBe(false)
    fireEvent.click(deleteBtn)
    await waitFor(() => expect(deleteMock).toHaveBeenCalledTimes(1))
  })

  it('hides password reset for Google accounts and disables self-suspend/delete', async () => {
    const selfMe = meWith('platform_admin')
    stubFetch([
      [
        'GET',
        `/control-api/v1/users/${selfMe.user.id}`,
        () => json(200, makeDetail({ id: selfMe.user.id, email: selfMe.user.email, provider: 'google' })),
      ],
    ])

    renderPage(<UserDetail />, {
      me: selfMe,
      route: `/users/${selfMe.user.id}`,
      path: '/users/:id',
    })

    await screen.findByText('Campaigns owned')
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Suspend account' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/cannot delete your own account/i)).toBeTruthy()
  })

  it('hides mutation sections for read-only auditors', async () => {
    stubFetch([['GET', `/control-api/v1/users/${TARGET_ID}`, () => json(200, makeDetail())]])

    renderPage(<UserDetail />, {
      me: meWith('auditor'),
      route: `/users/${TARGET_ID}`,
      path: '/users/:id',
    })

    await screen.findByText('Campaigns owned')
    expect(screen.queryByRole('button', { name: 'Save profile' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suspend account' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Force sign-out' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Permanently delete user' })).toBeNull()
  })
})
