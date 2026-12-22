import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { CampaignPrepAuthoringService } from '../../server/campaign-prep/CampaignPrepAuthoringService.js';
import { CampaignPrepDependencyResolver } from '../../server/campaign-prep/CampaignPrepDependencyResolver.js';
import { SessionPlanPublishingService } from '../../server/campaign-prep/SessionPlanPublishingService.js';
import { SessionPlanPublishValidator } from '../../server/campaign-prep/SessionPlanPublishValidator.js';
import {
  createDatabaseService,
  type DatabaseService,
} from '../../server/database.js';
import { runStartupMigrations } from '../../server/startupMigrations.js';
import type { UserAssetResolution } from '../../server/services/userAssetCatalogClient.js';
import { assertTestDatabase } from './assertTestDatabase.js';

const shouldSkip = !process.env.DATABASE_URL;
const describeIntegration = shouldSkip ? describe.skip : describe;

describeIntegration('Campaign Studio Publish Integration Smoke Test', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let authoringService: CampaignPrepAuthoringService;
  let publishingService: SessionPlanPublishingService;

  // Track mock user assets conforming to the asset-service contract
  const userAssetStore = new Map<
    string,
    { id: string; category: string; fullImage: string; name: string }
  >();

  const mockUserAssetCatalog = {
    async resolveAsset(
      userId: string,
      assetId: string,
    ): Promise<UserAssetResolution> {
      const asset = userAssetStore.get(`${userId}:${assetId}`);
      if (!asset) return 'missing';
      return 'available';
    },
  };

  beforeAll(async () => {
    assertTestDatabase();

    const connectionString = process.env.DATABASE_URL!;
    pool = new Pool({ connectionString });
    dbService = createDatabaseService({ connectionString });

    // Step 1: Start with expected database schema and run startup migrations
    await dbService.initialize();
    await runStartupMigrations(pool);

    const dependencyResolver = new CampaignPrepDependencyResolver({
      campaignPrep: dbService.campaignPrep,
      campaigns: dbService.campaigns,
      documentClient: null,
      getAssetManifest: () => ({
        assets: [],
        categories: [],
        generatedAt: new Date().toISOString(),
        totalAssets: 0,
        version: '1.0.0',
      }),
      libraryObjects: dbService.libraryObjects,
      rulesCatalog: null,
      userAssetCatalog: mockUserAssetCatalog,
    });

    authoringService = new CampaignPrepAuthoringService(dbService.campaignPrep);
    publishingService = new SessionPlanPublishingService(
      dbService.campaignPrep,
      new SessionPlanPublishValidator(dependencyResolver),
    );
  });

  afterAll(async () => {
    if (pool && dbService) {
      await dbService.close();
      await pool.end();
    }
  });

  it('1 & 2: confirms startup migrations apply and Campaign Studio tables exist', async () => {
    const result = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    const tableNames = new Set(result.rows.map((row) => row.table_name));

    expect(tableNames.has('campaign_objects')).toBe(true);
    expect(tableNames.has('campaign_object_revisions')).toBe(true);
    expect(tableNames.has('campaign_object_links')).toBe(true);
    expect(tableNames.has('session_plan_activations')).toBe(true);
  });

  it('atomically saves linked authoring, replays uncertain saves, and preserves a published revision while editing', async () => {
    const user = await dbService.users.createLocalUser(
      `authoring-${randomUUID()}@nexusvtt.test`,
      'SafePassword123!',
      'Authoring DM',
    );
    const campaign = await dbService.createCampaign(
      user.id,
      'Authoring transaction',
    );
    const sessionId = randomUUID();
    const planId = randomUUID();
    const now = new Date().toISOString();
    const authoring = {
      version: 1,
      revision: 1,
      lastEdited: now,
      estimatedMinutes: 10,
      readiness: [{ id: 'check', label: 'Read the clue', complete: false }],
      dependencies: [],
      notes: ['Private scratchpad'],
      playerFacingSummary: 'Meet at dawn',
      attachments: [],
      defaultVisibility: 'dm-only',
      steps: [
        {
          id: 'beat',
          order: 1,
          kind: 'note',
          track: 'main',
          title: 'Opening',
          durationMinutes: 10,
          visibility: 'dm-only',
          body: 'A distinctive clue',
        },
      ],
    };
    const session = {
      id: sessionId,
      campaignId: campaign.id,
      schemaVersion: 1,
      revision: 1,
      kind: 'session',
      title: 'Opening night',
      visibility: 'dm-only',
      content: {
        format: 'lexical',
        schemaVersion: 1,
        value: {
          root: { type: 'root', children: [] },
          nexusStudio: { v: 1, fields: { number: 1, planId } },
        },
      },
      links: [],
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    const plan = {
      id: planId,
      sessionId,
      campaignId: campaign.id,
      schemaVersion: 1,
      revision: 1,
      title: 'Opening night',
      status: 'draft',
      dependencies: [],
      authoring,
      steps: [
        {
          id: randomUUID(),
          title: 'Opening',
          type: 'reminder',
          text: 'A distinctive clue',
          estimatedMinutes: 10,
          visibility: 'dm-only',
          track: 'main',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    const request = {
      campaignId: campaign.id,
      sessionId,
      session,
      plan,
      principalId: user.id,
      requestId: randomUUID(),
    };
    const saved = await dbService.campaignPrep.saveSessionAuthoring(request);
    expect(saved.session.currentRevision).toBe(1);
    expect(saved.plan.currentRevision).toBe(1);
    const replay = await dbService.campaignPrep.saveSessionAuthoring(request);
    expect(replay.plan.currentRevision).toBe(1);
    const hydrated = await dbService.campaignPrep.getRevision(planId, 1);
    expect((hydrated!.data as { authoring: unknown }).authoring).toEqual(
      authoring,
    );
    const published = await publishingService.publish({
      campaignId: campaign.id,
      planId,
      expectedRevision: 1,
      principalId: user.id,
      requestId: randomUUID(),
    });
    expect(published.published).toBe(true);
    const frozen = await dbService.campaignPrep.getRevision(planId, 2);
    const changed = {
      ...plan,
      revision: 3,
      authoring: { ...authoring, notes: ['Changed scratchpad'] },
    };
    await dbService.campaignPrep.saveSessionAuthoring({
      ...request,
      session: { ...session, revision: 2 },
      plan: changed,
      expectedSessionRevision: 1,
      expectedPlanRevision: 2,
      requestId: randomUUID(),
    });
    expect((await dbService.campaignPrep.getRevision(planId, 2))!.data).toEqual(
      frozen!.data,
    );
    expect(
      (await dbService.campaignPrep.getRevision(planId, 3))!.data,
    ).toMatchObject({
      authoring: { notes: ['Changed scratchpad'] },
      status: 'draft',
    });
    await expect(
      dbService.campaignPrep.saveSessionAuthoring({
        ...request,
        session: { ...session, revision: 100 },
        plan: { ...changed, revision: 4 },
        expectedSessionRevision: 99,
        expectedPlanRevision: 3,
        requestId: randomUUID(),
      }),
    ).rejects.toThrow('no longer at revision');
    expect(
      (await dbService.campaignPrep.getObject(campaign.id, planId))!
        .currentRevision,
    ).toBe(3);
    expect(await dbService.campaignPrep.getRevision(planId, 4)).toBeNull();
  });

  it('3 through 12: publishes, republishes, advances, and restarts a run', async () => {
    // Step 3: Create test user without production shortcuts
    const userEmail = `smoke-dm-${Date.now()}@nexusvtt.test`;
    const user = await dbService.users.createLocalUser(
      userEmail,
      'SafePassword123!',
      'Smoke Test DM',
    );
    expect(user.id).toBeDefined();
    expect(user.passwordHash).toBeDefined();
    expect(user.passwordSalt).toBeDefined();

    // Step 4: Create campaign
    const campaign = await dbService.createCampaign(
      user.id,
      'The Obsidian Shore',
      'Integration smoke test campaign',
    );
    expect(campaign.id).toBeDefined();

    // Step 5: Create referenced note and scene template objects
    const noteId = randomUUID();
    const noteResult = await authoringService.create({
      campaignId: campaign.id,
      data: {
        campaignId: campaign.id,
        content: {
          format: 'lexical',
          schemaVersion: 1,
          value: {
            root: {
              children: [
                {
                  children: [
                    { text: 'Smuggler schedule details', type: 'text' },
                  ],
                  type: 'paragraph',
                },
              ],
              type: 'root',
            },
          },
        },
        createdAt: new Date().toISOString(),
        id: noteId,
        kind: 'note',
        links: [],
        revision: 1,
        schemaVersion: 1,
        tags: ['docks'],
        title: 'Dock Ledger Note',
        updatedAt: new Date().toISOString(),
        visibility: 'dm-only',
      },
      kind: 'note',
      principalId: user.id,
      requestId: randomUUID(),
    });
    expect(noteResult.object.id).toBe(noteId);
    expect(noteResult.object.currentRevision).toBe(1);

    const sceneId = randomUUID();
    const sceneResult = await authoringService.create({
      campaignId: campaign.id,
      data: {
        backgroundAssetRef: {
          assetId: 'asset-dock-map',
          target: 'asset',
        },
        campaignId: campaign.id,
        createdAt: new Date().toISOString(),
        fogPreset: { mode: 'concealed', revealedShapes: [] },
        grid: {
          enabled: true,
          offsetX: 0,
          offsetY: 0,
          size: 70,
          snapToGrid: true,
          type: 'square',
        },
        id: sceneId,
        lighting: {
          ambientLight: 0.5,
          darkness: 0.5,
          enabled: true,
          globalIllumination: false,
        },
        name: 'Midnight Pier Scene',
        revision: 1,
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
      },
      kind: 'scene-template',
      principalId: user.id,
      requestId: randomUUID(),
    });
    expect(sceneResult.object.id).toBe(sceneId);
    expect(sceneResult.object.currentRevision).toBe(1);

    // Step 6: Upload a plain-text handout conforming to asset-service contract
    const handoutAssetId = `handout-${randomUUID()}`;
    userAssetStore.set(`${user.id}:${handoutAssetId}`, {
      category: 'documents',
      fullImage: `/assets/user/${user.id}/${handoutAssetId}/manifest.txt`,
      id: handoutAssetId,
      name: 'Cargo Manifest Handout',
    });

    // Step 7: Build session plan containing campaign-object and asset dependencies
    const planId = randomUUID();
    const draftPlanData = {
      campaignId: campaign.id,
      createdAt: new Date().toISOString(),
      dependencies: [
        {
          campaignId: campaign.id,
          id: noteId,
          revision: 1,
          target: 'campaign-object' as const,
        },
        {
          campaignId: campaign.id,
          id: sceneId,
          revision: 1,
          target: 'campaign-object' as const,
        },
        {
          assetId: handoutAssetId,
          target: 'asset' as const,
        },
      ],
      id: planId,
      revision: 1,
      schemaVersion: 1,
      status: 'draft' as const,
      steps: [
        {
          entryRef: {
            campaignId: campaign.id,
            id: noteId,
            revision: 1,
            target: 'campaign-object' as const,
          },
          estimatedMinutes: 10,
          id: randomUUID(),
          title: 'Review Dock Ledger',
          track: 'main' as const,
          type: 'open-entry' as const,
          visibility: 'dm-only' as const,
        },
        {
          estimatedMinutes: 20,
          id: randomUUID(),
          sceneTemplateRef: {
            campaignId: campaign.id,
            id: sceneId,
            revision: 1,
            target: 'campaign-object' as const,
          },
          title: 'Activate Midnight Pier',
          track: 'main' as const,
          type: 'activate-scene' as const,
          visibility: 'players' as const,
        },
        {
          assetRef: {
            assetId: handoutAssetId,
            target: 'asset' as const,
          },
          estimatedMinutes: 5,
          id: randomUUID(),
          title: 'Share Cargo Manifest',
          track: 'main' as const,
          type: 'share-handout' as const,
          publicText: 'A crate arrived.',
          visibility: 'players' as const,
        },
      ],
      title: 'Session 1 - Arrival at Obsidian Shore',
      updatedAt: new Date().toISOString(),
    };

    const planCreateResult = await authoringService.create({
      campaignId: campaign.id,
      data: draftPlanData,
      kind: 'session-plan',
      principalId: user.id,
      requestId: randomUUID(),
    });
    expect(planCreateResult.object.status).toBe('draft');
    expect(planCreateResult.object.currentRevision).toBe(1);

    // Step 8: Publish the session plan
    const publishResult = await publishingService.publish({
      campaignId: campaign.id,
      expectedRevision: 1,
      planId,
      principalId: user.id,
      requestId: randomUUID(),
    });

    expect(publishResult.published).toBe(true);
    if (!publishResult.published)
      throw new Error('Publish expected to succeed');

    expect(publishResult.plan.status).toBe('ready');
    expect(publishResult.plan.revision).toBe(2);

    // Step 9: Read persisted object back and verify ready status, revision, and dependency manifest
    const persistedObject = await dbService.campaignPrep.getObject(
      campaign.id,
      planId,
    );
    expect(persistedObject).toBeDefined();
    expect(persistedObject?.status).toBe('ready');
    expect(persistedObject?.currentRevision).toBe(2);

    const persistedRevision = await dbService.campaignPrep.getRevision(
      planId,
      2,
    );
    expect(persistedRevision).toBeDefined();
    expect(persistedRevision?.revision).toBe(2);
    expect(persistedRevision?.dependencyManifest).toHaveLength(3);

    const links = await dbService.campaignPrep.getBacklinks({
      campaignId: campaign.id,
      id: noteId,
      revision: 1,
      target: 'campaign-object',
    });
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0].sourceObjectId).toBe(planId);

    // Step 10: Publish edited content as exactly one new ready revision.
    const proposedPlan = {
      ...draftPlanData,
      revision: 3,
      status: 'draft' as const,
      updatedAt: new Date().toISOString(),
      steps: draftPlanData.steps.map((step, index) =>
        index === 0
          ? { ...step, title: 'Review the Revised Dock Ledger' }
          : step,
      ),
    };
    const republishResult = await publishingService.publish({
      campaignId: campaign.id,
      expectedRevision: 2,
      planId,
      principalId: user.id,
      proposedPlan,
      requestId: randomUUID(),
    });
    expect(republishResult.published).toBe(true);
    if (!republishResult.published) {
      throw new Error('Republish expected to succeed');
    }
    expect(republishResult.plan.revision).toBe(3);
    expect(republishResult.plan.status).toBe('ready');

    // Step 11: Activate and atomically complete the first main step.
    const activationRequestId = randomUUID();
    const activated = await dbService.campaignPrep.activateSessionPlan({
      activatedBy: user.id,
      campaignId: campaign.id,
      planRevision: 3,
      requestId: activationRequestId,
      sessionId: 'smoke-session',
      sessionPlanId: planId,
    });
    expect(activated.replayed).toBe(false);
    const advanced = await dbService.campaignPrep.advanceSessionPlanActivation({
      activationId: activated.activation.id,
      campaignId: campaign.id,
      completedBy: user.id,
      stepId: proposedPlan.steps[0].id,
      stepIndex: 0,
      expectedRevision: activated.activation.revision,
    });
    expect(advanced.currentStepIndex).toBe(1);
    expect(advanced.revision).toBe(activated.activation.revision + 1);

    // A stale progress writer is rejected; replaying the activation command
    // returns the live run instead of restarting it.
    await expect(
      dbService.campaignPrep.updateSessionPlanActivationProgress({
        activationId: activated.activation.id,
        campaignId: campaign.id,
        currentStepIndex: 0,
        expectedRevision: activated.activation.revision,
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const replayed = await dbService.campaignPrep.activateSessionPlan({
      activatedBy: user.id,
      campaignId: campaign.id,
      planRevision: 3,
      requestId: activationRequestId,
      sessionId: 'smoke-session',
      sessionPlanId: planId,
    });
    expect(replayed.replayed).toBe(true);
    expect(replayed.activation.id).toBe(activated.activation.id);
    expect(replayed.activation.currentStepIndex).toBe(1);
    expect(advanced.stepStates[proposedPlan.steps[0].id]).toMatchObject({
      completed: true,
    });

    // Step 12: Restarting creates a fresh activation at step one.
    const restarted = await dbService.campaignPrep.activateSessionPlan({
      activatedBy: user.id,
      campaignId: campaign.id,
      planRevision: 3,
      requestId: randomUUID(),
      sessionId: 'smoke-session',
      sessionPlanId: planId,
    });
    expect(restarted.activation.id).not.toBe(activated.activation.id);
    expect(restarted.activation.currentStepIndex).toBe(0);
    expect(restarted.activation.stepStates).toEqual({});

    const prep = dbService.campaignPrep;
    const outcome = {
      requestId: randomUUID(),
      text: 'Mira fled',
      activationId: restarted.activation.id,
    };
    const saves = await Promise.all([
      prep.recordStudioOutcome(campaign.id, user.id, outcome),
      prep.recordStudioOutcome(campaign.id, user.id, outcome),
    ]);
    expect(saves[0]).toEqual(saves[1]);
    await expect(
      prep.recordStudioOutcome(campaign.id, user.id, {
        ...outcome,
        text: 'Changed',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });

    // Completing the run still allows idempotent replay of the committed requestId
    // while rejecting brand-new outcomes or conflicting payload text (CS-INT-12).
    const completedActivation = await prep.updateSessionPlanActivationProgress({
      activationId: restarted.activation.id,
      campaignId: campaign.id,
      expectedRevision: restarted.activation.revision,
      status: 'completed',
    });
    expect(completedActivation.status).toBe('completed');
    const fetchedCompleted = await prep.getActivation(
      campaign.id,
      restarted.activation.id,
    );
    expect(fetchedCompleted?.activation.status).toBe('completed');
    expect(
      await prep.recordStudioOutcome(campaign.id, user.id, outcome),
    ).toEqual(saves[0]);
    await expect(
      prep.recordStudioOutcome(campaign.id, user.id, {
        activationId: restarted.activation.id,
        requestId: randomUUID(),
        text: 'Brand new outcome after completion',
      }),
    ).rejects.toMatchObject({ code: 'inactive' });
    const notes = await prep.listObjects(campaign.id, { kind: 'inbox-note' });
    expect(notes).toHaveLength(1);
    expect((await prep.getRevision(notes[0].id, 1))?.data).toMatchObject({
      visibility: 'dm-only',
      content: { value: { nexusStudio: { fields: { text: outcome.text } } } },
    });
    vi.stubEnv('SESSION_SECRET', randomUUID());
    try {
      const signed = await prep.exportStudio(campaign.id, user.id);
      const restored = await prep.restoreStudio(signed, user.id);
      expect(restored.id).not.toBe(campaign.id);
      expect(await prep.restoreStudio(signed, user.id)).toEqual({
        ...restored,
        reused: true,
      });
      const restoredPlans = await prep.listObjects(restored.id, {
        kind: 'session-plan',
      });
      expect(restoredPlans).toHaveLength(1);
      expect(restoredPlans[0].currentRevision).toBe(3);
      expect(
        (await prep.getRevision(restoredPlans[0].id, 2))?.data,
      ).toMatchObject({ campaignId: restored.id, status: 'ready' });
      expect(await prep.getActiveSessionPlanActivation(restored.id)).toBeNull();
      const again = await prep.exportStudio(restored.id, user.id);
      expect(again.snapshot.revisions).toHaveLength(
        signed.snapshot.revisions.length,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('10 & 11: validates that a missing dependency produces the expected validation issue deterministically', async () => {
    const user = await dbService.users.createLocalUser(
      `smoke-missing-${Date.now()}@nexusvtt.test`,
      'SafePassword123!',
      'Smoke Test Missing DM',
    );
    const campaign = await dbService.createCampaign(
      user.id,
      'Missing Dependency Campaign',
      'Test validation failure',
    );

    const nonExistentNoteId = randomUUID();
    const planId = randomUUID();

    const planWithMissingDep = {
      campaignId: campaign.id,
      createdAt: new Date().toISOString(),
      dependencies: [
        {
          campaignId: campaign.id,
          id: nonExistentNoteId,
          revision: 1,
          target: 'campaign-object' as const,
        },
      ],
      id: planId,
      revision: 1,
      schemaVersion: 1,
      status: 'draft' as const,
      steps: [
        {
          entryRef: {
            campaignId: campaign.id,
            id: nonExistentNoteId,
            revision: 1,
            target: 'campaign-object' as const,
          },
          estimatedMinutes: 5,
          id: randomUUID(),
          title: 'Missing Note Step',
          track: 'main' as const,
          type: 'open-entry' as const,
          visibility: 'dm-only' as const,
        },
      ],
      title: 'Session with Missing Dep',
      updatedAt: new Date().toISOString(),
    };

    await authoringService.create({
      campaignId: campaign.id,
      data: planWithMissingDep,
      kind: 'session-plan',
      principalId: user.id,
      requestId: randomUUID(),
    });

    // Attempt to publish
    const publishResult = await publishingService.publish({
      campaignId: campaign.id,
      expectedRevision: 1,
      planId,
      principalId: user.id,
      requestId: randomUUID(),
    });

    expect(publishResult.published).toBe(false);
    if (publishResult.published) throw new Error('Expected publish to fail');

    const missingIssue = publishResult.validation.issues.find(
      (issue) => issue.code === 'missing-dependency',
    );
    expect(missingIssue).toBeDefined();
    expect(missingIssue?.code).toBe('missing-dependency');

    // Confirm plan remains in draft
    const persistedObject = await dbService.campaignPrep.getObject(
      campaign.id,
      planId,
    );
    expect(persistedObject?.status).toBe('draft');
    expect(persistedObject?.currentRevision).toBe(1);
  });

  it('publishes cross-account co-DM handout and scene map assets and tracks campaign references (CS-INT-10)', async () => {
    const owner = await dbService.users.createLocalUser(
      `owner-cross-${randomUUID()}@nexusvtt.test`,
      'SafePassword123!',
      'Owner DM',
    );
    const coDm = await dbService.users.createLocalUser(
      `codm-cross-${randomUUID()}@nexusvtt.test`,
      'SafePassword123!',
      'Co DM',
    );
    const campaign = await dbService.createCampaign(
      owner.id,
      'Cross-Account Prep',
    );
    await dbService.campaigns.addCampaignMember(
      campaign.id,
      coDm.id,
      'co-dm',
      owner.id,
    );

    const coDmMapAssetId = `map-${randomUUID()}`;
    const coDmHandoutAssetId = `handout-${randomUUID()}`;
    userAssetStore.set(`${coDm.id}:${coDmMapAssetId}`, {
      category: 'maps',
      fullImage: `/assets/user/${coDm.id}/${coDmMapAssetId}/harbor.png`,
      id: coDmMapAssetId,
      name: 'Co-DM Harbor Map',
    });
    userAssetStore.set(`${coDm.id}:${coDmHandoutAssetId}`, {
      category: 'documents',
      fullImage: `/assets/user/${coDm.id}/${coDmHandoutAssetId}/clue.txt`,
      id: coDmHandoutAssetId,
      name: 'Co-DM Clue',
    });

    const sceneId = randomUUID();
    await authoringService.create({
      campaignId: campaign.id,
      kind: 'scene-template',
      principalId: coDm.id,
      requestId: randomUUID(),
      data: {
        id: sceneId,
        campaignId: campaign.id,
        schemaVersion: 1,
        revision: 1,
        name: 'Co-DM Scene',
        backgroundAssetRef: { target: 'asset', assetId: coDmMapAssetId },
        grid: {
          enabled: true,
          type: 'square',
          size: 70,
          offsetX: 0,
          offsetY: 0,
          snapToGrid: true,
        },
        lighting: {
          enabled: true,
          globalIllumination: false,
          ambientLight: 0.4,
          darkness: 0.5,
        },
        fogPreset: { mode: 'concealed', revealedShapes: [] },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    expect(
      await dbService.campaignPrep.isAssetReferencedInCampaign(
        campaign.id,
        coDmMapAssetId,
      ),
    ).toBe(true);
    expect(
      await dbService.campaignPrep.isAssetReferencedInCampaign(
        campaign.id,
        'unattached-secret-asset',
      ),
    ).toBe(false);

    const planId = randomUUID();
    const handoutStepId = randomUUID();
    await authoringService.create({
      campaignId: campaign.id,
      kind: 'session-plan',
      principalId: coDm.id,
      requestId: randomUUID(),
      data: {
        id: planId,
        campaignId: campaign.id,
        schemaVersion: 1,
        revision: 1,
        title: 'Co-DM Plan',
        status: 'draft',
        dependencies: [
          {
            target: 'campaign-object',
            campaignId: campaign.id,
            id: sceneId,
            revision: 1,
          },
          { target: 'asset', assetId: coDmHandoutAssetId },
        ],
        steps: [
          {
            id: randomUUID(),
            type: 'activate-scene',
            title: 'Co-DM Scene',
            estimatedMinutes: 10,
            visibility: 'players',
            track: 'main',
            sceneTemplateRef: {
              target: 'campaign-object',
              campaignId: campaign.id,
              id: sceneId,
              revision: 1,
            },
          },
          {
            id: handoutStepId,
            type: 'share-handout',
            title: 'Secret Clue',
            estimatedMinutes: 5,
            visibility: 'players',
            track: 'main',
            publicText: 'Meet beneath the lantern pier.',
            assetRef: { target: 'asset', assetId: coDmHandoutAssetId },
          },
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    // Owner publishes plan that references co-DM's handout asset and scene template.
    const ownerPublish = await publishingService.publish({
      campaignId: campaign.id,
      planId,
      expectedRevision: 1,
      principalId: owner.id,
      requestId: randomUUID(),
    });
    expect(ownerPublish.published).toBe(true);
    expect(
      await dbService.campaignPrep.isAssetReferencedInCampaign(
        campaign.id,
        coDmHandoutAssetId,
      ),
    ).toBe(true);
  });
});
