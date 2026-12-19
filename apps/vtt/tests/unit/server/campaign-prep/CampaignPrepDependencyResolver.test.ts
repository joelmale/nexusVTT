import type { CampaignObjectRef } from '@nexus/game-contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CampaignPrepDependencyResolver } from '../../../../server/campaign-prep/CampaignPrepDependencyResolver.js';

const context = {
  campaignId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  principalId: '11111111-1111-4111-8111-111111111111',
};

const campaignObjectRef: CampaignObjectRef = {
  target: 'campaign-object',
  campaignId: context.campaignId,
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  revision: 2,
};

function createDependencies() {
  return {
    campaignPrep: {
      getObject: vi.fn(),
      getRevision: vi.fn(),
    },
    campaigns: {
      listCampaignMembers: vi.fn().mockResolvedValue([]),
    },
    documentClient: {
      getDocument: vi.fn(),
    },
    getAssetManifest: vi.fn(),
    libraryObjects: {
      getObjectById: vi.fn(),
      getRevision: vi.fn(),
    },
    rulesCatalog: {
      fetchEntities: vi.fn(),
      fetchManifest: vi.fn(),
    },
    userAssetCatalog: {
      resolveAsset: vi.fn(),
    },
  };
}

describe('CampaignPrepDependencyResolver', () => {
  let dependencies: ReturnType<typeof createDependencies>;
  let resolver: CampaignPrepDependencyResolver;

  beforeEach(() => {
    dependencies = createDependencies();
    resolver = new CampaignPrepDependencyResolver(dependencies);
  });

  it('resolves an exact campaign entry revision', async () => {
    dependencies.campaignPrep.getObject.mockResolvedValue({
      kind: 'note',
      status: 'draft',
    });
    dependencies.campaignPrep.getRevision.mockResolvedValue({ revision: 2 });

    await expect(resolver.resolve(campaignObjectRef, context)).resolves.toEqual({
      status: 'available',
      objectType: 'campaign-entry',
    });
    expect(dependencies.campaignPrep.getRevision).toHaveBeenCalledWith(
      campaignObjectRef.id,
      2,
    );
  });

  it('resolves a campaign-map object revision', async () => {
    dependencies.campaignPrep.getObject.mockResolvedValue({
      kind: 'campaign-map',
      status: 'draft',
    });
    dependencies.campaignPrep.getRevision.mockResolvedValue({ revision: 2 });

    await expect(resolver.resolve(campaignObjectRef, context)).resolves.toEqual({
      status: 'available',
      objectType: 'campaign-map',
    });
  });

  it('resolves library: prefixed assets directly', async () => {
    const reference: CampaignObjectRef = {
      target: 'asset',
      assetId: 'library:dungeon-crossroads',
    };
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'asset',
    });
  });

  it('resolves the VTT bundled battle maps without a manifest lookup', async () => {
    for (const assetId of ['default-map-1', 'default-map-289']) {
      await expect(
        resolver.resolve({ target: 'asset', assetId }, context),
      ).resolves.toEqual({ status: 'available', objectType: 'asset' });
    }
  });

  it('does not treat look-alike ids as bundled maps', async () => {
    for (const assetId of [
      'default-map-',
      'default-map-x',
      'default-map-1-extra',
      'my-default-map-1',
      'custom-map-1696000000000',
    ]) {
      const result = await resolver.resolve(
        { target: 'asset', assetId },
        context,
      );
      expect(result.status).not.toBe('available');
    }
  });

  it('rejects archived or missing campaign object revisions', async () => {
    dependencies.campaignPrep.getObject.mockResolvedValue({
      kind: 'note',
      status: 'archived',
    });
    await expect(resolver.resolve(campaignObjectRef, context)).resolves.toEqual({
      status: 'missing',
    });

    dependencies.campaignPrep.getObject.mockResolvedValue({
      kind: 'scene-template',
      status: 'draft',
    });
    dependencies.campaignPrep.getRevision.mockResolvedValue(null);
    await expect(resolver.resolve(campaignObjectRef, context)).resolves.toEqual({
      status: 'missing',
    });
  });

  it('requires definition ownership or campaign scope and an exact revision', async () => {
    const reference: CampaignObjectRef = {
      target: 'definition',
      ref: {
        kind: 'encounter',
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        revision: 5,
      },
    };
    dependencies.libraryObjects.getObjectById.mockResolvedValue({
      campaignId: null,
      isArchived: false,
      kind: 'encounter',
      ownerId: 'someone-else',
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'forbidden',
    });

    dependencies.libraryObjects.getObjectById.mockResolvedValue({
      campaignId: context.campaignId,
      isArchived: false,
      kind: 'encounter',
      ownerId: 'someone-else',
    });
    dependencies.libraryObjects.getRevision.mockResolvedValue({ revision: 5 });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'definition',
    });
  });

  it('resolves bundled assets and reports an unloaded manifest', async () => {
    const reference: CampaignObjectRef = {
      target: 'asset',
      assetId: 'glass-harbor-map',
    };
    dependencies.getAssetManifest.mockReturnValue(null);
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'unavailable',
    });

    dependencies.getAssetManifest.mockReturnValue({
      assets: [{ id: reference.assetId }],
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'asset',
    });

    dependencies.getAssetManifest.mockReturnValue({ assets: [] });
    dependencies.userAssetCatalog.resolveAsset.mockResolvedValue('missing');
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'missing',
    });

    dependencies.userAssetCatalog.resolveAsset.mockResolvedValue('available');
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'asset',
    });

    dependencies.userAssetCatalog.resolveAsset.mockImplementation(
      async (uid: string) => (uid === 'co-dm-user' ? 'available' : 'missing'),
    );
    dependencies.campaigns.listCampaignMembers.mockResolvedValueOnce([
      { userId: context.principalId, role: 'owner' },
      { userId: 'co-dm-user', role: 'co-dm' },
    ]);
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'asset',
    });
  });

  it('resolves a live rules entity at or beyond its pinned catalog version', async () => {
    const reference: CampaignObjectRef = {
      target: 'rules-entity',
      entityType: 'monster',
      ruleset: '2024',
      slug: 'bandit',
      catalogVersion: 3,
    };
    dependencies.rulesCatalog.fetchEntities.mockResolvedValue({
      status: 200,
      etag: 'W/"4"',
      body: {
        catalogVersion: 4,
        entities: [
          { entityType: 'monster', ruleset: '2024', slug: 'bandit' },
        ],
        removed: [],
        since: 0,
        skipped: [],
      },
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'rules-entity',
    });

    dependencies.rulesCatalog.fetchEntities.mockRejectedValue(
      new Error('offline'),
    );
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'unavailable',
    });

    resolver = new CampaignPrepDependencyResolver({
      ...dependencies,
      rulesCatalog: null,
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'unavailable',
    });
  });

  it('enforces document visibility without exposing document metadata', async () => {
    const reference: CampaignObjectRef = {
      target: 'document',
      documentId: 'doc-glass-harbor',
    };
    dependencies.documentClient.getDocument.mockResolvedValue({
      campaigns: [],
      isPublic: false,
      uploadedBy: 'someone-else',
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'forbidden',
    });

    dependencies.documentClient.getDocument.mockResolvedValue({
      campaigns: [context.campaignId],
      isPublic: false,
      uploadedBy: 'someone-else',
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'available',
      objectType: 'document',
    });

    resolver = new CampaignPrepDependencyResolver({
      ...dependencies,
      documentClient: null,
    });
    await expect(resolver.resolve(reference, context)).resolves.toEqual({
      status: 'unavailable',
    });
  });

  it.each(['secret', 'inbox-note', 'custom-creature'] as const)(
    'classifies %s campaign objects as campaign-entry (CSA-62)',
    async (kind) => {
      const objectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const reference: CampaignObjectRef = {
        target: 'campaign-object',
        campaignId: context.campaignId,
        id: objectId,
        revision: 1,
      };
      dependencies.campaignPrep.getObject.mockResolvedValue({
        id: objectId,
        campaignId: context.campaignId,
        kind,
        status: 'draft',
        currentRevision: 1,
      });
      dependencies.campaignPrep.getRevision.mockResolvedValue({
        objectId,
        revision: 1,
        data: {},
      });

      await expect(resolver.resolve(reference, context)).resolves.toEqual({
        status: 'available',
        objectType: 'campaign-entry',
      });
    },
  );
});
