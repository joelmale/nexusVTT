import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addEncounterBeatToSessionPlan,
  deployEncounterToTable,
  getActiveSessionPlan,
  materializeEncounter,
  StudioApiError,
} from './studioApi';

const CAMPAIGN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ENCOUNTER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_PLAN_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SESSION_PLAN_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SCENE_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('studioApi', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls /prep/encounters/:id/materialize directly without hitting a 404 alias (CSA-24)', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith(`/prep/encounters/${ENCOUNTER_ID}/materialize`)) {
        return json({
          encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 2 },
          monsterCount: 2,
          created: true,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await materializeEncounter(CAMPAIGN_ID, ENCOUNTER_ID, []);
    expect(result.encounterRef).toEqual({
      kind: 'encounter',
      id: ENCOUNTER_ID,
      revision: 2,
    });
    expect(requestedUrls).toEqual([
      `/api/campaigns/${CAMPAIGN_ID}/prep/encounters/${ENCOUNTER_ID}/materialize`,
    ]);
  });

  it('uses authenticated ensureSession() id in deployEncounterToTable instead of studio-dm (CS-INT-02)', async () => {
    let sentCommand: Record<string, unknown> | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/users/profile') {
        return json({ id: 'owner-user-123' });
      }
      if (url === `/api/campaigns/${CAMPAIGN_ID}/commands`) {
        sentCommand = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json({ success: true, receipt: { id: 'cmd-receipt' } });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const result = await deployEncounterToTable(
      CAMPAIGN_ID,
      { kind: 'encounter', id: ENCOUNTER_ID, revision: 1 },
      SCENE_ID,
    );

    expect(result.success).toBe(true);
    expect(sentCommand?.issuerUserId).toBe('owner-user-123');
    expect(sentCommand?.issuerUserId).not.toBe('studio-dm');
    expect(sentCommand?.payload).toMatchObject({
      type: 'DeployEncounter',
      templateRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 1 },
      sceneId: SCENE_ID,
    });
  });

  it('returns null when no active session plan exists and throws StudioApiError on failures', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ error: 'Not found' }, 404))
      .mockResolvedValueOnce(json({ error: 'Server error', code: 'boom' }, 500));

    await expect(getActiveSessionPlan(CAMPAIGN_ID)).resolves.toBeNull();
    await expect(getActiveSessionPlan(CAMPAIGN_ID, 'sess-1')).rejects.toMatchObject({
      name: 'StudioApiError',
      status: 500,
      code: 'boom',
    });
    expect(new StudioApiError('msg', 400)).toBeInstanceOf(Error);
  });

  it('appends valid deploy-encounter steps across two draft sessions while preserving prior beats (CSA-25 / CS-INT-02)', async () => {
    const planStates = new Map<
      string,
      { revision: number; data: Record<string, unknown> }
    >([
      [
        SESSION_PLAN_A,
        {
          revision: 2,
          data: {
            id: SESSION_PLAN_A,
            campaignId: CAMPAIGN_ID,
            title: 'Session A',
            steps: [
              {
                id: 'existing-step-a',
                type: 'reminder',
                title: 'Opening Recap',
                estimatedMinutes: 5,
                visibility: 'dm-only',
                track: 'main',
                text: 'Recap last week',
              },
            ],
            dependencies: [],
          },
        },
      ],
      [
        SESSION_PLAN_B,
        {
          revision: 4,
          data: {
            id: SESSION_PLAN_B,
            campaignId: CAMPAIGN_ID,
            title: 'Session B',
            steps: [
              {
                id: 'existing-step-b',
                type: 'reminder',
                title: 'Arrival at Pier',
                estimatedMinutes: 10,
                visibility: 'players',
                track: 'main',
                text: 'Fog rolls in',
              },
            ],
            dependencies: [],
          },
        },
      ],
    ]);

    const puts: Array<{ path: string; body: Record<string, unknown> }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith(`/prep/encounters/${ENCOUNTER_ID}/materialize`)) {
        return json({
          encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 3 },
          monsterCount: 1,
          created: false,
        });
      }
      for (const planId of [SESSION_PLAN_A, SESSION_PLAN_B]) {
        const planPath = `/api/campaigns/${CAMPAIGN_ID}/prep/objects/${planId}`;
        if (url === planPath && (!init?.method || init.method === 'GET')) {
          const entry = planStates.get(planId)!;
          return json({
            object: {
              id: planId,
              kind: 'session-plan',
              currentRevision: entry.revision,
            },
            revision: { data: entry.data },
          });
        }
        if (url === planPath && init?.method === 'PUT') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          puts.push({ path: planPath, body });
          return json({ object: { id: planId, currentRevision: 99 } });
        }
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    await addEncounterBeatToSessionPlan(
      CAMPAIGN_ID,
      SESSION_PLAN_A,
      ENCOUNTER_ID,
      'Pier Ambush',
    );
    await addEncounterBeatToSessionPlan(
      CAMPAIGN_ID,
      SESSION_PLAN_B,
      ENCOUNTER_ID,
      'Pier Ambush',
    );

    expect(puts).toHaveLength(2);
    expect(puts[0]!.body).toMatchObject({
      expectedRevision: 2,
      requestId: expect.any(String),
      data: {
        revision: 3,
        steps: [
          expect.objectContaining({ id: 'existing-step-a' }),
          expect.objectContaining({
            type: 'deploy-encounter',
            title: 'Deploy: Pier Ambush',
            estimatedMinutes: 20,
            visibility: 'dm-only',
            track: 'main',
            encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 3 },
          }),
        ],
        dependencies: [
          {
            target: 'definition',
            ref: { kind: 'encounter', id: ENCOUNTER_ID, revision: 3 },
          },
        ],
      },
    });
    expect(puts[1]!.body).toMatchObject({
      expectedRevision: 4,
      requestId: expect.any(String),
      data: {
        revision: 5,
        steps: [
          expect.objectContaining({ id: 'existing-step-b' }),
          expect.objectContaining({
            type: 'deploy-encounter',
            title: 'Deploy: Pier Ambush',
            encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 3 },
          }),
        ],
      },
    });
  });

  it('rejects non-session-plan objects when appending an encounter beat', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/materialize')) {
        return json({
          encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 1 },
          monsterCount: 1,
          created: true,
        });
      }
      return json({
        object: { id: 'not-a-plan', kind: 'npc', currentRevision: 1 },
        revision: { data: {} },
      });
    });

    await expect(
      addEncounterBeatToSessionPlan(
        CAMPAIGN_ID,
        'not-a-plan',
        ENCOUNTER_ID,
        'Ambush',
      ),
    ).rejects.toThrow('Selected object is not a session plan.');
  });
});
