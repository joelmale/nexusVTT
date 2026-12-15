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
