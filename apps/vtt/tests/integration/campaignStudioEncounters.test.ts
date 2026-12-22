import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CampaignPrepAuthoringService } from '../../server/campaign-prep/CampaignPrepAuthoringService.js';
import { EncounterMaterializer } from '../../server/campaign-prep/EncounterMaterializer.js';
import {
  createDatabaseService,
  type DatabaseService,
} from '../../server/database.js';
import { runStartupMigrations } from '../../server/startupMigrations.js';
import { assertTestDatabase } from './assertTestDatabase.js';

const shouldSkip = !process.env.DATABASE_URL;
const describeIntegration = shouldSkip ? describe.skip : describe;

const TIMESTAMP = '2026-10-01T12:00:00.000Z';

const GOBLIN = {
  key: 'srd:goblin',
  name: 'Goblin',
  cr: '1/4',
  ac: 15,
  hp: 7,
  speed: 30,
  abilities: [8, 14, 10, 10, 8, 8],
};

const ASH_HOUND = {
  key: 'srd:ash-hound',
  name: 'Ash Hound',
  cr: '1/2',
  ac: 13,
  hp: 18,
  speed: 40,
  abilities: [13, 15, 12, 6, 12, 7],
};

describeIntegration(
  'Campaign Studio kinds, mentions and encounters (Postgres)',
  () => {
    let pool: Pool;
    let db: DatabaseService;
    let authoring: CampaignPrepAuthoringService;
    let materializer: EncounterMaterializer;
    let userId: string;
    let campaignId: string;

    const entry = (
      kind: string,
      title: string,
      fields: Record<string, unknown> = {},
      links: unknown[] = [],
      id: string = randomUUID(),
    ) => ({
      id,
      campaignId,
      schemaVersion: 1,
      revision: 1,
      kind,
      title,
      visibility: 'dm-only',
      content: {
        format: 'lexical',
        schemaVersion: 1,
        value: { nexusStudio: { v: 1, fields } },
      },
      links,
      tags: [],
      createdAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
    });

    const create = (kind: string, data: ReturnType<typeof entry>) =>
      authoring.create({
        campaignId,
        kind: kind as never,
        data,
        principalId: userId,
        requestId: randomUUID(),
      });

    beforeAll(async () => {
      assertTestDatabase();
      const connectionString = process.env.DATABASE_URL!;
      pool = new Pool({ connectionString });
      db = createDatabaseService({ connectionString });
      await db.initialize();
      await runStartupMigrations(pool);
      authoring = new CampaignPrepAuthoringService(db.campaignPrep);
      materializer = new EncounterMaterializer({
        campaignPrep: db.campaignPrep,
        libraryObjects: db.libraryObjects,
      });

      const user = await db.users.createLocalUser(
        `kinds-dm-${Date.now()}@nexusvtt.test`,
        'SafePassword123!',
        'Kinds Test DM',
      );
      userId = user.id;
      campaignId = (
        await db.createCampaign(userId, 'Kinds campaign', 'integration')
      ).id;
    });

    afterAll(async () => {
      if (pool && db) {
        await db.close();
        await pool.end();
      }
    });

    it('accepts every new object kind after the startup migrations run', async () => {
      for (const kind of [
        'session',
        'act',
        'encounter',
        'party-member',
        'homebrew-monster',
      ]) {
        const result = await create(kind, entry(kind, `A ${kind}`));
        expect(result.object.kind).toBe(kind);
      }
      const listed = await db.campaignPrep.listObjects(campaignId, {});
      expect(new Set(listed.map((object) => object.kind))).toEqual(
        new Set([
          'session',
          'act',
          'encounter',
          'party-member',
          'homebrew-monster',
        ]),
      );
    });

    it('rejects an unknown kind at the database, not only in the API', async () => {
      await expect(
        pool.query(
          `INSERT INTO campaign_objects (id, "campaignId", kind, title)
         VALUES ($1, $2, 'bogus', 'x')`,
          [randomUUID(), campaignId],
        ),
      ).rejects.toThrow(/campaign_objects_kind_check/);
    });

    it('records mention links and answers "what links here"', async () => {
      const npc = await create('npc', entry('npc', 'Mira'));
      const npcRef = {
        target: 'campaign-object' as const,
        campaignId,
        id: npc.data.id,
        revision: 1,
      };
      const note = await create(
        'note',
        entry('note', 'Prep', { body: 'Ask Mira' }, [npcRef]),
      );

      const backlinks = await db.campaignPrep.getBacklinks(npcRef);
      expect(backlinks.map((link) => link.sourceObjectId)).toEqual([
        note.data.id,
      ]);
    });

    it('materializes an authored encounter into library definitions, idempotently', async () => {
      const encounterId = randomUUID();
      await create(
        'encounter',
        entry(
          'encounter',
          'Dock ambush',
          {
            composition: [
              { name: 'Goblin', count: 3, monsterKey: 'srd:goblin', cr: '1/4' },
              {
                name: 'Ash Hound',
                count: 1,
                monsterKey: 'srd:ash-hound',
                cr: '1/2',
              },
            ],
          },
          [],
          encounterId,
        ),
      );
      const run = (monsters: unknown[] = [GOBLIN, ASH_HOUND]) =>
        materializer.materialize({
          campaignId,
          objectId: encounterId,
          principalId: userId,
          monsters,
        });

      const first = await run();
      expect(first).toMatchObject({
        encounterRef: { kind: 'encounter', id: encounterId, revision: 1 },
        monsterCount: 2,
        created: true,
      });

      // Stored in the tables the DeployEncounter command reads.
      const encounter = await db.libraryObjects.getObjectById(encounterId);
      expect(encounter).toMatchObject({
        kind: 'encounter',
        campaignId,
        ownerId: userId,
      });
      const revision = await db.libraryObjects.getRevision(encounterId, 1);
      const groups = (
        revision!.data as {
          groups: { count: number; monsterRef: { id: string } }[];
        }
      ).groups;
      expect(groups.map((group) => group.count)).toEqual([3, 1]);
      const goblinRevision = await db.libraryObjects.getRevision(
        groups[0].monsterRef.id,
        1,
      );
      expect(goblinRevision!.data).toMatchObject({
        name: 'Goblin',
        hitPoints: { average: 7 },
        armorClass: [{ value: 15 }],
        speed: { walk: 30 },
      });

      const deployCommand = {
        commandId: randomUUID(),
        protocolVersion: '1.0' as const,
        campaignId,
        issuerUserId: userId,
        timestamp: TIMESTAMP,
        payload: {
          type: 'DeployEncounter' as const,
          templateRef: first.encounterRef,
          sceneId: randomUUID(),
          anchorPosition: { x: 0, y: 0 },
          hiddenFromPlayers: false,
        },
      };
      const deployed = await db.domainCommands.execute(deployCommand, {
        principalId: userId,
        isDm: true,
      });
      expect(deployed.receipt.result.success).toBe(true);
      const actors = await db.campaignActors.getActorsByCampaign(campaignId);
      expect(actors).toHaveLength(4);
      expect(new Set(actors.map((actor) => actor.id)).size).toBe(4);
      expect(
        (
          await db.domainCommands.execute(deployCommand, {
            principalId: userId,
            isDm: true,
          })
        ).duplicate,
      ).toBe(true);
      expect(
        await db.campaignActors.getActorsByCampaign(campaignId),
      ).toHaveLength(4);

      // jsonb does not keep key order; re-running must still add no revision.
      const again = await run();
      expect(again.encounterRef).toEqual(first.encounterRef);
      expect(
        (await db.libraryObjects.getObjectById(encounterId))!.currentRevision,
      ).toBe(1);

      // A changed stat block produces a new pinned revision.
      const changed = await run([{ ...GOBLIN, hp: 12 }, ASH_HOUND]);
      expect(changed.encounterRef.revision).toBe(2);
      const goblin = await db.libraryObjects.getObjectById(
        groups[0].monsterRef.id,
      );
      expect(goblin!.currentRevision).toBe(2);

      // Unlinked monster fails with descriptive error
      const unlinkedId = randomUUID();
      await create(
        'encounter',
        entry(
          'encounter',
          'Unlinked encounter',
          {
            composition: [{ name: 'Mystery Beast', count: 1 }],
          },
          [],
          unlinkedId,
        ),
      );
      await expect(
        materializer.materialize({
          campaignId,
          objectId: unlinkedId,
          principalId: userId,
          monsters: [GOBLIN, ASH_HOUND],
        }),
      ).rejects.toThrow(/Link these monsters to the catalog/);
    });

    it('refuses to materialize something that is not an encounter', async () => {
      const npc = await create('npc', entry('npc', 'Not an encounter'));
      await expect(
        materializer.materialize({
          campaignId,
          objectId: npc.data.id,
          principalId: userId,
          monsters: [GOBLIN],
        }),
      ).rejects.toMatchObject({ code: 'not-an-encounter' });
    });

    it('lets owner and co-DM alternate materializing the same encounter while blocking cross-campaign collisions', async () => {
      const coDm = await db.users.createLocalUser(
        `co-dm-${Date.now()}@nexusvtt.test`,
        'SafePassword123!',
        'Encounter Co-DM',
      );
      await db.campaigns.addCampaignMember(
        campaignId,
        coDm.id,
        'co-dm',
        userId,
      );

      // Case 1: owner creates/materializes -> co-DM republishes/materializes -> owner republishes
      const ownerEncounterId = randomUUID();
      await authoring.create({
        campaignId,
        kind: 'encounter',
        data: entry(
          'encounter',
          'Owner Pier Encounter',
          {
            composition: [
              { name: 'Goblin', count: 1, monsterKey: GOBLIN.key },
            ],
          },
          [],
          ownerEncounterId,
        ),
        principalId: userId,
        requestId: randomUUID(),
      });
      const rev1Owner = await materializer.materialize({
        campaignId,
        objectId: ownerEncounterId,
        principalId: userId,
        monsters: [GOBLIN],
      });
      expect(rev1Owner.encounterRef.revision).toBe(1);

      const rev2CoDm = await materializer.materialize({
        campaignId,
        objectId: ownerEncounterId,
        principalId: coDm.id,
        monsters: [{ ...GOBLIN, hp: 11 }],
      });
      expect(rev2CoDm.encounterRef.revision).toBe(2);

      const rev3Owner = await materializer.materialize({
        campaignId,
        objectId: ownerEncounterId,
        principalId: userId,
        monsters: [{ ...GOBLIN, hp: 13 }],
      });
      expect(rev3Owner.encounterRef.revision).toBe(3);

      // Case 2: co-DM creates/materializes first -> owner materializes
      const coDmEncounterId = randomUUID();
      await authoring.create({
        campaignId,
        kind: 'encounter',
        data: entry(
          'encounter',
          'Co-DM Ambush',
          {
            composition: [
              { name: 'Ash Hound', count: 1, monsterKey: ASH_HOUND.key },
            ],
          },
          [],
          coDmEncounterId,
        ),
        principalId: coDm.id,
        requestId: randomUUID(),
      });
      const rev1CoDm = await materializer.materialize({
        campaignId,
        objectId: coDmEncounterId,
        principalId: coDm.id,
        monsters: [ASH_HOUND],
      });
      expect(rev1CoDm.encounterRef.revision).toBe(1);

      const rev2Owner = await materializer.materialize({
        campaignId,
        objectId: coDmEncounterId,
        principalId: userId,
        monsters: [{ ...ASH_HOUND, hp: 22 }],
      });
      expect(rev2Owner.encounterRef.revision).toBe(2);

      // Cross-campaign library collision still throws forbidden
      const otherCampaign = await db.createCampaign(userId, 'Other Campaign');
      await db.libraryObjects.createObject(
        {
          ownerId: coDm.id,
          campaignId: otherCampaign.id,
          kind: 'encounter',
          name: 'Other Campaign Encounter',
        },
        {
          ruleset: {
            system: 'dnd5e',
            edition: '2014',
            contentPackId: 'campaign-studio',
            contentRevision: '1',
            rulesRevision: '1',
          },
          data: {},
        },
        randomUUID(),
      );
      const foreignEncounterId = randomUUID();
      await authoring.create({
        campaignId,
        kind: 'encounter',
        data: entry(
          'encounter',
          'Blocked Encounter',
          {
            composition: [
              { name: 'Goblin', count: 1, monsterKey: GOBLIN.key },
            ],
          },
          [],
          foreignEncounterId,
        ),
        principalId: userId,
        requestId: randomUUID(),
      });
      // Simulate existing library object belonging to otherCampaign with foreignEncounterId
      await db.libraryObjects.createObject(
        {
          ownerId: coDm.id,
          campaignId: otherCampaign.id,
          kind: 'encounter',
          name: 'Foreign Encounter',
        },
        {
          ruleset: {
            system: 'dnd5e',
            edition: '2014',
            contentPackId: 'campaign-studio',
            contentRevision: '1',
            rulesRevision: '1',
          },
          data: {},
        },
        foreignEncounterId,
      );
      await expect(
        materializer.materialize({
          campaignId,
          objectId: foreignEncounterId,
          principalId: userId,
          monsters: [GOBLIN],
        }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    });

    it('deploys encounter policies (fixed HP, group initiative, customName, faction) idempotently through DomainCommandService (CSA-29)', async () => {
      const policyEncounterId = randomUUID();
      await authoring.create({
        campaignId,
        kind: 'encounter',
        data: entry(
          'encounter',
          'Policy Bridge Encounter',
          {
            hpPolicy: 'fixed',
            initiativePolicy: 'group',
            composition: [
              {
                name: 'Goblin',
                count: 2,
                monsterKey: GOBLIN.key,
                customName: 'Bridge Lookout',
                faction: 'neutral',
                fixedHp: 19,
              },
            ],
          },
          [],
          policyEncounterId,
        ),
        principalId: userId,
        requestId: randomUUID(),
      });

      const materialized = await materializer.materialize({
        campaignId,
        objectId: policyEncounterId,
        principalId: userId,
        monsters: [GOBLIN],
      });

      const cmdId = randomUUID();
      const command = {
        commandId: cmdId,
        protocolVersion: '1.0' as const,
        campaignId,
        issuerUserId: userId,
        timestamp: TIMESTAMP,
        expectedActorVersions: {},
        payload: {
          type: 'DeployEncounter' as const,
          templateRef: materialized.encounterRef,
          sceneId: randomUUID(),
          anchorPosition: { x: 100, y: 200 },
          hiddenFromPlayers: false,
        },
      };

      const deployed = await db.domainCommands.execute(command, {
        principalId: userId,
        isDm: true,
      });
      expect(deployed.receipt.result.success).toBe(true);
      const { encounterRunId, spawnedActorIds } = deployed.receipt.result
        .data as {
        encounterRunId: string;
        spawnedActorIds: string[];
      };

      const actors = (await db.campaignActors.getActorsByCampaign(campaignId)).filter(
        (actor) => spawnedActorIds.includes(actor.id),
      );
      expect(actors).toHaveLength(2);
      expect(actors.map((a) => a.name).sort()).toEqual([
        'Bridge Lookout #1',
        'Bridge Lookout #2',
      ]);
      expect(actors[0]!.maxHp).toBe(19);
      expect(actors[0]!.currentHp).toBe(19);
      expect(actors[0]!.payload).toMatchObject({ faction: 'neutral' });

      const run = await db.encounterRuns.getRunById(encounterRunId);
      const parts = (run?.participants ?? []) as Array<{ initiativeRoll: number }>;
      expect(parts).toHaveLength(2);
      expect(parts[0]!.initiativeRoll).toBeGreaterThan(0);
      expect(parts[0]!.initiativeRoll).toBe(parts[1]!.initiativeRoll);

      // Exact-once replay on identical commandId
      const replay = await db.domainCommands.execute(command, {
        principalId: userId,
        isDm: true,
      });
      expect(replay.duplicate).toBe(true);
      const actorsAfterReplay = (
        await db.campaignActors.getActorsByCampaign(campaignId)
      ).filter((actor) => spawnedActorIds.includes(actor.id));
      expect(actorsAfterReplay).toHaveLength(2);
    });
  },
);
