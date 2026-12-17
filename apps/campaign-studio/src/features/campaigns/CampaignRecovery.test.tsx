import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { CampaignRecovery } from './CampaignRecovery';

afterEach(() => vi.unstubAllGlobals());

function makeBackup() {
  const copyId = crypto.randomUUID();
  const backup = {
    signature: 'a'.repeat(64),
    snapshot: {
      version: 1,
      copyId,
      campaign: {
        id: crypto.randomUUID(),
        name: 'Pier',
        mode: 'campaign',
        edition: '2014',
        description: null,
        mood: null,
      },
      objects: [],
      revisions: [],
      pins: [],
    },
  };

  return backup;
}
const file = (text: string) =>
  Object.assign(new File([text], 'studio.json', { type: 'application/json' }), {
    text: async () => text,
  });

async function setup() {
  const user = userEvent.setup();
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const onRestored = vi.fn().mockResolvedValue(undefined);
  render(
    <MemoryRouter>
      <CampaignRecovery
        campaignId={crypto.randomUUID()}
        onRestored={onRestored}
      />
    </MemoryRouter>,
  );
  await user.click(screen.getByText('Backup and recovery'));
  return { user, request, onRestored };
}

it('reports a stale revision and lets the owner refresh and restore in place', async () => {
  const { user, request, onRestored } = await setup();
  const id = crypto.randomUUID();
  const list = (currentRevision: number) =>
    Response.json({ objects: [{ id, title: 'Pier', currentRevision }] });
  request
    .mockResolvedValueOnce(list(1))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(list(2))
    .mockResolvedValueOnce(Response.json({}));
  for (const revision of [1, 2]) {
    await user.click(screen.getByText('View archive'));
    await user.click(await screen.findByText('Restore Pier'));
    if (revision === 1)
      expect(await screen.findByText(/record changed/)).toBeVisible();
  }
  expect(await screen.findByText('Restored Pier.')).toBeVisible();
  expect(onRestored).toHaveBeenCalledTimes(1);
  expect(JSON.parse(request.mock.calls[3][1].body)).toMatchObject({
    expectedRevision: 2,
  });
});
it('rejects malformed files and lets the owner retry the same export after a failed restore', async () => {
  const { user, request } = await setup();
  const input = screen.getByLabelText('Choose backup');
  await user.upload(input, file('{'));
  expect(await screen.findByText(/Unsupported or invalid/)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  const backup = makeBackup();
  const { copyId } = backup.snapshot;
  await user.upload(input, file(JSON.stringify(backup)));
  request
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ id: copyId }));
  const restore = await screen.findByText('Restore as separate copy');
  await user.click(restore);
  expect(
    await screen.findByText(/Sign in as the campaign owner/),
  ).toBeVisible();
  await user.click(restore);
  expect(
    await screen.findByRole('link', { name: 'Open restored campaign' }),
  ).toHaveAttribute('href', expect.stringContaining(copyId));
  expect(request.mock.calls[0][1].body).toEqual(request.mock.calls[1][1].body);
});

it('checks asset availability and cancels without restoring', async () => {
  const { user, request } = await setup();
  const backup = makeBackup();
  const snapshot = {
    ...backup.snapshot,
    revisions: [
      {
        objectId: crypto.randomUUID(),
        revision: 1,
        schemaVersion: 1,
        data: {},
        dependencyManifest: [
          { target: 'asset', assetId: 'map' },
          { target: 'asset', assetId: 'portrait' },
        ],
      },
    ],
  };
  request
    .mockResolvedValueOnce(Response.json({ id: 'owner' }))
    .mockResolvedValueOnce(Response.json({ assets: [{ id: 'map' }] }));
  await user.upload(
    screen.getByLabelText('Choose backup'),
    file(JSON.stringify({ ...backup, snapshot })),
  );
  expect(
    await screen.findByText(/portrait.*Missing from your library/),
  ).toBeVisible();
  expect(screen.getByText(/map.*In asset library/)).toBeVisible();
  await user.click(screen.getByText('Cancel restore'));
  expect(screen.queryByText('Restore as separate copy')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});
it('handles export errors before offering the owner a signed download', async () => {
  const { user, request } = await setup();
  const download = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  const create = vi.fn(() => 'blob:backup');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    },
  );
  request
    .mockResolvedValueOnce(
      Response.json(
        { error: 'Backup signing is unavailable.' },
        { status: 400 },
      ),
    )
    .mockResolvedValueOnce(Response.json(makeBackup()));
  const button = screen.getByText('Download backup');
  await user.click(button);
  expect(
    await screen.findByText('Backup signing is unavailable.'),
  ).toBeVisible();
  expect(download).not.toHaveBeenCalled();
  await user.click(button);
  expect(await screen.findByText(/Backup downloaded/)).toBeVisible();
  expect(download).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith(expect.any(Blob));
});

it('refuses oversized files, failed uploads and unverified copy IDs', async () => {
  const { user, request } = await setup();
  const input = screen.getByLabelText('Choose backup');
  const oversized = file('{}');
  Object.defineProperty(oversized, 'size', { value: 9 * 1024 * 1024 + 1 });
  await user.upload(input, oversized);
  expect(await screen.findByText('Backup exceeds 9 MiB.')).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  await user.upload(input, file(JSON.stringify(makeBackup())));
  const restore = await screen.findByText('Restore as separate copy');
  request
    .mockResolvedValueOnce(new Response(null, { status: 413 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ id: crypto.randomUUID() }));
  for (const message of [
    /server upload limit/,
    /Check the connection/,
    /Unable to verify restored copy/,
  ]) {
    await user.click(restore);
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  }
});
