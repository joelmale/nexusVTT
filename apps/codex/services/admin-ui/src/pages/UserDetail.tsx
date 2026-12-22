import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth, useCan } from '@/auth/AuthContext'
import { ErrorNotice, PageHeader, Pill, Section } from '@/components/common'
import { ApiError } from '@/lib/api'
import {
  deleteUser,
  getUserDetail,
  resetUserPassword,
  revokeUserSessions,
  updateUser,
} from '@/lib/controlPlaneApi'
import { buttonClass, formatDate, inputClass } from '@/lib/ui'

const ERROR_TEXT: Record<string, string> = {
  user_not_found: 'User account was not found.',
  self_deactivation_forbidden: 'You cannot suspend your own account.',
  self_deletion_forbidden: 'You cannot delete your own account.',
  last_platform_admin: 'The last active platform_admin cannot be suspended or deleted.',
  not_local_user: 'Password reset is only available for local password accounts.',
  confirmation_mismatch: 'The confirmation text does not match the required account identifier.',
}

function friendly(error: unknown): unknown {
  if (error instanceof ApiError && error.code && ERROR_TEXT[error.code]) {
    return new Error(ERROR_TEXT[error.code])
  }
  return error
}

export default function UserDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { me } = useAuth()
  const canManage = useCan('manageUsers')

  const [name, setName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [confirmSuspend, setConfirmSuspend] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null)
  const [copiedPassword, setCopiedPassword] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const detailQuery = useQuery({
    queryKey: ['users', 'detail', id],
    queryFn: () => getUserDetail(id),
    enabled: Boolean(id),
  })

  useEffect(() => {
    if (detailQuery.data) {
      setName(detailQuery.data.user.name)
      setDisplayName(detailQuery.data.user.displayName ?? '')
    }
  }, [detailQuery.data])

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['users'] })
  }

  const profileMutation = useMutation({
    mutationFn: () =>
      updateUser(id, {
        name: name.trim(),
        displayName: displayName.trim() ? displayName.trim() : null,
      }),
    onSuccess: () => {
      setNotice('Profile updated.')
      void refresh()
    },
  })

  const statusMutation = useMutation({
    mutationFn: (isActive: boolean) => updateUser(id, { isActive }),
    onSuccess: (result) => {
      setConfirmSuspend(false)
      setNotice(
        result.user.isActive
          ? 'Account reactivated.'
          : `Account suspended (revoked ${result.revokedSessions.vttSessions} VTT and ${result.revokedSessions.adminSessions} admin sessions).`,
      )
      void refresh()
    },
  })

  const revokeMutation = useMutation({
    mutationFn: () => revokeUserSessions(id),
    onSuccess: (result) => {
      setNotice(
        `Signed out user (revoked ${result.vttSessions} VTT and ${result.adminSessions} admin sessions).`,
      )
      void refresh()
    },
  })

  const resetMutation = useMutation({
    mutationFn: () => resetUserPassword(id, newPassword ? { password: newPassword } : {}),
    onSuccess: (result) => {
      setNewPassword('')
      if (result.generatedPassword) {
        setGeneratedPassword(result.generatedPassword)
        setCopiedPassword(false)
      } else {
        setGeneratedPassword(null)
      }
      setNotice(
        `Password reset (revoked ${result.vttSessions} VTT and ${result.adminSessions} admin sessions).`,
      )
      void refresh()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => {
      const target = detailQuery.data?.user
      if (!target) throw new Error('User not loaded')
      return target.email
        ? deleteUser(id, { confirmEmail: deleteConfirm.trim() })
        : deleteUser(id, { confirmUserId: deleteConfirm.trim() })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] })
      navigate('/users', { replace: true })
    },
  })

  const copyPassword = async () => {
    if (!generatedPassword) return
    try {
      await navigator.clipboard.writeText(generatedPassword)
      setCopiedPassword(true)
    } catch {
      setCopiedPassword(false)
    }
  }

  const submitProfile = (event: FormEvent) => {
    event.preventDefault()
    setNotice(null)
    profileMutation.mutate()
  }

  const submitReset = (event: FormEvent) => {
    event.preventDefault()
    setNotice(null)
    resetMutation.mutate()
  }

  const submitDelete = (event: FormEvent) => {
    event.preventDefault()
    deleteMutation.mutate()
  }

  const detail = detailQuery.data
  const user = detail?.user
  const impact = detail?.impact
  const isSelf = user?.id === me.user.id
  const expectedConfirm = user ? (user.email ?? user.id) : ''
  const confirmMatches = user
    ? user.email
      ? deleteConfirm.trim().toLowerCase() === user.email.toLowerCase()
      : deleteConfirm.trim() === user.id
    : false

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <div className="text-sm">
        <Link to="/users" className="text-indigo-700 hover:text-indigo-900 hover:underline">
          ← Back to Users
        </Link>
      </div>

      <PageHeader
        title={user ? user.displayName || user.name : 'User account'}
        description={user?.email ?? user?.id ?? 'Inspect and manage user account details.'}
      />

      {notice && (
        <p role="status" className="text-sm text-blue-800">
          {notice}
        </p>
      )}

      <ErrorNotice error={detailQuery.error} />

      {detailQuery.isLoading && <p className="text-sm text-gray-500">Loading user...</p>}

      {user && impact && (
        <>
          <Section title="Account summary">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Status</dt>
                <dd className="mt-1">
                  <Pill tone={user.isActive ? 'green' : 'red'}>
                    {user.isActive ? 'Active' : 'Suspended'}
                  </Pill>
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Provider</dt>
                <dd className="mt-1">
                  <Pill tone="blue">{user.provider}</Pill>
                  {user.hasAdminIdentity && (
                    <span className="ml-2 text-xs text-gray-500">(Google admin identity linked)</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Email</dt>
                <dd className="mt-1 text-gray-900">{user.email ?? '— (guest)'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">User ID</dt>
                <dd className="mt-1 font-mono text-xs text-gray-700">{user.id}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Last login</dt>
                <dd className="mt-1 text-gray-700">{formatDate(user.lastLogin)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Created</dt>
                <dd className="mt-1 text-gray-700">{formatDate(user.createdAt)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Admin roles</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2">
                  {user.roles.length > 0 ? (
                    user.roles.map((role) => (
                      <Pill key={role} tone="purple">
                        {role}
                      </Pill>
                    ))
                  ) : (
                    <span className="text-xs text-gray-500">None</span>
                  )}
                  {canManage && (
                    <Link
                      to="/administrators"
                      className="text-xs font-medium text-indigo-700 hover:text-indigo-900 hover:underline"
                    >
                      Manage roles →
                    </Link>
                  )}
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Ownership and active sessions">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: 'Campaigns owned', value: impact.campaignsOwned },
                { label: 'Characters owned', value: impact.charactersOwned },
                { label: 'Hosted sessions', value: impact.hostedSessions },
                { label: 'Active VTT sessions', value: impact.activeVttSessions },
                { label: 'Active Admin sessions', value: impact.activeAdminSessions },
              ].map((item) => (
                <div key={item.label} className="rounded-md border border-gray-200 bg-gray-50 p-3">
                  <div className="text-2xl font-semibold text-gray-900">{item.value}</div>
                  <div className="text-xs text-gray-600">{item.label}</div>
                </div>
              ))}
            </div>
          </Section>

          {canManage && (
            <>
              <Section title="Edit profile">
                <form onSubmit={submitProfile} className="grid gap-3 sm:grid-cols-2">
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
                    <span className="block font-medium text-gray-700">Display name</span>
                    <input
                      className={inputClass}
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </label>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      className={buttonClass.primary}
                      disabled={!name.trim() || profileMutation.isPending}
                    >
                      {profileMutation.isPending ? 'Saving...' : 'Save profile'}
                    </button>
                  </div>
                </form>
                <div className="mt-2">
                  <ErrorNotice error={friendly(profileMutation.error)} />
                </div>
              </Section>

              <Section title="Access and sessions">
                <div className="flex flex-wrap items-center gap-3">
                  {user.isActive ? (
                    confirmSuspend ? (
                      <>
                        <button
                          type="button"
                          className={buttonClass.danger}
                          disabled={statusMutation.isPending}
                          onClick={() => statusMutation.mutate(false)}
                        >
                          {statusMutation.isPending ? 'Suspending...' : 'Confirm suspend'}
                        </button>
                        <button
                          type="button"
                          className={buttonClass.secondary}
                          onClick={() => setConfirmSuspend(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={buttonClass.danger}
                        disabled={isSelf}
                        onClick={() => {
                          setNotice(null)
                          setConfirmSuspend(true)
                        }}
                      >
                        Suspend account
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className={buttonClass.primary}
                      disabled={statusMutation.isPending}
                      onClick={() => {
                        setNotice(null)
                        statusMutation.mutate(true)
                      }}
                    >
                      {statusMutation.isPending ? 'Reactivating...' : 'Reactivate account'}
                    </button>
                  )}

                  <button
                    type="button"
                    className={buttonClass.secondary}
                    disabled={revokeMutation.isPending}
                    onClick={() => {
                      setNotice(null)
                      revokeMutation.mutate()
                    }}
                  >
                    {revokeMutation.isPending ? 'Signing out...' : 'Force sign-out'}
                  </button>
                </div>
                {isSelf && (
                  <p className="mt-2 text-xs text-gray-500">
                    You cannot suspend your own account while signed in to it.
                  </p>
                )}
                <div className="mt-2 space-y-1">
                  <ErrorNotice error={friendly(statusMutation.error)} />
                  <ErrorNotice error={friendly(revokeMutation.error)} />
                </div>
              </Section>

              {user.provider === 'local' && (
                <Section title="Reset local password">
                  {generatedPassword && (
                    <div
                      role="alert"
                      className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="font-semibold">New one-time temporary password</p>
                          <p className="text-xs text-amber-800">
                            Share this securely now. It will not be shown again.
                          </p>
                          <code className="inline-block rounded border border-amber-200 bg-white px-2 py-1 font-mono text-sm font-semibold text-gray-900">
                            {generatedPassword}
                          </code>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className={buttonClass.secondary}
                            onClick={() => void copyPassword()}
                          >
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
                  <form onSubmit={submitReset} className="flex flex-wrap items-end gap-3">
                    <label className="min-w-[260px] flex-1 space-y-1 text-sm">
                      <span className="block font-medium text-gray-700">
                        New password (leave blank to auto-generate)
                      </span>
                      <input
                        className={inputClass}
                        type="password"
                        minLength={8}
                        maxLength={128}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                    </label>
                    <button
                      type="submit"
                      className={buttonClass.secondary}
                      disabled={resetMutation.isPending}
                    >
                      {resetMutation.isPending ? 'Resetting...' : 'Reset password'}
                    </button>
                  </form>
                  <div className="mt-2">
                    <ErrorNotice error={friendly(resetMutation.error)} />
                  </div>
                </Section>
              )}

              <Section title="Danger zone: Permanently delete account">
                <p className="text-sm text-gray-700">
                  Permanently deleting this account will cascade-delete{' '}
                  <strong>{impact.campaignsOwned}</strong> campaigns,{' '}
                  <strong>{impact.charactersOwned}</strong> characters, and{' '}
                  <strong>{impact.hostedSessions}</strong> hosted sessions, and revoke{' '}
                  <strong>{impact.activeVttSessions}</strong> VTT and{' '}
                  <strong>{impact.activeAdminSessions}</strong> admin sessions. This cannot be undone.
                </p>
                {isSelf ? (
                  <p className="mt-2 text-xs text-gray-500">
                    You cannot delete your own account while signed in to it.
                  </p>
                ) : (
                  <form onSubmit={submitDelete} className="mt-3 flex flex-wrap items-end gap-3">
                    <label className="min-w-[260px] flex-1 space-y-1 text-sm">
                      <span className="block font-medium text-gray-700">
                        Type <code>{expectedConfirm}</code> to confirm deletion
                      </span>
                      <input
                        className={inputClass}
                        type="text"
                        value={deleteConfirm}
                        onChange={(e) => setDeleteConfirm(e.target.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      className={buttonClass.danger}
                      disabled={!confirmMatches || deleteMutation.isPending}
                    >
                      {deleteMutation.isPending ? 'Deleting...' : 'Permanently delete user'}
                    </button>
                  </form>
                )}
                <div className="mt-2">
                  <ErrorNotice error={friendly(deleteMutation.error)} />
                </div>
              </Section>
            </>
          )}
        </>
      )}
    </div>
  )
}
