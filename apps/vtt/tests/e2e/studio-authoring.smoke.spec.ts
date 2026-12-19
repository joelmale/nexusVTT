import { randomUUID } from 'node:crypto';
import { campaignEntrySchema, type CampaignEntry } from '@nexus/game-contracts';
import { expect, test } from './support/diagnostics';
import { hasManagedSmokeStack } from './support/stack';

import { createTestIdentity } from './support/testIdentity';

test('Studio authors and reloads a session through real persistence', async ({
  context,
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  const identity = await createTestIdentity(context);
  try {
    const response = await context.request.post('/api/campaigns', {
      data: {
        name: 'Studio authoring smoke',
        edition: '2014',
        mode: 'one-shot',
        mood: 'parchment',
      },
    });
    expect(response.status()).toBe(201);
    const campaign: { id: string } = await response.json();
    await page.goto(`/codex-dm/campaigns/${campaign.id}/sessions`);
    await page
      .getByRole('button', { name: /Plan a session/i })
      .first()
      .click();
    await page
      .getByLabel('Session Title', { exact: true })
      .fill('A persisted session');
    await page.getByRole('button', { name: /Run-Sheet Beats/ }).click();
    await page
      .getByRole('button', { name: 'Add Custom Run-Sheet Beat', exact: true })
      .click();
    // This note-only journey needs no map assets; choose note beats in the real planner.
    const beatKinds = page.getByRole('combobox').filter({
      has: page.getByRole('option', { name: 'Atmospheric Scene', exact: true }),
    });
    for (const selector of await beatKinds.all())
      await selector.selectOption('note');
    await page.getByRole('button', { name: 'Save & Open Run Sheet' }).click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}\/plan$/);
    await page.getByRole('tab', { name: 'Session Notes', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Session Notes', exact: true })
      .fill('Private notes survive a fresh navigation.');
    const saveResponse = page.waitForResponse(
      (response) =>
        response.url().includes('/authoring') &&
        response.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Save draft', exact: true }).click();
    expect((await saveResponse).ok()).toBe(true);
    await page.reload();
    await page.getByRole('tab', { name: 'Session Notes', exact: true }).click();
    await expect(
      page.getByRole('textbox', { name: 'Session Notes', exact: true }),
    ).toHaveValue('Private notes survive a fresh navigation.');
    await page.getByRole('tab', { name: 'Run Sheet', exact: true }).click();
    await page.getByRole('button', { name: 'Add Step', exact: true }).click();
    const publishedResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/publish') &&
        response.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Publish plan', exact: true })
      .click();
    const published = await publishedResponse;
    expect(
      await published.text(),
      'Publication should succeed against real persistence',
    ).toBeTruthy();
    expect(published.ok()).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Play in VTT', exact: true }),
    ).toBeEnabled();
    const activatedResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/activate') &&
        response.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Play in VTT', exact: true })
      .click();
    expect((await activatedResponse).ok()).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Restart run in VTT', exact: true }),
    ).toBeEnabled();
    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('Studio toolkit persists compendium items with a holder, inbox notes, and object pins', async ({
  context,
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  const identity = await createTestIdentity(context);
  try {
    const campaignRes = await context.request.post('/api/campaigns', {
      data: {
        name: 'Studio Toolkit Persistence Smoke',
        edition: '2024',
        mode: 'campaign',
        mood: 'parchment',
      },
    });
    expect(campaignRes.status()).toBe(201);
    const campaign: { id: string } = await campaignRes.json();

    const createEntry = async (
      kind: CampaignEntry['kind'],
      title: string,
      fields: Record<string, unknown>,
    ): Promise<CampaignEntry> => {
      const timestamp = new Date().toISOString();
      const data = campaignEntrySchema.parse({
        id: randomUUID(),
        campaignId: campaign.id,
        revision: 1,
        schemaVersion: 1,
        kind,
        title,
        visibility: 'dm-only',
        content: {
          format: 'lexical',
          schemaVersion: 1,
          value: {
            root: { type: 'root', children: [] },
            nexusStudio: { v: 1, fields },
          },
        },
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      const response = await context.request.post(
        `/api/campaigns/${campaign.id}/prep/objects`,
        { data: { kind, requestId: randomUUID(), data } },
      );
      expect(response.status(), await response.text()).toBe(201);
      return campaignEntrySchema.parse((await response.json()).data);
    };

    const npc = await createEntry('npc', 'Captain Valen', {
      role: 'Town Guard Captain',
      ancestry: 'Human',
    });

    // 2. Toggle pin on NPC (CS-64)
    const pinRes = await context.request.post(
      `/api/campaigns/${campaign.id}/prep/objects/${npc.id}/pin`,
      {
        data: { pinned: true },
      },
    );
    expect(pinRes.ok()).toBe(true);

    // 3. Create compendium item assigned to holder (CS-01, CS-02)
    const item = await createEntry('item', 'Moonblade', {
      itemType: 'weapon',
      requiresAttunement: true,
      holder: { kind: 'npc', id: npc.id },
      valueGp: 5000,
      rarity: 'legendary',
    });

    // 4. Create inbox note (CS-65)
    const inbox = await createEntry(
      'inbox-note',
      'Secret rendezvous at the docks at midnight',
      {},
    );
    const inboxRes = await context.request.get(
      `/api/campaigns/${campaign.id}/prep/objects?kind=inbox-note`,
    );
    expect(inboxRes.status(), await inboxRes.text()).toBe(200);
    expect((await inboxRes.json()).objects).toContainEqual(
      expect.objectContaining({ id: inbox.id, title: inbox.title }),
    );

    // 5. Navigate to items section in UI and verify persisted entity with holder
    await page.goto(`/codex-dm/campaigns/${campaign.id}/items/${item.id}`);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Moonblade' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Captain Valen', exact: true }),
    ).toHaveAttribute(
      'href',
      `/codex-dm/campaigns/${campaign.id}/npcs/${npc.id}`,
    );

    await page.keyboard.press('Control+Shift+n');
    const capture = page.getByRole('dialog', { name: /Quick Capture/i });
    await capture
      .locator('#quick-capture-text')
      .fill('Mira Thorn\nowes the ferryman a silver lantern');
    await capture.locator('#quick-capture-target').selectOption('npc');
    await capture.getByRole('button', { name: /^Capture/ }).click();
    await expect(capture).toBeHidden();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Moonblade' }),
    ).toBeVisible();
    await page.keyboard.press('Control+k');
    await page
      .getByRole('combobox', { name: 'Search this campaign' })
      .fill('Mira Thorn');
    await page
      .getByRole('option')
      .filter({ hasText: /Mira Thorn.*NPC/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/npcs\//);
    await expect(page.getByText(/owes the ferryman/).first()).toBeVisible();

    // A signed export restores to an independent campaign. Retrying opens the same copy.
    const prep = '/api/campaigns/' + campaign.id + '/prep';
    const backup = await context.request.get(prep + '/backup');
    expect(backup.ok(), await backup.text()).toBe(true);
    const snapshot = await backup.json();
    const damaged = await context.request.post(prep + '/restore-copy', {
      data: { ...snapshot, signature: 'invalid' },
    });
    expect(damaged.status()).toBe(400);
    for (const reused of [false, true]) {
      const restored = await context.request.post(prep + '/restore-copy', {
        data: snapshot,
      });
      expect(restored.ok(), await restored.text()).toBe(true);
      expect(await restored.json()).toEqual({
        id: snapshot.snapshot.copyId,
        reused,
      });
    }
    const copyPrep = '/api/campaigns/' + snapshot.snapshot.copyId + '/prep';
    const copy = await (await context.request.get(copyPrep + '/backup')).json();
    expect(copy.snapshot.objects).toHaveLength(
      snapshot.snapshot.objects.length,
    );
    expect(copy.snapshot.pins).toHaveLength(1);
    expect(copy.snapshot.pins).not.toContain(npc.id);
    expect(JSON.stringify(copy.snapshot.revisions)).not.toContain(npc.id);

    // 6. Verify pin list reflects pinned NPC
    const pinsRes = await context.request.get(
      `/api/campaigns/${campaign.id}/prep/pins`,
    );
    expect(pinsRes.ok()).toBe(true);
    const pins: { pinnedObjectIds: string[] } = await pinsRes.json();
    expect(pins.pinnedObjectIds).toContain(npc.id);

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('SessionPlan reconciles 409 conflict without losing collaborator private notes (CS-INT-09)', async ({
  context,
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  const identity = await createTestIdentity(context);
  try {
    const campaignRes = await context.request.post('/api/campaigns', {
      data: { name: 'Two-writer conflict smoke', edition: '2024', mode: 'campaign' },
    });
    expect(campaignRes.status()).toBe(201);
    const campaign: { id: string } = await campaignRes.json();

    const sessionId = randomUUID();
    const planId = randomUUID();
    const now = new Date().toISOString();
    const initialPlan = {
      id: planId,
      sessionId,
      campaignId: campaign.id,
      title: 'Session 1 - Conflict Test',
      schemaVersion: 1,
      revision: 1,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      dependencies: [],
      steps: [
        {
          id: randomUUID(),
          title: 'Initial reminder',
          estimatedMinutes: 10,
          visibility: 'dm-only',
          track: 'main',
          type: 'reminder',
          text: 'Initial beat',
        },
      ],
      authoring: {
        version: 1,
        revision: 1,
        lastEdited: 'Dec 16, 2026',
        estimatedMinutes: 10,
        readiness: [],
        dependencies: [],
        notes: [],
        playerFacingSummary: '',
        attachments: [],
        defaultVisibility: 'dm-only',
        steps: [
          {
            id: randomUUID(),
            order: 1,
            kind: 'reminder',
            track: 'main',
            title: 'Initial reminder',
            durationMinutes: 10,
            visibility: 'dm-only',
            body: 'Initial beat',
          },
        ],
      },
    };
    const initialSession = campaignEntrySchema.parse({
      id: sessionId,
      campaignId: campaign.id,
      kind: 'session',
      title: 'Conflict Test',
      revision: 1,
      schemaVersion: 1,
      visibility: 'dm-only',
      content: {
        format: 'lexical',
        schemaVersion: 1,
        value: {
          root: { type: 'root', children: [] },
          nexusStudio: {
            v: 1,
            fields: {
              number: 1,
              title: 'Conflict Test',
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
              planId,
            },
          },
        },
      },
      createdAt: now,
      updatedAt: now,
    });

    const authoringPut1 = await context.request.put(
      `/api/campaigns/${campaign.id}/prep/sessions/${sessionId}/authoring`,
      {
        data: {
          session: initialSession,
          plan: initialPlan,
          requestId: randomUUID(),
        },
      },
    );
    expect(authoringPut1.ok(), await authoringPut1.text()).toBe(true);

    await page.goto(`/codex-dm/campaigns/${campaign.id}/sessions/${sessionId}/plan`);
    await page.getByRole('tab', { name: 'Player Facing', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Player Facing', exact: true })
      .fill('Owner player teaser');

    // Remote collaborator saves private notes r2 before owner clicks Save draft
    const authoringPut2 = await context.request.put(
      `/api/campaigns/${campaign.id}/prep/sessions/${sessionId}/authoring`,
      {
        data: {
          session: { ...initialSession, revision: 2, updatedAt: new Date().toISOString() },
          plan: {
            ...initialPlan,
            revision: 2,
            updatedAt: new Date().toISOString(),
            authoring: {
              ...initialPlan.authoring,
              revision: 2,
              notes: ['Private note from co-DM'],
            },
          },
          expectedSessionRevision: 1,
          expectedPlanRevision: 1,
          requestId: randomUUID(),
        },
      },
    );
    expect(authoringPut2.ok(), await authoringPut2.text()).toBe(true);

    await page.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Revision 3', exact: true }),
    ).toBeVisible();

    await page.reload();
    await page.getByRole('tab', { name: 'Session Notes', exact: true }).click();
    await expect(
      page.getByRole('textbox', { name: 'Session Notes', exact: true }),
    ).toHaveValue('Private note from co-DM');
    await page.getByRole('tab', { name: 'Player Facing', exact: true }).click();
    await expect(
      page.getByRole('textbox', { name: 'Player Facing', exact: true }),
    ).toHaveValue('Owner player teaser');

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('Studio persists encounter policies, quick-rolled NPC CR/portrait/alignment, and real revision history restore (CSA-26, CSA-27, CSA-42, CSA-43, CSA-49)', async ({
  context,
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  test.setTimeout(120_000);
  const identity = await createTestIdentity(context);
  try {
    const campaignRes = await context.request.post('/api/campaigns', {
      data: { name: 'Phase 2 Authoring Persistence Smoke', edition: '2024', mode: 'campaign' },
    });
    expect(campaignRes.status()).toBe(201);
    const campaign: { id: string } = await campaignRes.json();

    // 1. Encounter policies & spaced customName (CSA-26, CSA-27)
    await page.goto(`/codex-dm/campaigns/${campaign.id}/encounters`);
    await page.getByRole('button', { name: /Add encounter/i }).click();
    await page.getByLabel('Add encounter name', { exact: true }).fill('Pier Ambush');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Pier Ambush' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('HP Policy').selectOption('roll-on-deploy');
    await page.getByLabel('Initiative Policy').selectOption('group');
    await page.getByLabel('Find a monster').fill('goblin');
    await page.getByRole('button', { name: 'Add Goblin', exact: true }).click();
    const customNameInput = page.getByLabel('Custom name for Goblin');
    await customNameInput.fill('Goblin Boss');
    await page.getByLabel('Faction for Goblin').selectOption('neutral');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('HP Policy')).toHaveValue('roll-on-deploy');
    await expect(page.getByLabel('Initiative Policy')).toHaveValue('group');
    await expect(page.getByLabel('Custom name for Goblin')).toHaveValue('Goblin Boss');
    await expect(page.getByLabel('Faction for Goblin')).toHaveValue('neutral');

    // 2. Quick-rolled NPC alignment + portraitUrl + CR (CSA-42, CSA-43)
    await page.goto(`/codex-dm/campaigns/${campaign.id}/npcs`);
    await page.getByRole('button', { name: /Quick Roll NPC/i }).click();
    await page.getByRole('button', { name: 'Add to Campaign', exact: true }).click();
    await expect(page).toHaveURL(/\/npcs\/[^/]+$/);

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const editForm = page.getByRole('form', { name: 'Edit form' });
    const alignmentInput = editForm.getByLabel('Alignment');
    const rolledAlignment = await alignmentInput.inputValue();
    expect(rolledAlignment.trim()).not.toBe('');
    expect(rolledAlignment.trim()).not.toMatch(/^\d+$/);

    await editForm.getByLabel('Portrait URL').fill('https://cdn.example.com/npc.png');
    await editForm.getByLabel('CR', { exact: true }).fill('2');
    const npcPut = page.waitForResponse(
      (res) => res.url().includes('/prep/objects/') && res.request().method() === 'PUT',
    );
    await editForm.getByLabel('CR', { exact: true }).press('Tab');
    expect((await npcPut).ok()).toBe(true);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText('CR 2', { exact: true })).toBeVisible();
    await expect(
      page.locator('img[src="https://cdn.example.com/npc.png"]').first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(editForm.getByLabel('Alignment')).toHaveValue(rolledAlignment);

    // 3. Real revision history diff & restore (CSA-49)
    await page.goto(`/codex-dm/campaigns/${campaign.id}/world`);
    await page.getByRole('button', { name: /Add location/i }).click();
    await page.getByLabel('Add location name', { exact: true }).fill('Smuggler Cove');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Smuggler Cove' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Summary', exact: true }).fill('v1 rocky inlet');
    const putV2 = page.waitForResponse(
      (res) => res.url().includes('/prep/objects/') && res.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    expect((await putV2).ok()).toBe(true);
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Summary', exact: true }).fill('v2 fortified dock');
    const putV3 = page.waitForResponse(
      (res) => res.url().includes('/prep/objects/') && res.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    expect((await putV3).ok()).toBe(true);
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();

    await page.reload();
    const locationDetail = page.getByRole('article', { name: 'Smuggler Cove' });
    await expect(locationDetail.getByText('v2 fortified dock')).toBeVisible();

    await page.getByRole('button', { name: 'View revision history' }).click();
    const historyDialog = page.getByRole('dialog');
    await historyDialog.getByRole('button', { name: /Rev #2\b/ }).click();
    await expect(historyDialog.getByText('v1 rocky inlet')).toBeVisible();
    const restorePut = page.waitForResponse(
      (res) => res.url().includes('/prep/objects/') && res.request().method() === 'PUT',
    );
    await historyDialog.getByRole('button', { name: 'Restore Rev #2', exact: true }).click();
    expect((await restorePut).ok()).toBe(true);

    await page.reload();
    await expect(locationDetail.getByText('v1 rocky inlet')).toBeVisible();
    await expect(page.getByText('v2 fortified dock')).toHaveCount(0);

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('Studio enforces Parchment surface contrast and Player View security without trapping (CSA-04, CSA-44, CSA-52)', async ({
  context,
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  test.setTimeout(90_000);
  const identity = await createTestIdentity(context);
  try {
    // 1. Parchment theme contrast on sunken controls/tokens (CSA-04)
    await page.goto('/codex-dm/demo/ashes-of-veyra/items');
    await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
    const sunkenRgb = await page.evaluate(() => {
      const mood = document.documentElement.getAttribute('data-mood');
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--studio-surface-sunken)';
      document.body.appendChild(probe);
      const bg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { mood, bg };
    });
    expect(sunkenRgb.mood).toBe('parchment');
    const rgbMatch = sunkenRgb.bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    expect(rgbMatch).not.toBeNull();
    expect(Number(rgbMatch![1])).toBeGreaterThan(180);
    expect(Number(rgbMatch![2])).toBeGreaterThan(180);
    expect(Number(rgbMatch![3])).toBeGreaterThan(180);

    // 2. Factions Hidden Agenda hidden in Player View (CSA-52)
    await page.goto('/codex-dm/demo/ashes-of-veyra/factions/faction-harbor-watch');
    await expect(page.getByRole('heading', { level: 3, name: 'Hidden Agenda' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview what players see' }).click();
    await expect(page.getByRole('region', { name: 'Player view preview notice' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Hidden Agenda' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Exit player view preview' }).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Hidden Agenda' })).toBeVisible();

    // 3. Private note keeps Exit player view preview hoisted (CSA-44)
    await page.goto('/codex-dm/demo/ashes-of-veyra/notes/lore-azure-compact');
    await expect(page.getByRole('heading', { level: 2, name: 'The Azure Compact' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview what players see' }).click();
    const exitPreview = page.getByRole('button', { name: 'Exit player view preview' });
    await expect(exitPreview).toBeVisible();
    await exitPreview.click();
    await expect(page.getByRole('button', { name: 'Preview what players see' })).toBeVisible();

    // 4. Incomplete quest resolution stays hidden in Player View (CSA-52)
    const campaignRes = await context.request.post('/api/campaigns', {
      data: { name: 'Phase 5 Player View Smoke', edition: '2024', mode: 'campaign' },
    });
    expect(campaignRes.status()).toBe(201);
    const campaign: { id: string } = await campaignRes.json();
    await page.goto(`/codex-dm/campaigns/${campaign.id}/quests`);
    await page.getByRole('button', { name: /Add quest/i }).click();
    await page.getByLabel('Add quest name', { exact: true }).fill('Vault Key');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Vault Key' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Resolution').fill('Secret DM epilogue');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByText('Secret DM epilogue')).toBeVisible();

    await page.getByRole('button', { name: 'Preview what players see' }).click();
    await expect(page.getByRole('region', { name: 'Player view preview notice' })).toBeVisible();
    await expect(page.getByText('Secret DM epilogue')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Resolution' })).toHaveCount(0);

    expect(diagnostics.pageErrors).toEqual([]);
  } finally {
    await identity.dispose();
  }
});

test('MapPreparation fits iPad portrait (768x1024) without horizontal overflow and closes drawers on Escape (CSA-38)', async ({
  page,
  diagnostics,
}) => {
  test.skip(!hasManagedSmokeStack(), 'Requires npm run test:e2e.');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/codex-dm/demo/ashes-of-veyra/maps/map-glass-harbor');
  await expect(page.getByRole('button', { name: 'Layers' })).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(overflow).toBeLessThanOrEqual(768);

  const layersToggle = page.getByRole('button', { name: 'Layers' });
  await layersToggle.click();
  await expect(layersToggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(layersToggle).toHaveAttribute('aria-expanded', 'false');

  expect(diagnostics.pageErrors).toEqual([]);
});
