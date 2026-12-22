import { useState } from 'react';
import { Link } from 'react-router-dom';
import { signedStudioBackupSchema } from '@nexus/game-contracts';
import { z } from 'zod';

import { ensureSession } from '@/services/campaign-prep-api';

const archivedEntry = z.object({
  id: z.string().uuid(),
  title: z.string(),
  currentRevision: z.number().int().positive(),
});
type ArchivedEntry = z.infer<typeof archivedEntry>;

export function CampaignRecovery({
  campaignId,
  onRestored,
}: {
  campaignId: string;
  onRestored: () => Promise<unknown>;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState<ArchivedEntry[]>([]);
  const [available, setAvailable] = useState<Set<string>>();
  const [copy, setCopy] = useState('');
  const [backup, setBackup] =
    useState<ReturnType<typeof signedStudioBackupSchema.parse>>();
  const base = '/api/campaigns/' + campaignId + '/prep';
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Recovery failed. Retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function request(path: string, body?: unknown) {
    const response = await fetch(
      base + path,
      body === undefined
        ? { cache: 'no-store', credentials: 'include' }
        : {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
    );
    if (!response.ok) {
      if (response.status === 409)
        throw new Error(
          'This record changed. View archive again before restoring.',
        );
      if (response.status === 401 || response.status === 403)
        throw new Error('Sign in as the campaign owner to continue.');
      if (response.status === 413)
        throw new Error('Backup exceeds the server upload limit.');
      if (
        response.status === 400 &&
        (path === '/backup' || path === '/restore-copy')
      ) {
        const data: unknown = await response.json().catch(() => null);
        if (
          data &&
          typeof data === 'object' &&
          'error' in data &&
          typeof data.error === 'string'
        )
          throw new Error(data.error);
      }
      throw new Error(
        'Request failed. Check the connection and retry the same operation.',
      );
    }
    return response;
  }
  async function download() {
    const signed = signedStudioBackupSchema.parse(
      await (await request('/backup')).json(),
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(signed)], { type: 'application/json' }),
    );
    link.download = 'studio-' + campaignId + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setMessage('Backup downloaded. Keep private notes secure.');
  }
  async function list() {
    const data: unknown = await (
      await request('/objects?status=archived')
    ).json();
    const parsed = z
      .object({ objects: z.array(archivedEntry) })
      .safeParse(data);
    if (!parsed.success) throw new Error('Invalid archive response.');
    const entries = parsed.data.objects;
    setArchive(entries);
    setMessage(
      entries.length ? 'Choose an entry to restore.' : 'Archive is empty.',
    );
  }
  async function restore() {
    if (!backup) return;
    const data: unknown = await (await request('/restore-copy', backup)).json();
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      data.id !== backup.snapshot.copyId
    )
      throw new Error('Unable to verify restored copy.');
    setCopy(backup.snapshot.copyId);
    setBackup(undefined);
    setMessage('Copy available. Verify external assets before publishing.');
  }
  const assets = new Set(
    backup?.snapshot.revisions.flatMap((row) =>
      row.dependencyManifest.flatMap((ref) =>
        ref.target === 'asset' ? [ref.assetId] : [],
      ),
    ),
  );
  return (
    <details>
      <summary>Backup and recovery</summary>
      <p>
        Unencrypted file. Includes private prep, revisions and your pins. Files,
        members and live state are excluded. Restore on this installation with
        the same owner and signing key. One copy per export.
      </p>
      <fieldset disabled={busy}>
        <button type="button" onClick={() => void run(download)}>
          Download backup
        </button>
        <label>
          Choose backup
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              setBackup(undefined);
              setCopy('');
              if (file)
                void run(async () => {
                  if (file.size > 9 * 1024 * 1024)
                    throw new Error('Backup exceeds 9 MiB.');
                  const parsed = signedStudioBackupSchema.safeParse(
                    await file
                      .text()
                      .then((text): unknown => JSON.parse(text))
                      .catch(() => null),
                  );
                  if (!parsed.success)
                    throw new Error('Unsupported or invalid backup.');
                  setBackup(parsed.data);
                  setAvailable(undefined);
                  if (
                    !parsed.data.snapshot.revisions.some((row) =>
                      row.dependencyManifest.some(
                        (ref) => ref.target === 'asset',
                      ),
                    )
                  )
                    return;
                  const profile = await ensureSession();
                  const listing = await fetch(
                    '/api/user/' + encodeURIComponent(profile.id) + '/assets',
                    { cache: 'no-store', credentials: 'include' },
                  );
                  if (!listing.ok)
                    throw new Error(
                      'Asset service unavailable. Check external files before playing.',
                    );
                  const data: unknown = await listing.json();
                  if (
                    data &&
                    typeof data === 'object' &&
                    'assets' in data &&
                    Array.isArray(data.assets)
                  ) {
                    const ids = new Set<string>();
                    for (const item of data.assets)
                      if (item && typeof item.id === 'string') ids.add(item.id);
                    setAvailable(ids);
                  }
                });
            }}
          />
        </label>
        {backup && (
          <div>
            <p>
              {backup.snapshot.campaign.name} · {backup.snapshot.objects.length}{' '}
              records. Verify {assets.size} external assets before play.
            </p>
            <ul>
              {[...assets].map((id) => (
                <li key={id}>
                  {id} ·{' '}
                  {available
                    ? available.has(id)
                      ? 'In asset library'
                      : 'Missing from your library. Relink or upload the file before publishing.'
                    : 'Availability unknown'}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => void run(restore)}>
              Restore as separate copy
            </button>
            <button type="button" onClick={() => setBackup(undefined)}>
              Cancel restore
            </button>
          </div>
        )}
        {copy && (
          <Link to={'/campaigns/' + encodeURIComponent(copy) + '/overview'}>
            Open restored campaign
          </Link>
        )}
        <button type="button" onClick={() => void run(list)}>
          View archive
        </button>
        {archive.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() =>
              void run(async () => {
                await request(
                  '/objects/' + encodeURIComponent(entry.id) + '/restore',
                  {
                    expectedRevision: entry.currentRevision,
                    requestId: crypto.randomUUID(),
                  },
                );
                setArchive((current) =>
                  current.filter((row) => row.id !== entry.id),
                );
                await onRestored();
                setMessage('Restored ' + entry.title + '.');
              })
            }
          >
            Restore {entry.title}
          </button>
        ))}
      </fieldset>
      <p role="status">{busy ? 'Working…' : message}</p>
    </details>
  );
}
