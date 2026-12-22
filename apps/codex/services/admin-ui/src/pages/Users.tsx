import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCan } from '@/auth/AuthContext'
import { ErrorNotice, PageHeader, Pill, Section } from '@/components/common'
import { ApiError } from '@/lib/api'
import {
  USER_PROVIDERS,
  createLocalUser,
  listUsers,
  type UserProvider,
} from '@/lib/controlPlaneApi'
import { buttonClass, formatDate, inputClass } from '@/lib/ui'

const PAGE_SIZE = 25

const ERROR_TEXT: Record<string, string> = {
  email_exists: 'An account with that email address already exists.',
}

function friendly(error: unknown): unknown {
  if (error instanceof ApiError && error.code && ERROR_TEXT[error.code]) {
    return new Error(ERROR_TEXT[error.code])
  }
  return error
}

function providerTone(provider: string): 'blue' | 'purple' | 'green' | 'gray' {
  switch (provider) {
    case 'google':
      return 'blue'
    case 'discord':
      return 'purple'
    case 'local':
      return 'green'
    default:
      return 'gray'
  }
}

export default function Users() {
  const queryClient = useQueryClient()
  const canManage = useCan('manageUsers')

  const [search, setSearch] = useState('')
  const [provider, setProvider] = useState<UserProvider | ''>('')
  const [status, setStatus] = useState<'active' | 'inactive' | ''>('')
  const [offset, setOffset] = useState(0)

  const [showCreate, setShowCreate] = useState(false)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [generatedPassword, setGeneratedPassword] = useState<{ email: string; password: string } | null>(null)
  const [copiedPassword, setCopiedPassword] = useState(false)

  const usersQuery = useQuery({
    queryKey: ['users', search.trim(), provider, status, offset],
    queryFn: () =>
      listUsers({
        search: search.trim() || undefined,
        provider: provider || undefined,
        status: status || undefined,
        limit: PAGE_SIZE,
        offset,
      }),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      createLocalUser({
        email: email.trim(),
        name: name.trim(),
        displayName: displayName.trim() || undefined,
        password: password ? password : undefined,
      }),
    onSuccess: (result) => {
      setNotice(`Created local user ${result.user.email ?? result.user.name}.`)
      if (result.generatedPassword) {
        setGeneratedPassword({
          email: result.user.email ?? result.user.name,
          password: result.generatedPassword,
        })
        setCopiedPassword(false)
      } else {
        setGeneratedPassword(null)
      }
      setEmail('')
      setName('')
      setDisplayName('')
      setPassword('')
      setShowCreate(false)
      setOffset(0)
      void queryClient.invalidateQueries({ queryKey: ['users'] })
    },
  })

  const submitCreate = (event: FormEvent) => {
    event.preventDefault()
    setNotice(null)
    createMutation.mutate()
  }

  const copyPassword = async () => {
    if (!generatedPassword) return
    try {
      await navigator.clipboard.writeText(generatedPassword.password)
      setCopiedPassword(true)
    } catch {
      setCopiedPassword(false)
    }
  }

  const data = usersQuery.data
  const totalCount = data?.totalCount ?? 0
  const hasPrev = offset > 0
  const hasNext = offset + PAGE_SIZE < totalCount

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <PageHeader
        title="Users"
        description="Browse Nexus VTT accounts, inspect ownership and active sessions, and manage account lifecycle."
        actions={
          canManage ? (
            <button
              type="button"
              className={buttonClass.primary}
              onClick={() => {
                setShowCreate((prev) => !prev)
                createMutation.reset()
              }}
            >
              {showCreate ? 'Close form' : 'Create local user'}
            </button>
          ) : undefined
        }
      />

      {notice && (
        <p role="status" className="text-sm text-blue-800">
          {notice}
        </p>
      )}

      {generatedPassword && (
        <div
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold">
                One-time temporary password for {generatedPassword.email}
              </p>
              <p className="text-xs text-amber-800">
                Save or share this password securely now. It will not be shown again.
              </p>
              <code className="inline-block rounded bg-white px-2 py-1 font-mono text-sm font-semibold text-gray-900 border border-amber-200">
                {generatedPassword.password}
              </code>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className={buttonClass.secondary} onClick={() => void copyPassword()}>
                {copiedPassword ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => setGeneratedPassword(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {canManage && showCreate && (
        <Section title="Create local user">
          <form
            onSubmit={submitCreate}
            aria-label="Create local user"
            className="grid gap-3 sm:grid-cols-2"
          >
            <label className="space-y-1 text-sm">
              <span className="block font-medium text-gray-700">Email</span>
              <input
                className={inputClass}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium text-gray-700">Name</span>
              <input
                className={inputClass}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium text-gray-700">Display name (optional)</span>
              <input
                className={inputClass}
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium text-gray-700">
                Password (leave blank to auto-generate)
              </span>
              <input
                className={inputClass}
                type="password"
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </label>
            <div className="sm:col-span-2 flex items-center gap-2">
              <button
                type="submit"
                className={buttonClass.primary}
                disabled={!email.trim() || !name.trim() || createMutation.isPending}
              >
                {createMutation.isPending ? 'Creating...' : 'Create user'}
              </button>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
            </div>
          </form>
          <div className="mt-2">
            <ErrorNotice error={friendly(createMutation.error)} />
          </div>
        </Section>
      )}

      <Section title="Accounts">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="block font-medium text-gray-700">Search</span>
            <input
              className={inputClass}
              type="search"
              placeholder="Email, name, or display name"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setOffset(0)
              }}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium text-gray-700">Provider</span>
            <select
              className={inputClass}
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as UserProvider | '')
                setOffset(0)
              }}
            >
              <option value="">All providers</option>
              {USER_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium text-gray-700">Status</span>
            <select
              className={inputClass}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as 'active' | 'inactive' | '')
                setOffset(0)
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Suspended</option>
            </select>
          </label>
        </div>

        <ErrorNotice error={usersQuery.error} />

        {usersQuery.isLoading && <p className="text-sm text-gray-500">Loading users...</p>}

        {data && data.users.length === 0 && (
          <p className="text-sm text-gray-500">No users match the current filters.</p>
        )}

        {data && data.users.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead>
                <tr className="text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Provider</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Admin roles</th>
                  <th className="py-2 pr-4">Last login</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.users.map((user) => (
                  <tr key={user.id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-gray-900">
                        <Link
                          to={`/users/${user.id}`}
                          className="text-indigo-700 hover:text-indigo-900 hover:underline"
                        >
                          {user.displayName || user.name}
                        </Link>
                      </div>
                      <div className="text-xs text-gray-500">{user.email ?? user.id}</div>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Pill tone={providerTone(user.provider)}>{user.provider}</Pill>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Pill tone={user.isActive ? 'green' : 'red'}>
                        {user.isActive ? 'Active' : 'Suspended'}
                      </Pill>
                    </td>
                    <td className="py-2.5 pr-4">
                      {user.roles.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {user.roles.map((role) => (
                            <Pill key={role} tone="purple">
                              {role}
                            </Pill>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-gray-600">
                      {formatDate(user.lastLogin)}
                    </td>
                    <td className="py-2.5 text-right">
                      <Link
                        to={`/users/${user.id}`}
                        className="text-xs font-medium text-indigo-700 hover:text-indigo-900 hover:underline"
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && (
          <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-600">
            <span>
              {totalCount === 0
                ? '0 users'
                : `Showing ${offset + 1}–${Math.min(offset + data.users.length, totalCount)} of ${totalCount}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={!hasPrev}
                onClick={() => setOffset((prev) => Math.max(prev - PAGE_SIZE, 0))}
              >
                Previous
              </button>
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={!hasNext}
                onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </Section>
    </div>
  )
}
