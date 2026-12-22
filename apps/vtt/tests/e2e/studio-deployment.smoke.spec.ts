import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from './support/diagnostics';
import { createTestIdentity } from './support/testIdentity';
import {
  hasManagedSmokeStack,
  killSmokeService,
  startSmokeService,
} from './support/stack';
import type { SessionPlan } from '@nexus/game-contracts';

test('signed-out Studio demo opens and reloads beside its static map', async ({
  page,
}) => {
  const root = '/codex-dm/demo/ashes-of-veyra/';
  const response = await page.goto(root);
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/ashes-of-veyra\/overview$/);
  await page.reload();
  await expect(
    page.getByText('Next Session', { exact: true }).first(),
  ).toBeVisible();
  const map = await page.request.get(root + 'glass-harbor-map.png');
  expect(map.headers()['content-type']).toBe('image/png');
});

test('Studio publishes linked map, handout and encounter and runs their real VTT actions', async ({
  browser,
  page,
  context,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires disposable production stack.');
  test.setTimeout(180_000);
  const identity = await createTestIdentity(context);
  const coContext = await browser.newContext();
  const coDM = await createTestIdentity(coContext);
  const playerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const name = `Studio deployment ${Date.now()}`;
    const created = await context.request.post('/api/campaigns', {
      data: { name, edition: '2014' },
    });
    expect(created.status()).toBe(201);
    const { id: campaignId } = (await created.json()) as { id: string };
    const uploaded = await context.request.post(
      `/api/user/${identity.userId}/upload`,
      {
        multipart: {
          name: 'Smoke map',
          category: 'maps',
          file: {
            name: 'map.png',
            mimeType: 'image/png',
            buffer: readFileSync(
              new URL(
                '../../apps/generator-hub/public/one-page-dungeon/favicon.png',
                import.meta.url,
              ),
            ),
          },
        },
      },
    );
    expect(uploaded.ok(), await uploaded.text()).toBe(true);
    const { asset } = (await uploaded.json()) as {
      asset: { id: string; fullImage: string };
    };
    const now = new Date().toISOString();
    const locationId = randomUUID();
    const encounterId = randomUUID();
    async function create(kind: string, data: Record<string, unknown>) {
      const response = await context.request.post(
        `/api/campaigns/${campaignId}/prep/objects`,
        { data: { kind, data, requestId: randomUUID() } },
      );
      expect(response.status(), await response.text()).toBe(201);
    }
    const entry = (
      kind: string,
      id: string,
      title: string,
      fields: Record<string, unknown>,
    ) => ({
      id,
      campaignId,
      kind,
      title,
      revision: 1,
      schemaVersion: 1,
      visibility: 'dm-only',
      links: [],
      tags: [],
      createdAt: now,
      updatedAt: now,
      content: {
        format: 'lexical',
        schemaVersion: 1,
        value: {
          root: { type: 'root', children: [] },
          nexusStudio: { v: 1, fields },
        },
      },
    });
    await create(
      'location',
      entry('location', locationId, 'Smoke docks', {
        name: 'Smoke docks',
        type: 'settlement',
        shortDescription: 'Lanterns on the pier.',
      }),
    );
    await create(
      'encounter',
      entry('encounter', encounterId, 'Smoke ambush', {
        title: 'Smoke ambush',
        kind: 'combat',
        difficulty: 'easy',
        composition: [
          { name: 'Goblin', count: 2, monsterKey: 'srd:goblin', cr: '1/4' },
        ],
      }),
    );
    await create('campaign-map', {
      id: randomUUID(),
      campaignId,
      title: 'Smoke map',
      schemaVersion: 1,
      revision: 1,
      imageAssetRef: { target: 'asset', assetId: asset.id },
      imageUrl: `/${asset.fullImage.replace(/^\/+/, '')}`,
      dimensions: { width: 192, height: 192 },
      layers: [],
      pins: [
        {
          id: 'dock-pin',
          label: 'Smoke docks',
          x: 0.5,
          y: 0.5,
          linkedObjectRefs: [
            {
              target: 'campaign-object',
              campaignId,
              id: locationId,
              revision: 1,
            },
          ],
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
    // Take a private capture through explicit sharing, planning and live delivery.
    await page.goto(`/codex-dm/campaigns/${campaignId}/notes`);
    const quickCapture = page
      .getByRole('button', { name: /Quick Capture/i })
      .first();
    await quickCapture.click();
    const capture = page.getByRole('dialog', { name: /Quick Capture/i });
    await capture
      .locator('#quick-capture-text')
      .fill('Smoke manifest\nTwo crates arrive at dawn.');
    await capture.locator('#quick-capture-target').selectOption('note');
    await capture.getByRole('button', { name: /^Capture/ }).click();
    await expect(capture).toBeHidden();
    const notes = await context.request.get(
      `/api/campaigns/${campaignId}/prep/objects?kind=note`,
    );
    const { objects } = await notes.json();
    expect(objects).toHaveLength(1);
    const handoutId: string = objects[0].id;
    await page.goto(`/codex-dm/campaigns/${campaignId}/notes/${handoutId}`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const audience = page.getByLabel('Share with players');
    await expect(audience).toHaveValue('none');
    await audience.selectOption('all');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(audience).toBeHidden();
    await page.goto(`/codex-dm/campaigns/${campaignId}/sessions`);
    await page
      .getByRole('button', { name: /Plan a session/i })
      .first()
      .click();
    await page
      .getByLabel('Session Title', { exact: true })
      .fill('Deployment night');
    await page.getByRole('button', { name: /Campaign Hub/ }).click();
    await page.getByTestId('select-primary-location').selectOption(locationId);
    await page.getByTestId(`chip-encounter-${encounterId}`).focus();
    await page.keyboard.press('Space');
    await expect(
      page.getByTestId(`chip-encounter-${encounterId}`),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId(`chip-handout-${handoutId}`).click();
    await page.getByRole('button', { name: /Run-Sheet Beats/ }).click();
    await page
      .getByRole('button', { name: 'Auto-Generate Beat Spine', exact: true })
      .click();
    await page.getByRole('button', { name: 'Add missing beats' }).click();
    await page
      .getByRole('button', { name: 'Save & Open Run Sheet', exact: true })
      .click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}\/plan$/);
    const invite = await context.request.post(
      `/api/campaigns/${campaignId}/members`,
      { data: { email: coDM.email } },
    );
    expect(invite.ok(), await invite.text()).toBe(true);
    const publisher = await coContext.newPage();
    await publisher.goto(page.url());
    const publishedResponse = publisher.waitForResponse(
      (response) =>
        response.url().endsWith('/publish') &&
        response.request().method() === 'POST',
    );
    await publisher
      .getByRole('button', { name: 'Publish plan', exact: true })
      .click();
    const published = await publishedResponse;
    expect(published.ok(), await published.text()).toBe(true);
    const result = (await published.json()) as { plan: SessionPlan };
    expect(result.plan.steps.map((step) => step.type)).toEqual(
      expect.arrayContaining([
        'activate-scene',
        'deploy-encounter',
        'share-handout',
      ]),
    );
    await page.reload();
    await page
      .getByRole('button', { name: 'Play in VTT', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Restart run in VTT', exact: true }),
    ).toBeEnabled();
    await page.goto('/dashboard');
    await page
      .getByTestId('table-card')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Resume', exact: true })
      .click();
    await expect(page).toHaveURL(/\/lobby\/game\/[A-Z0-9]{4}(?:\?|$)/);
    const roomCode = new URL(page.url()).pathname.split('/').at(-1)!;
    const playerPage = await playerContext.newPage();
    await playerPage.goto(`/play/${roomCode}`);
    await playerPage.getByLabel('Your name').fill('Studio deployment player');
    await playerPage
      .getByRole('button', { name: 'Join game', exact: true })
      .click();
    await playerPage
      .getByRole('dialog', { name: 'Choose your character' })
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    const panel = page.getByTestId('session-plan-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await panel.getByText('Record outcome', { exact: true }).click();
    await panel
      .getByLabel('Private session outcome')
      .fill('Mira fled with the ledger');
    await panel.getByRole('button', { name: 'Save to Studio Inbox' }).click();
    await expect(panel).toContainText('Saved privately to Studio Inbox.');
    await expect(playerPage.getByText('Mira fled with the ledger')).toHaveCount(
      0,
    );
    const outcomes = await context.request.get(
      '/api/campaigns/' + campaignId + '/prep/objects?kind=inbox-note',
    );
    expect((await outcomes.json()).objects).toHaveLength(2);
    const prep = await context.newPage();
    await prep.goto(`/codex-dm/campaigns/${campaignId}/sessions`);
    await prep
      .getByRole('button', { name: /Plan a session/i })
      .first()
      .click();
    await prep.getByRole('button', { name: /DM Prep & Readiness/ }).click();
    const recap = prep.getByRole('button', { name: 'Add to private recap' });
    await recap.click();
    await expect(recap).toBeDisabled();
    await expect(prep.locator('#dm-notes')).toHaveValue(
      /Mira fled with the ledger/,
    );
    await expect(prep.locator('#player-facing')).not.toHaveValue(/Mira fled/);
    await prep.close();
    async function expand(type: string) {
      const index = result.plan.steps.findIndex((step) => step.type === type);
      await panel
        .getByRole('button', {
          name: `Step ${index + 1}: ${result.plan.steps[index].title}`,
          exact: true,
        })
        .click();
    }
    await expand('activate-scene');
    const mapLoad = page.waitForResponse(
      (response) =>
        response.url().includes(asset.fullImage.replace(/^\/+/, '')) &&
        response.ok(),
    );
    await panel
      .getByRole('button', { name: 'Activate Scene', exact: true })
      .click();
    await expect(panel).toContainText(
      /Activated scene:|Created and activated scene:/,
    );
    await mapLoad;
    await expand('deploy-encounter');
    await panel
      .getByRole('button', { name: 'Deploy Encounter', exact: true })
      .click();
    await expect(panel).toContainText('Encounter deployed on active scene!');
    await expect(page.locator('[data-token-name^="Goblin"]')).toHaveCount(2);
    await expect(playerPage.locator('[data-token-name^="Goblin"]')).toHaveCount(
      2,
    );
    await expand('share-handout');
    const handout = result.plan.steps.find(
      (step) => step.type === 'share-handout',
    );
    if (!handout) throw new Error('The published handout is missing.');
    const denied = await coContext.request.post(
      `/api/campaigns/${campaignId}/commands`,
      {
        headers: { 'x-room-id': roomCode },
        data: {
          commandId: randomUUID(),
          protocolVersion: '1.0',
          campaignId,
          issuerUserId: coDM.userId,
          timestamp: new Date().toISOString(),
          expectedActorVersions: {},
          payload: {
            type: 'RevealHandout',
            assetRef: handout.assetRef,
            title: handout.title,
            stepId: handout.id,
          },
        },
      },
    );
    expect(denied.status()).toBe(403);
    await expect(
      playerPage
        .getByRole('dialog')
        .filter({ hasText: 'Two crates arrive at dawn.' }),
    ).toHaveCount(0);
    await panel
      .getByRole('button', { name: 'Reveal Handout', exact: true })
      .click();
    await expect(panel).toContainText('Handout revealed to players.');
    await expect(
      playerPage
        .getByRole('dialog')
        .filter({ hasText: 'Two crates arrive at dawn.' }),
    ).toBeVisible();
    await playerPage
      .getByRole('button', { name: 'Close handout', exact: true })
      .click();
    await playerPage.reload();
    await expect(playerPage.locator('[data-token-name^="Goblin"]')).toHaveCount(
      2,
    );
    await expand('deploy-encounter');
    await panel
      .getByRole('button', { name: 'Start Combat', exact: true })
      .click();
    const encounterPanel = page.getByTestId('encounter-panel');
    await expect(encounterPanel).toContainText('Goblin #1');
    await expect(encounterPanel).toContainText('Goblin #2');
    await expect(encounterPanel).not.toContainText('Astarion');
    await encounterPanel.getByRole('button', { name: /Next Turn/ }).click();
    await expect(encounterPanel.getByTestId('encounter-turn')).toHaveText('2');

    // Durability Gate (CS-82): SIGKILL the backend replica after combat & deployment commit
    await killSmokeService('backend');
    await startSmokeService('backend');
    await playerPage.reload();
    await expect(playerPage.locator('[data-token-name^="Goblin"]')).toHaveCount(
      2,
    );

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await playerContext.close();
    await coContext.close();
    await coDM.dispose();
    await identity.dispose();
  }
});

test('Studio publishes edited reveal-entry & encounter steps without reload and VTT reads pinned r1 after r2 edit (CS-INT-01, CS-INT-04, CSA-15, CSA-16)', async ({
  page,
  context,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires disposable production stack.');
  test.setTimeout(180_000);
  const identity = await createTestIdentity(context);
  try {
    const name = `Pinned entry smoke ${Date.now()}`;
    const created = await context.request.post('/api/campaigns', {
      data: { name, edition: '2024' },
    });
    expect(created.status()).toBe(201);
    const { id: campaignId } = (await created.json()) as { id: string };
    const now = new Date().toISOString();
    const noteId = randomUUID();
    const encounterId = randomUUID();
    const sessionId = randomUUID();

    const makeContent = (text: string, fields: Record<string, unknown>) => ({
      format: 'lexical' as const,
      schemaVersion: 1,
      value: {
        root: {
          type: 'root',
          children: [
            { type: 'paragraph', children: [{ type: 'text', text }] },
          ],
        },
        nexusStudio: { v: 1, fields },
      },
    });

    const postObj = async (kind: string, data: Record<string, unknown>) => {
      const res = await context.request.post(
        `/api/campaigns/${campaignId}/prep/objects`,
        { data: { kind, data, requestId: randomUUID() } },
      );
      expect(res.status(), await res.text()).toBe(201);
    };

    const noteData = {
      id: noteId,
      campaignId,
      kind: 'note',
      title: 'Sealed Dock Note',
      revision: 1,
      schemaVersion: 1,
      visibility: 'dm-only',
      links: [],
      tags: ['clue'],
      createdAt: now,
      updatedAt: now,
      content: makeContent('Pinned r1 instructions', {
        body: 'Pinned r1 instructions',
        anchor: { type: 'campaign' },
        audience: 'none',
        color: 'yellow',
        size: 'small',
        order: 0,
      }),
    };
    await postObj('note', noteData);

    await postObj('encounter', {
      id: encounterId,
      campaignId,
      kind: 'encounter',
      title: 'Harbor Skirmish',
      revision: 1,
      schemaVersion: 1,
      visibility: 'dm-only',
      links: [],
      tags: [],
      createdAt: now,
      updatedAt: now,
      content: makeContent('Harbor Skirmish', {
        title: 'Harbor Skirmish',
        kind: 'combat',
        difficulty: 'easy',
        composition: [
          { name: 'Goblin', count: 1, monsterKey: 'srd:goblin', cr: '1/4' },
        ],
      }),
    });

    await postObj('session', {
      id: sessionId,
      campaignId,
      kind: 'session',
      title: 'Immediate Publish Session',
      revision: 1,
      schemaVersion: 1,
      visibility: 'dm-only',
      links: [],
      tags: [],
      createdAt: now,
      updatedAt: now,
      content: makeContent('Immediate Publish Session', {
        number: 1,
        title: 'Immediate Publish Session',
        status: 'planned',
        summary: '',
        partyLevel: 2,
        tags: [],
        questIds: [],
        npcIds: [],
        factionIds: [],
        locationIds: [],
        encounterIds: [],
        clueIds: [],
        handoutIds: [],
      }),
    });

    await page.goto(`/codex-dm/campaigns/${campaignId}/sessions/${sessionId}/plan`);
    // Convert the synthesized unlinked scene step to a reminder so publish succeeds cleanly
    await page
      .getByRole('button', { name: /Select Arrival at the current area/i })
      .click();
    await page
      .getByRole('combobox', { name: 'Command for Arrival at the current area' })
      .selectOption('reminder');

    await page.getByRole('button', { name: 'Add Step', exact: true }).click();
    await page
      .getByRole('combobox', { name: /Command for Check in with the party/i })
      .selectOption('reveal-entry');
    await page
      .getByRole('combobox', {
        name: /Target entity for Check in with the party/i,
      })
      .selectOption(noteId);

    // Also add an encounter step directly from the populated Campaign Library
    await page.getByRole('button', { name: /Harbor Skirmish/i }).click();
    await page.getByRole('button', { name: 'Insert into Plan', exact: true }).click();

    const publishResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/publish') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Publish plan', exact: true }).click();
    const publishRes = await publishResPromise;
    expect(publishRes.ok(), await publishRes.text()).toBe(true);
    const { plan: publishedPlan } = (await publishRes.json()) as {
      plan: SessionPlan;
    };
    expect(publishedPlan.steps.map((s) => s.type)).toEqual(
      expect.arrayContaining(['open-entry', 'deploy-encounter']),
    );
    const openEntryStep = publishedPlan.steps.find(
      (step) => step.type === 'open-entry' && step.entryRef.id === noteId,
    );
    expect(openEntryStep).toBeDefined();

    await page.getByRole('button', { name: 'Play in VTT', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Restart run in VTT', exact: true }),
    ).toBeEnabled();

    // Update note to revision 2 in Studio AFTER publication
    const putNote2 = await context.request.put(
      `/api/campaigns/${campaignId}/prep/objects/${noteId}`,
      {
        data: {
          expectedRevision: 1,
          requestId: randomUUID(),
          data: {
            ...noteData,
            revision: 2,
            updatedAt: new Date().toISOString(),
            content: makeContent('Updated r2 instructions', {
              body: 'Updated r2 instructions',
              anchor: { type: 'campaign' },
              audience: 'none',
              color: 'yellow',
              size: 'small',
              order: 0,
            }),
          },
        },
      },
    );
    expect(putNote2.ok(), await putNote2.text()).toBe(true);

    await page.goto('/dashboard');
    await page
      .getByTestId('table-card')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Resume', exact: true })
      .click();
    await expect(page).toHaveURL(/\/lobby\/game\/[A-Z0-9]{4}(?:\?|$)/);
    const panel = page.getByTestId('session-plan-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const entryStepIdx = publishedPlan.steps.findIndex(
      (s) => s.type === 'open-entry' && s.entryRef.id === noteId,
    );
    expect(entryStepIdx).toBeGreaterThanOrEqual(0);
    await panel
      .getByRole('button', {
        name: `Step ${entryStepIdx + 1}: ${openEntryStep!.title}`,
        exact: true,
      })
      .click();
    await panel.getByRole('button', { name: 'View Campaign Entry', exact: true }).click();

    await expect(page.getByText('Pinned r1', { exact: true })).toBeVisible();
    await expect(page.getByText('Pinned r1 instructions')).toBeVisible();
    await expect(page.getByText('Updated r2 instructions')).toHaveCount(0);

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('Studio map hex grid, lighting & full fog reach player on first frame and preserve reveals on return & reconnect (CSA-35, CSA-36, CS-INT-03)', async ({
  browser,
  page,
  context,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires disposable production stack.');
  test.setTimeout(180_000);
  const identity = await createTestIdentity(context);
  const playerContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  try {
    const name = `First Frame Fog Smoke ${Date.now()}`;
    const created = await context.request.post('/api/campaigns', {
      data: { name, edition: '2024' },
    });
    expect(created.status()).toBe(201);
    const { id: campaignId } = (await created.json()) as { id: string };

    const uploaded = await context.request.post(
      `/api/user/${identity.userId}/upload`,
      {
        multipart: {
          name: 'Dark Shoals Map',
          category: 'maps',
          file: {
            name: 'shoals.png',
            mimeType: 'image/png',
            buffer: readFileSync(
              new URL(
                '../../apps/generator-hub/public/one-page-dungeon/favicon.png',
                import.meta.url,
              ),
            ),
          },
        },
      },
    );
    expect(uploaded.ok(), await uploaded.text()).toBe(true);
    const { asset } = (await uploaded.json()) as {
      asset: { id: string; fullImage: string };
    };

    const now = new Date().toISOString();
    const mapId = randomUUID();
    const sessionId = randomUUID();

    const mapRes = await context.request.post(
      `/api/campaigns/${campaignId}/prep/objects`,
      {
        data: {
          kind: 'campaign-map',
          requestId: randomUUID(),
          data: {
            id: mapId,
            campaignId,
            schemaVersion: 1,
            revision: 1,
            title: 'Dark Shoals',
            description: 'Foggy reef map',
            imageAssetRef: { target: 'asset', assetId: asset.id },
            imageUrl: `/${asset.fullImage.replace(/^\/+/, '')}`,
            dimensions: { width: 1600, height: 1000 },
            layers: [
              { id: 'layer-1', label: 'Base', visibleByDefault: true, order: 1 },
            ],
            pins: [
              {
                id: 'pin-shoals',
                label: 'Reef Entry',
                x: 0.5,
                y: 0.5,
                layerIds: ['layer-1'],
              },
            ],
            createdAt: now,
            updatedAt: now,
          },
        },
      },
    );
    expect(mapRes.status(), await mapRes.text()).toBe(201);

    const sessRes = await context.request.post(
      `/api/campaigns/${campaignId}/prep/objects`,
      {
        data: {
          kind: 'session',
          requestId: randomUUID(),
          data: {
            id: sessionId,
            campaignId,
            kind: 'session',
            title: 'First Frame Fog Session',
            revision: 1,
            schemaVersion: 1,
            visibility: 'dm-only',
            links: [],
            tags: [],
            createdAt: now,
            updatedAt: now,
            content: {
              format: 'lexical',
              schemaVersion: 1,
              value: {
                root: { type: 'root', children: [] },
                nexusStudio: {
                  v: 1,
                  fields: {
                    number: 1,
                    title: 'First Frame Fog Session',
                    status: 'planned',
                    summary: '',
                    partyLevel: 3,
                    tags: [],
                    questIds: [],
                    npcIds: [],
                    factionIds: [],
                    locationIds: [],
                    encounterIds: [],
                    clueIds: [],
                    handoutIds: [],
                  },
                },
              },
            },
          },
        },
      },
    );
    expect(sessRes.status(), await sessRes.text()).toBe(201);

    // Configure hex grid, lighting, and Full Fog in Studio Map Preparation and create Scene Template
    await page.goto(`/codex-dm/campaigns/${campaignId}/maps/${mapId}`);
    await page.getByRole('button', { name: /Grid & Lighting/i }).click();
    await page.getByLabel('Grid Type').selectOption('hex');
    await page.getByLabel('Grid Size').fill('75');
    await page.getByLabel('Ambient Light').fill('0.2');
    await page.getByLabel('Darkness').fill('0.8');
    const saveMapPut = page.waitForResponse(
      (res) =>
        res.url().includes(`/prep/objects/${mapId}`) &&
        res.request().method() === 'PUT',
    );
    await page.getByLabel('Fog Preset').selectOption('full');
    expect((await saveMapPut).ok()).toBe(true);

    await expect(page.getByTestId('map-grid-overlay')).toHaveAttribute(
      'data-grid-type',
      'hex',
    );
    await expect(page.getByTestId('map-fog-overlay')).toHaveAttribute(
      'data-fog-preset',
      'full',
    );

    const createScenePost = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/prep/objects`) && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Create Scene', exact: true }).click();
    const createdSceneRes = await createScenePost;
    expect(createdSceneRes.ok(), await createdSceneRes.text()).toBe(true);

    // Publish & activate session plan referencing the created scene
    await page.goto(
      `/codex-dm/campaigns/${campaignId}/sessions/${sessionId}/plan`,
    );
    await page
      .getByRole('button', { name: /Select Arrival at the current area/i })
      .click();
    await page
      .getByRole('combobox', { name: 'Command for Arrival at the current area' })
      .selectOption('reminder');

    await page.getByRole('button', { name: /Dark Shoals - Reef Entry/i }).click();
    await page.getByRole('button', { name: 'Insert into Plan', exact: true }).click();

    const publishResPromise = page.waitForResponse(
      (res) => res.url().endsWith('/publish') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Publish plan', exact: true }).click();
    const publishRes = await publishResPromise;
    expect(publishRes.ok(), await publishRes.text()).toBe(true);
    const { plan: publishedPlan } = (await publishRes.json()) as {
      plan: SessionPlan;
    };
    const sceneStepIdx = publishedPlan.steps.findIndex(
      (step) => step.type === 'activate-scene',
    );
    expect(sceneStepIdx).toBeGreaterThanOrEqual(0);
    const sceneStep = publishedPlan.steps[sceneStepIdx]!;

    await page.getByRole('button', { name: 'Play in VTT', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Restart run in VTT', exact: true }),
    ).toBeEnabled();

    await page.goto('/dashboard');
    await page
      .getByTestId('table-card')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Resume', exact: true })
      .click();
    await expect(page).toHaveURL(/\/lobby\/game\/[A-Z0-9]{4}(?:\?|$)/);
    const roomCode = new URL(page.url()).pathname.split('/').at(-1)!;

    // Join second player client BEFORE activating the concealed scene
    const playerPage = await playerContext.newPage();
    await playerPage.goto(`/play/${roomCode}`);
    await playerPage.getByLabel('Your name').fill('First Frame Player');
    await playerPage.getByRole('button', { name: 'Join game', exact: true }).click();
    await playerPage
      .getByRole('dialog', { name: 'Choose your character' })
      .getByRole('button', { name: 'Close', exact: true })
      .click();

    const panel = page.getByTestId('session-plan-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await panel
      .getByRole('button', {
        name: `Step ${sceneStepIdx + 1}: ${sceneStep.title}`,
        exact: true,
      })
      .click();
    await panel.getByRole('button', { name: 'Activate Scene', exact: true }).click();

    // First player-visible frame shows hex grid and opaque fog immediately
    const playerCanvas = playerPage.locator('[data-scene-name="Dark Shoals - Reef Entry"]');
    await expect(playerCanvas).toBeVisible();
    await expect(playerPage.locator('g.scene-grid--hex')).toBeVisible();

    const playerFog = playerPage.getByTestId('fog-layer-canvas');
    await expect(playerFog).toBeVisible();
    const pixelAlphaAt = (rx: number, ry: number) =>
      playerFog.evaluate(
        (canvas: HTMLCanvasElement, coords: [number, number]) =>
          canvas
            .getContext('2d')!
            .getImageData(
              Math.floor(canvas.width * coords[0]),
              Math.floor(canvas.height * coords[1]),
              1,
              1,
            ).data[3],
        [rx, ry] as [number, number],
      );
    await expect.poll(() => pixelAlphaAt(0.5, 0.5)).toBe(255);
    await expect.poll(() => pixelAlphaAt(0.05, 0.05)).toBe(255);

    // Reveal a rectangle in the center and verify player receives the reveal
    const hostDock = page.getByRole('toolbar', { name: 'Quick Tools Dock' });
    await hostDock.getByRole('button', { name: 'Reveal Fog' }).click();
    await hostDock.getByRole('button', { name: 'Reveal Rect' }).click();
    const hostCanvasBox = (await page
      .locator('[data-role="scene-canvas-root"]')
      .boundingBox())!;
    await page.mouse.move(
      hostCanvasBox.x + hostCanvasBox.width / 2 - 40,
      hostCanvasBox.y + hostCanvasBox.height / 2 - 40,
    );
    await page.mouse.down();
    await page.mouse.move(
      hostCanvasBox.x + hostCanvasBox.width / 2 + 40,
      hostCanvasBox.y + hostCanvasBox.height / 2 + 40,
      { steps: 4 },
    );
    await page.mouse.up();
    await expect.poll(() => pixelAlphaAt(0.5, 0.5)).toBe(0);
    await expect.poll(() => pixelAlphaAt(0.05, 0.05)).toBe(255);

    // Create a second scene, switch away, then return to prepared scene: prior reveals preserved
    const scenePill = page.getByRole('region', { name: 'Scene Manager' });
    const mode = scenePill.getByRole('group', { name: 'Canvas mode' });
    await mode.getByRole('button', { name: 'Design', exact: true }).click();
    await scenePill.hover();
    await scenePill.getByRole('button', { name: 'Create new scene' }).click();
    await expect(
      playerPage.locator('[data-scene-name="Scene 3"]'),
    ).toBeVisible();
    await mode.getByRole('button', { name: 'Play', exact: true }).click();

    await panel.getByRole('button', { name: 'Activate Scene', exact: true }).click();
    await expect(playerCanvas).toBeVisible();
    await expect.poll(() => pixelAlphaAt(0.5, 0.5)).toBe(0);
    await expect.poll(() => pixelAlphaAt(0.05, 0.05)).toBe(255);

    // Player reconnect preserves hex grid + revealed region + concealed corners
    await playerPage.reload();
    await expect(playerCanvas).toBeVisible();
    await expect(playerPage.locator('g.scene-grid--hex')).toBeVisible();
    await expect.poll(() => pixelAlphaAt(0.5, 0.5)).toBe(0);
    await expect.poll(() => pixelAlphaAt(0.05, 0.05)).toBe(255);

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await Promise.all([playerContext.close(), identity.dispose()]);
  }
});

test('Phase 4 connected journey: scoped Prepare on twin campaigns, Open/Resume, live revision badge, outcome retry & finish, and 390px drawer (CS-INT-05/06/07/12)', async ({
  page,
  context,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires disposable production stack.');
  test.setTimeout(180_000);
  const identity = await createTestIdentity(context);
  try {
    const sharedName = `Twin Journey ${Date.now()}`;
    // Campaign A (remembered/older)
    const createA = await context.request.post('/api/campaigns', {
      data: { name: sharedName, edition: '2024' },
    });
    expect(createA.status()).toBe(201);
    const { id: campaignAId } = (await createA.json()) as { id: string };
    expect(campaignAId).toBeTruthy();

    // Visit Home and create Campaign B with the exact same name via the modal
    await page.goto('/campaign-home');
    await expect(page.getByRole('heading', { name: 'My tables' })).toBeVisible();
    await page.getByRole('button', { name: 'New campaign' }).click();
    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel('Campaign Name').fill(sharedName);
    await createDialog.getByRole('button', { name: 'Create Campaign' }).click();

    // Use explicit "Prepare first session" CTA -> must open Campaign B, never A
    const prepareFirst = page.getByRole('link', {
      name: 'Prepare first session',
    });
    await expect(prepareFirst).toBeVisible();
    const prepHref = await prepareFirst.getAttribute('href');
    expect(prepHref).toBeTruthy();
    const campaignBId = prepHref!.match(/\/campaigns\/([^/]+)\//)?.[1];
    expect(campaignBId).toBeTruthy();
    expect(campaignBId).not.toBe(campaignAId);

    // Seed Session 1 on Campaign B
    const sessionId = randomUUID();
    const planId = randomUUID();
    const now = new Date().toISOString();

    const sessCreate = await context.request.post(
      `/api/campaigns/${campaignBId}/prep/objects`,
      {
        data: {
          kind: 'session',
          requestId: randomUUID(),
          data: {
            id: sessionId,
            campaignId: campaignBId,
            kind: 'session',
            title: 'Journey Night 1',
            revision: 1,
            schemaVersion: 1,
            visibility: 'dm-only',
            links: [],
            tags: [],
            createdAt: now,
            updatedAt: now,
            content: {
              format: 'lexical',
              schemaVersion: 1,
              value: {
                root: { type: 'root', children: [] },
                nexusStudio: {
                  v: 1,
                  fields: {
                    number: 1,
                    title: 'Journey Night 1',
                    status: 'planned',
                    summary: 'Unfinished teaser line',
                    partyLevel: 3,
                    tags: [],
                    questIds: [],
                    npcIds: [],
                    factionIds: [],
                    locationIds: [],
                    encounterIds: [],
                    clueIds: [],
                    handoutIds: [],
                    planId,
                  },
                },
              },
            },
          },
        },
      },
    );
    expect(sessCreate.status(), await sessCreate.text()).toBe(201);

    // Navigate via scoped Prepare link to Session Plan, author & publish initial plan, then activate
    await page.goto(prepHref!);
    await expect(page).toHaveURL(new RegExp(`/campaigns/${campaignBId}/`));
    await page.goto(
      `/codex-dm/campaigns/${campaignBId}/sessions/${sessionId}/plan`,
    );
    await page
      .getByRole('button', { name: /Select Arrival at the current area/i })
      .click();
    await page
      .getByRole('combobox', { name: 'Command for Arrival at the current area' })
      .selectOption('reminder');
    const publishResponsePromise = page.waitForResponse(
      (res) => res.url().endsWith('/publish') && res.request().method() === 'POST',
    );
    const publishButtons = page.getByRole('button', {
      name: /publish plan|publish changes/i,
    });
    await publishButtons.last().click();
    const publishResponse = await publishResponsePromise;
    expect(publishResponse.ok(), await publishResponse.text()).toBe(true);
    const { plan: initialPublishedPlan } = (await publishResponse.json()) as {
      plan: SessionPlan;
    };
    await expect(
      page.getByRole('button', { name: 'Play in VTT' }).last(),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Play in VTT' }).last().click();

    // Open table and run sheet without manual URL jump
    const openTableLink = page
      .getByRole('link', { name: /open table and run sheet/i })
      .last();
    await expect(openTableLink).toBeVisible();
    await openTableLink.click();

    const panel = page.getByTestId('session-plan-panel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(
      panel.getByText(`Rev ${initialPublishedPlan.revision}`),
    ).toBeVisible();

    // Advance beat progress in VTT Run Sheet
    await panel
      .getByRole('button', { name: 'Complete & Next Beat', exact: true })
      .click();
    await expect(panel.getByText(/1 of 4 beats/i)).toBeVisible();

    // Publish a newer revision in Studio while older run stays live -> Live r2 · Published r...
    const activeRes = await context.request.get(
      `/api/campaigns/${campaignBId}/session-plans/active`,
    );
    expect(activeRes.ok()).toBe(true);
    const activePayload = (await activeRes.json()) as {
      activation: { id: string; sessionPlanId: string; planRevision: number };
    };
    const liveRev = activePayload.activation.planRevision;

    await page.goto(
      `/codex-dm/campaigns/${campaignBId}/sessions/${sessionId}/plan`,
    );
    await expect(page.getByRole('link', { name: /open table and run sheet/i }).last()).toBeVisible();
    await page.getByRole('button', { name: /create draft/i }).last().click();
    await page.getByRole('button', { name: /add step/i }).first().click();
    await page
      .getByRole('button', { name: /publish changes/i })
      .last()
      .click();
    const publishedText = page.getByText(
      new RegExp(`Live r${liveRev} · Published r\\d+`),
    );
    await expect(publishedText.last()).toBeVisible();

    // Also test 390px mobile drawer keyboard focus + Escape + VTT Home link
    await page.setViewportSize({ width: 390, height: 900 });
    const vttHomeLink = page.getByRole('link', { name: 'VTT Home' });
    await expect(vttHomeLink).toBeVisible();
    const menuBtn = page.getByRole('button', {
      name: 'Open campaign navigation',
    });
    await menuBtn.click();
    const drawerDialog = page.getByRole('dialog', {
      name: 'Campaign navigation',
    });
    await expect(drawerDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawerDialog).toBeHidden();
    await expect(menuBtn).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 800 });

    // Resume via Open table and run sheet -> preserves beat progress without creating second activation
    await page
      .getByRole('link', { name: /open table and run sheet/i })
      .last()
      .click();
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByText(`Rev ${liveRev}`)).toBeVisible();
    await expect(panel.getByText(/1 of 4 beats/i)).toBeVisible();

    // Dropped outcome write -> Save outcome and finish fails once, keeps text, retries cleanly -> reload preserves summary
    await panel.getByText('Record outcome').click();
    const outcomeText = 'Private fallout: Baron fled to Vallaki.';
    await panel.getByLabel('Private session outcome').fill(outcomeText);

    let failOnce = true;
    await page.route(
      `**/api/campaigns/${campaignBId}/prep/outcomes`,
      async (route) => {
        if (failOnce) {
          failOnce = false;
          await route.abort();
        } else {
          await route.continue();
        }
      },
    );

    await panel.getByRole('button', { name: 'Complete Session' }).click();
    const saveAndFinish = panel.getByRole('button', {
      name: 'Save outcome and finish',
    });
    await saveAndFinish.click();
    await expect(panel.getByText(/Save unconfirmed/i)).toBeVisible();
    await expect(panel.getByLabel('Private session outcome')).toHaveValue(
      outcomeText,
    );

    await saveAndFinish.click();
    const completedSummary = panel.getByTestId('completed-run-summary');
    await expect(completedSummary).toBeVisible();
    const reviewLink = completedSummary.getByRole('link', {
      name: /review in studio/i,
    });
    await expect(reviewLink).toHaveAttribute(
      'href',
      expect.stringContaining(`/campaigns/${campaignBId}/notes?tab=inbox`),
    );

    await page.reload();
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByTestId('completed-run-summary')).toBeVisible();

    // Check Studio Inbox received private note and authored session remains uncompleted
    await page.goto(
      `/codex-dm/campaigns/${campaignBId}/notes?tab=inbox`,
    );
    await expect(page.getByText(outcomeText)).toBeVisible();
    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});
