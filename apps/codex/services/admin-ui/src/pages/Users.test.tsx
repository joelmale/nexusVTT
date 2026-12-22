import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import Users from './Users'
import { json, meWith, renderPage, stubFetch } from '@/test/utils'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sampleUsers = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'alice@example.com',
    name: 'Alice',
    displayName: 'Alice DM',
    provider: 'google',
    isActive: true,
    lastLogin: '2026-12-01T12:00:00.000Z',
    createdAt: '2026-11-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    roles: ['platform_admin'],
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'bob@example.com',
    name: 'Bob',
    displayName: null,
    provider: 'local',
    isActive: false,
    lastLogin: null,
    createdAt: '2026-11-02T12:00:00.000Z',
    updatedAt: '2026-12-02T12:00:00.000Z',
    roles: [],
  },
]

describe('Users page', () => {
  it('lists users and forwards search, provider, and status filters', async () => {
    const fetchMock = stubFetch([
      [
        'GET',
        '/control-api/v1/users',
        () => json(200, { users: sampleUsers, totalCount: 2, limit: 25, offset: 0 }),
      ],
    ])

    renderPage(<Users />, { me: meWith('platform_admin'), route: '/users', path: '/users' })

    expect(await screen.findByText('Alice DM')).toBeTruthy()
    expect(screen.getByText('Bob')).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getByText('Suspended')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'google' } })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'active' } })

    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([input]) => String(input))
      expect(urls.some((u) => u.includes('search=alice') && u.includes('provider=google') && u.includes('status=active'))).toBe(true)
    })
  })

  it('creates a local user and shows the one-time generated password alert', async () => {
    stubFetch([
      [
        'GET',
        '/control-api/v1/users',
        () => json(200, { users: sampleUsers, totalCount: 2, limit: 25, offset: 0 }),
      ],
      [
        'POST',
        '/control-api/v1/users',
        () =>
          json(201, {
            user: {
              id: '33333333-3333-4333-8333-333333333333',
              email: 'carol@example.com',
              name: 'Carol',
              displayName: 'Carol',
              provider: 'local',
              isActive: true,
              lastLogin: null,
              createdAt: null,
              updatedAt: null,
              roles: [],
            },
            generatedPassword: 'Temp!Password99',
          }),
      ],
    ])

    renderPage(<Users />, { me: meWith('platform_admin'), route: '/users', path: '/users' })
    await screen.findByText('Alice DM')

    fireEvent.click(screen.getByRole('button', { name: 'Create local user' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'carol@example.com' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Carol' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create user' }))

    expect(await screen.findByText('Temp!Password99')).toBeTruthy()
    expect(screen.getByText(/Created local user carol@example.com/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Temp!Password99')).toBeNull()
  })

  it('shows a clear duplicate-email error', async () => {
    stubFetch([
      [
        'GET',
        '/control-api/v1/users',
        () => json(200, { users: sampleUsers, totalCount: 2, limit: 25, offset: 0 }),
      ],
      ['POST', '/control-api/v1/users', () => json(409, { error: 'email_exists' })],
    ])

    renderPage(<Users />, { me: meWith('platform_admin'), route: '/users', path: '/users' })
    await screen.findByText('Alice DM')

    fireEvent.click(screen.getByRole('button', { name: 'Create local user' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bob@example.com' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bob' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create user' }))

    expect(await screen.findByText('An account with that email address already exists.')).toBeTruthy()
  })

  it('hides user creation controls from read-only auditors', async () => {
    stubFetch([
      [
        'GET',
        '/control-api/v1/users',
        () => json(200, { users: sampleUsers, totalCount: 2, limit: 25, offset: 0 }),
      ],
    ])

    renderPage(<Users />, { me: meWith('auditor'), route: '/users', path: '/users' })
    await screen.findByText('Alice DM')
    expect(screen.queryByRole('button', { name: 'Create local user' })).toBeNull()
  })
})
