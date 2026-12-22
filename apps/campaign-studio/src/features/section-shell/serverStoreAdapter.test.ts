import { describe, expect, it, vi } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import type { SeedResult, ServerBundleStore } from '@/services/campaign-bundle-api';

import { loadServerBundleBackend } from './serverStoreAdapter';
import { TEST_CAMPAIGN } from './testUtils';

function createMockStore(): {
  store: ServerBundleStore;
  latestBundle: ReturnType<ServerBundleStore['getLatestBundle']>;
} {
  const initialBundle = getFixtureBundle('ashes-of-veyra')!;
  const latestBundle = {
    ...initialBundle,
    campaignTitle: 'Latest Revision Title',
  };

  const store: ServerBundleStore = {
    load: vi.fn().mockResolvedValue(initialBundle),
    getBundle: vi.fn(() => latestBundle),
    getLatestBundle: vi.fn(() => latestBundle),
    getSessionRevisions: vi.fn((sessionId: string) =>
      sessionId === 'session-1'
        ? { sessionRevision: 3, planRevision: 2, planId: 'plan-1' }
        : {},
    ),
    updateItem: vi.fn().mockResolvedValue({ ok: true }),
    addItem: vi.fn().mockResolvedValue({ ok: true, id: 'created-1' }),
    removeItem: vi.fn().mockResolvedValue({ ok: true }),
    restoreItem: vi.fn().mockResolvedValue({ ok: true }),
    getBacklinks: vi.fn().mockResolvedValue([]),
    reorderNotes: vi.fn().mockResolvedValue({ ok: true }),
    togglePin: vi.fn().mockResolvedValue({ ok: true, pinned: true }),
  };

  return { store, latestBundle };
}

describe('serverStoreAdapter', () => {
  it('forwards getLatestBundle, getSessionRevisions, and mutations to the server bundle store', async () => {
    vi.resetModules();
    const { store, latestBundle } = createMockStore();
    const seedResult: SeedResult = {
      campaignId: 'seeded-id',
      created: [],
      failed: [],
    };
    const createServerBundleStore = vi.fn(() => store);
    const seedFromFixture = vi.fn().mockResolvedValue(seedResult);
    const describeSeedResult = vi.fn(() => []);

    vi.doMock('@/services/campaign-bundle-api', () => ({
      createServerBundleStore,
      seedFromFixture,
      describeSeedResult,
    }));

    const { loadServerBundleBackend: loadAdapter } = await import(
      './serverStoreAdapter'
    );
    const backend = await loadAdapter();
    const controller = backend.createServerBundleStore(TEST_CAMPAIGN);

    expect(createServerBundleStore).toHaveBeenCalledWith(TEST_CAMPAIGN);
    expect(controller.getLatestBundle?.()).toBe(latestBundle);
    expect(store.getLatestBundle).toHaveBeenCalledTimes(1);

    expect(controller.getSessionRevisions?.('session-1')).toEqual({
      sessionRevision: 3,
      planRevision: 2,
      planId: 'plan-1',
    });
    expect(store.getSessionRevisions).toHaveBeenCalledWith('session-1');

    await controller.load();
    await expect(
      controller.updateItem('session', 'session-1', { notes: 'Updated' }),
    ).resolves.toEqual({ ok: true, bundle: latestBundle });
    await expect(controller.addItem('note', { title: 'Note' })).resolves.toEqual(
      { ok: true, id: 'created-1', bundle: latestBundle },
    );
    await expect(controller.removeItem?.('note', 'note-1')).resolves.toEqual({
      ok: true,
      bundle: latestBundle,
    });
    await expect(controller.restoreItem?.('note', 'note-1')).resolves.toEqual({
      ok: true,
      bundle: latestBundle,
    });
    await expect(controller.getBacklinks?.('note-1')).resolves.toEqual([]);
    await expect(controller.reorderNotes?.(['note-1'])).resolves.toEqual({
      ok: true,
      bundle: latestBundle,
    });
    await expect(controller.togglePin?.('note-1')).resolves.toEqual({
      ok: true,
      pinned: true,
      bundle: latestBundle,
    });

    await expect(backend.seedFromFixture('ashes-of-veyra')).resolves.toBe(
      'seeded-id',
    );
    vi.doUnmock('@/services/campaign-bundle-api');
  });

  it('returns seed outcome notes when seedFromFixture reports warnings', async () => {
    vi.resetModules();
    const { store } = createMockStore();
    const seedResult: SeedResult = {
      campaignId: 'seeded-with-warnings',
      created: [],
      failed: [{ title: 'Map A', kind: 'campaign-map', reason: 'quota' }],
    };

    vi.doMock('@/services/campaign-bundle-api', () => ({
      createServerBundleStore: vi.fn(() => store),
      seedFromFixture: vi.fn().mockResolvedValue(seedResult),
      describeSeedResult: vi.fn(() => ['1 object could not be copied.']),
    }));

    const { loadServerBundleBackend: loadAdapter } = await import(
      './serverStoreAdapter'
    );
    const backend = await loadAdapter();

    await expect(backend.seedFromFixture('ashes-of-veyra')).resolves.toEqual({
      campaignId: 'seeded-with-warnings',
      notes: ['1 object could not be copied.'],
      failedCount: 1,
    });
    vi.doUnmock('@/services/campaign-bundle-api');
  });

  it('exposes getLatestBundle and getSessionRevisions on the unmocked backend', async () => {
    const backend = await loadServerBundleBackend();
    const controller = backend.createServerBundleStore(TEST_CAMPAIGN);
    expect(typeof controller.getLatestBundle).toBe('function');
    expect(typeof controller.getSessionRevisions).toBe('function');
  });
});
