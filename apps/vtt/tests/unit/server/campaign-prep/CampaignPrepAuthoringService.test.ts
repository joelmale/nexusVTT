import { describe, expect, it, vi } from 'vitest';

import {
  CampaignPrepAuthoringError,
  CampaignPrepAuthoringService,
} from '../../../../server/campaign-prep/CampaignPrepAuthoringService.js';
import { CampaignPrepRevisionConflictError } from '../../../../server/repositories/CampaignPrepRepository.js';

const IDS = {
  campaign: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  map: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  note: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  plan: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  scene: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
};
const PRINCIPAL_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const timestamp = '2026-09-25T12:00:00.000Z';

function note(revision = 1) {
  return {
    id: IDS.note,
    campaignId: IDS.campaign,
    schemaVersion: 1,
    revision,
    kind: 'note',
    title: "Harbormaster's Warning",
    visibility: 'dm-only',
    content: { format: 'lexical', schemaVersion: 1, value: {} },
    links: [
      {
        target: 'campaign-object',
        campaignId: IDS.campaign,
        id: IDS.scene,
        revision: 1,
      },
      {
        target: 'campaign-object',
        campaignId: IDS.campaign,
        id: IDS.scene,
        revision: 1,
      },
    ],
    tags: ['glass-harbor'],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function sessionPlan(status: 'draft' | 'ready' = 'draft') {
  return {
    id: IDS.plan,
    campaignId: IDS.campaign,
    schemaVersion: 1,
    revision: 1,
    title: 'Session 12 - The Glass Harbor',
    status,
    steps: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        type: 'activate-scene',
        title: 'Open the docks',
        estimatedMinutes: 5,
        visibility: 'players',
        sceneTemplateRef: {
          target: 'campaign-object',
          campaignId: IDS.campaign,
          id: IDS.scene,
          revision: 1,
        },
      },
    ],
    dependencies: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function campaignMap(revision = 1) {
  return {
    id: IDS.map,
    campaignId: IDS.campaign,
    schemaVersion: 1,
    revision,
    title: 'Sword Coast Map',
    description: 'Regional overview',
    imageAssetRef: {
      target: 'asset' as const,
      assetId: 'library:sword-coast-regional',
    },
    dimensions: { width: 1920, height: 1080 },
    layers: [
      { id: 'layer-1', label: 'Landmarks', visibleByDefault: true, order: 0 },
    ],
    pins: [
      {
        id: 'pin-1',
        label: 'Harbor Docks',
        x: 0.25,
        y: 0.5,
        icon: 'anchor',
        visibility: 'players' as const,
        layerIds: ['layer-1'],
        linkedObjectRefs: [
          {
            target: 'campaign-object' as const,
            campaignId: IDS.campaign,
            id: IDS.scene,
            revision: 1,
          },
        ],
      },
    ],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function repository() {
  return {
    addRevision: vi.fn(),
    createObject: vi.fn(),
    getObject: vi.fn(),
    setObjectStatus: vi.fn(),
  };
}

describe('CampaignPrepAuthoringService', () => {
  it('creates a validated entry and deduplicates its links', async () => {
    const repo = repository();
    repo.createObject.mockResolvedValue({
      object: { id: IDS.note },
      revision: { objectId: IDS.note, revision: 1 },
    });
    const service = new CampaignPrepAuthoringService(repo);

    const result = await service.create({
      campaignId: IDS.campaign,
      kind: 'note',
      data: note(),
      principalId: PRINCIPAL_ID,
      requestId: REQUEST_ID,
    });

    expect('title' in result.data && result.data.title).toBe(
      "Harbormaster's Warning",
    );
    expect(repo.createObject).toHaveBeenCalledWith(
      expect.objectContaining({
        id: IDS.note,
        campaignId: IDS.campaign,
        kind: 'note',
        status: 'draft',
      }),
      expect.objectContaining({
        revision: 1,
        dependencies: [expect.objectContaining({ id: IDS.scene })],
      }),
    );
  });

  it.each([
    'session',
    'act',
    'encounter',
    'party-member',
    'homebrew-monster',
    'item',
  ] as const)('creates a %s as a validated campaign entry', async (kind) => {
    const repo = repository();
    repo.createObject.mockResolvedValue({ object: {}, revision: {} });
    const service = new CampaignPrepAuthoringService(repo);

    await service.create({
      campaignId: IDS.campaign,
      kind,
      data: { ...note(), kind, title: `A ${kind}` },
      principalId: PRINCIPAL_ID,
      requestId: REQUEST_ID,
    });

    expect(repo.createObject).toHaveBeenCalledWith(
      expect.objectContaining({ kind, title: `A ${kind}` }),
      expect.objectContaining({ revision: 1 }),
    );
  });

  it('validates encounter nexusStudio.fields when present and accepts 2014 difficulty labels (CSA-62)', async () => {
    const repo = repository();
    repo.createObject.mockResolvedValue({ object: {}, revision: {} });
    const service = new CampaignPrepAuthoringService(repo);
    const valid = {
      ...note(),
      kind: 'encounter' as const,
      title: 'Pier Ambush',
      content: {
        format: 'lexical' as const,
        schemaVersion: 1 as const,
        value: {
          root: { type: 'root', children: [] },
          nexusStudio: {
            v: 1,
            fields: {
              difficulty: 'easy',
              hpPolicy: 'roll-on-deploy',
              initiativePolicy: 'group',
              composition: [{ name: 'Goblin', count: 2, faction: 'hostile' }],
            },
          },
        },
      },
    };
    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'encounter',
        data: valid,
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).resolves.toBeDefined();

    const invalid = {
      ...valid,
      content: {
        ...valid.content,
        value: {
          ...valid.content.value,
          nexusStudio: {
            v: 1,
            fields: {
              hpPolicy: 'bogus-policy',
              composition: [{ name: 'Goblin', count: -1 }],
            },
          },
        },
      },
    };
    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'encounter',
        data: invalid,
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({
      code: 'invalid-payload',
      issues: expect.arrayContaining([
        expect.objectContaining({
          path: 'content.value.nexusStudio.fields.hpPolicy',
        }),
      ]),
    });
  });

  it('rejects a new-kind payload whose entry kind does not match', async () => {
    const service = new CampaignPrepAuthoringService(repository());
    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'session',
        data: { ...note(), kind: 'act' },
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'identity-mismatch' });
  });

  it('records step references before the draft manifest is complete', async () => {
    const repo = repository();
    repo.createObject.mockResolvedValue({ object: {}, revision: {} });
    const service = new CampaignPrepAuthoringService(repo);

    await service.create({
      campaignId: IDS.campaign,
      kind: 'session-plan',
      data: sessionPlan(),
      principalId: PRINCIPAL_ID,
      requestId: REQUEST_ID,
    });

    expect(repo.createObject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        dependencies: [expect.objectContaining({ id: IDS.scene })],
      }),
    );
  });

  it('rejects invalid, mismatched, published, and unsupported payloads', async () => {
    const service = new CampaignPrepAuthoringService(repository());

    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'note',
        data: { title: '' },
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'invalid-payload' });

    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'quest',
        data: note(),
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'identity-mismatch' });

    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'session-plan',
        data: sessionPlan('ready'),
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'published-payload' });

    await expect(
      service.create({
        campaignId: IDS.campaign,
        kind: 'campaign-map',
        data: {
          ...campaignMap(),
          pins: [{ ...campaignMap().pins[0], x: 1.5 }],
        },
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'invalid-payload' });
  });

  it('creates a validated campaign-map and extracts image and pin dependencies', async () => {
    const repo = repository();
    repo.createObject.mockResolvedValue({
      object: { id: IDS.map },
      revision: { objectId: IDS.map, revision: 1 },
    });
    const service = new CampaignPrepAuthoringService(repo);

    const result = await service.create({
      campaignId: IDS.campaign,
      kind: 'campaign-map',
      data: campaignMap(),
      principalId: PRINCIPAL_ID,
      requestId: REQUEST_ID,
    });

    expect('title' in result.data && result.data.title).toBe('Sword Coast Map');
    expect(repo.createObject).toHaveBeenCalledWith(
      expect.objectContaining({
        id: IDS.map,
        campaignId: IDS.campaign,
        kind: 'campaign-map',
        status: 'draft',
      }),
      expect.objectContaining({
        revision: 1,
        dependencies: [
          expect.objectContaining({
            target: 'asset',
            assetId: 'library:sword-coast-regional',
          }),
          expect.objectContaining({
            target: 'campaign-object',
            id: IDS.scene,
          }),
        ],
      }),
    );
  });

  it('rejects create identity drift from the route campaign', async () => {
    const service = new CampaignPrepAuthoringService(repository());
    await expect(
      service.create({
        campaignId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        kind: 'note',
        data: note(),
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toBeInstanceOf(CampaignPrepAuthoringError);
  });

  it('adds a draft revision using compare-and-swap', async () => {
    const repo = repository();
    repo.getObject.mockResolvedValue({
      id: IDS.note,
      campaignId: IDS.campaign,
      kind: 'note',
      currentRevision: 1,
    });
    repo.addRevision.mockResolvedValue({
      object: { id: IDS.note, currentRevision: 2 },
      revision: { objectId: IDS.note, revision: 2 },
    });
    const service = new CampaignPrepAuthoringService(repo);

    const result = await service.revise({
      campaignId: IDS.campaign,
      objectId: IDS.note,
      expectedRevision: 1,
      data: note(2),
      principalId: PRINCIPAL_ID,
      requestId: REQUEST_ID,
    });

    expect(result.object.currentRevision).toBe(2);
    expect(repo.addRevision).toHaveBeenCalledWith(
      IDS.campaign,
      IDS.note,
      1,
      expect.objectContaining({ revision: 2, status: 'draft' }),
    );
  });

  it('reports a missing object and rejects a stale revision before parsing', async () => {
    const repo = repository();
    const service = new CampaignPrepAuthoringService(repo);
    repo.getObject.mockResolvedValueOnce(null);
    await expect(
      service.revise({
        campaignId: IDS.campaign,
        objectId: IDS.note,
        expectedRevision: 1,
        data: note(2),
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toMatchObject({ code: 'not-found' });

    repo.getObject.mockResolvedValueOnce({ currentRevision: 2, kind: 'note' });
    await expect(
      service.revise({
        campaignId: IDS.campaign,
        objectId: IDS.note,
        expectedRevision: 1,
        data: note(2),
        principalId: PRINCIPAL_ID,
        requestId: REQUEST_ID,
      }),
    ).rejects.toBeInstanceOf(CampaignPrepRevisionConflictError);
  });

  describe('archive and restore', () => {
    const request = {
      campaignId: IDS.campaign,
      objectId: IDS.note,
      expectedRevision: 2,
    };

    it('archives at the expected revision and restores as draft', async () => {
      const repo = repository();
      repo.getObject.mockResolvedValue({ id: IDS.note, currentRevision: 2 });
      repo.setObjectStatus.mockImplementation(
        async (_c, _o, _r, status: string) => ({ id: IDS.note, status }),
      );
      const service = new CampaignPrepAuthoringService(repo);

      await expect(service.archive(request)).resolves.toEqual({
        object: { id: IDS.note, status: 'archived' },
      });
      await expect(service.restore(request)).resolves.toEqual({
        object: { id: IDS.note, status: 'draft' },
      });
      await expect(service.retire(request)).resolves.toEqual({
        object: { id: IDS.note, status: 'retired' },
      });
      await expect(
        service.retireObject(IDS.campaign, IDS.note, PRINCIPAL_ID),
      ).resolves.toEqual({
        object: { id: IDS.note, status: 'retired' },
      });
      await expect(
        service.retireObject(IDS.campaign, IDS.note, PRINCIPAL_ID, 2),
      ).resolves.toEqual({
        object: { id: IDS.note, status: 'retired' },
      });
      expect(repo.setObjectStatus).toHaveBeenNthCalledWith(
        1,
        IDS.campaign,
        IDS.note,
        2,
        'archived',
      );
      expect(repo.setObjectStatus).toHaveBeenNthCalledWith(
        3,
        IDS.campaign,
        IDS.note,
        2,
        'retired',
      );

      repo.getObject.mockResolvedValueOnce(null);
      await expect(
        service.retireObject(IDS.campaign, IDS.note, PRINCIPAL_ID),
      ).rejects.toMatchObject({
        code: 'not-found',
      });
    });

    it('rejects missing objects and stale revisions', async () => {
      const repo = repository();
      const service = new CampaignPrepAuthoringService(repo);

      repo.getObject.mockResolvedValue(null);
      await expect(service.archive(request)).rejects.toMatchObject({
        code: 'not-found',
      });

      repo.getObject.mockResolvedValue({ id: IDS.note, currentRevision: 5 });
      await expect(service.archive(request)).rejects.toBeInstanceOf(
        CampaignPrepRevisionConflictError,
      );

      repo.getObject.mockResolvedValue({ id: IDS.note, currentRevision: 2 });
      repo.setObjectStatus.mockResolvedValue(null);
      await expect(service.restore(request)).rejects.toBeInstanceOf(
        CampaignPrepRevisionConflictError,
      );
      expect(repo.setObjectStatus).toHaveBeenCalledTimes(1);
    });
  });
});
