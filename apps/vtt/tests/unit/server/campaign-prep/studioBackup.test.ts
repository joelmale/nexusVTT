import { randomUUID } from 'node:crypto';
import { afterEach, describe, it, vi, expect } from 'vitest';
import {
  signBackup,
  verifyBackup,
  prepareCopy,
} from '../../../../server/campaign-prep/studioBackup.js';

describe('Studio backup', () => {
  afterEach(() => vi.unstubAllEnvs());
  function fixture() {
    vi.stubEnv('SESSION_SECRET', randomUUID());
    const id = randomUUID();
    const campaignId = randomUUID();
    const data = {
      id,
      campaignId,
      revision: 1,
      schemaVersion: 1,
      kind: 'npc',
      title: 'Mira',
      visibility: 'dm-only',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      content: {
        format: 'lexical',
        schemaVersion: 1,
        value: { text: '@[Mira](ref:' + id + ')' },
      },
    };
    return signBackup(
      {
        version: 1,
        copyId: randomUUID(),
        campaign: {
          id: campaignId,
          name: 'Harbor',
          description: null,
          mode: 'campaign',
          edition: '2024',
          mood: null,
        },
        objects: [
          {
            id,
            title: 'Mira',
            kind: 'npc',
            currentRevision: 1,
            status: 'archived',
          },
        ],
        pins: [id],
        revisions: [
          {
            objectId: id,
            revision: 1,
            schemaVersion: 1,
            data,
            dependencyManifest: [
              { target: 'campaign-object', id, campaignId, revision: 1 },
            ],
          },
        ],
      },
      'owner',
    );
  }
  it('remaps revisions, mentions, links and pins without changing the source', () => {
    const signed = fixture();
    const snapshot = verifyBackup(JSON.parse(JSON.stringify(signed)), 'owner');
    const result = prepareCopy(snapshot);
    const id = result.objects[0].id;
    expect(result.objects[0].status).toBe('archived');
    expect(result.pins).toEqual([id]);
    expect(id).not.toBe(snapshot.pins[0]);
    expect(result.revisions[0].data).toMatchObject({
      id,
      campaignId: snapshot.copyId,
      visibility: 'dm-only',
      content: { value: { text: '@[Mira](ref:' + id + ')' } },
    });
    expect(result.revisions[0].dependencyManifest[0]).toMatchObject({
      id,
      campaignId: snapshot.copyId,
    });
  });
  it('rejects other owners, modified files, unknown versions and missing revisions', () => {
    const signed = fixture();
    expect(() => verifyBackup(signed, 'other')).toThrow();
    expect(() =>
      verifyBackup(
        { ...signed, snapshot: { ...signed.snapshot, version: 2 } },
        'owner',
      ),
    ).toThrow();
    signed.snapshot.campaign.name = 'Changed';
    expect(() => verifyBackup(signed, 'owner')).toThrow();
    expect(() => prepareCopy({ ...signed.snapshot, revisions: [] })).toThrow();
  });
});
