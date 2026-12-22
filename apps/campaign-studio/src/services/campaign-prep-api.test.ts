import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  activateSessionPlan,
  AuthenticationRequiredError,
  createSceneTemplateFromMap,
  ensureSession,
  fetchSessionPlanStatus,
  MAP_IMAGE_MAX_BYTES,
  mapImageProblem,
  publishSessionPlan,
  PublishValidationError,
  uploadMapImage,
  type PublishSessionPlanInput,
} from './campaign-prep-api';

const CAMPAIGN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const input: PublishSessionPlanInput = {
  campaignId: CAMPAIGN_ID,
  campaignTitle: 'A Real Campaign',
  planTitle: 'Session 7 - Crossroads',
  revision: 1,
  steps: [
    {
      command: 'Reminder',
      durationMinutes: 5,
      id: 'main-step',
      title: 'Main objective',
      track: 'main',
      visibility: 'dm-only',
    },
    {
      command: 'Reminder',
      durationMinutes: 0,
      id: 'parallel-step',
      title: 'Keep an eye on the rival party',
      track: 'parallel',
      visibility: 'shared',
    },
  ],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('publishSessionPlan', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('publishes the edited tracks into the selected campaign', async () => {
    let revisedPlan: Record<string, unknown> | undefined;
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') {
          return json({ id: 'dm-1' });
        }
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') {
          return json({ assets: [] });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({
            objects: [
              {
                id: 'plan-1',
                kind: 'session-plan',
                title: input.planTitle,
                currentRevision: 1,
                status: 'draft',
              },
            ],
          });
        }
        if (path.endsWith('/prep/objects/plan-1/publish')) {
          const body = JSON.parse(String(requestInit?.body)) as {
            data: Record<string, unknown>;
          };
          revisedPlan = body.data;
          return json({
            published: true,
            plan: { id: 'plan-1', revision: 2, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      });

    const result = await publishSessionPlan(input);

    expect(result.plan.revision).toBe(2);
    expect(revisedPlan).toMatchObject({
      title: input.planTitle,
      steps: [
        expect.objectContaining({ title: 'Main objective', track: 'main' }),
        expect.objectContaining({
          title: 'Keep an eye on the rival party',
          track: 'parallel',
        }),
      ],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/campaigns/${CAMPAIGN_ID}/prep/objects/plan-1/publish`,
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('surfaces an authentication response as a useful error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ error: 'Authentication required' }, 401),
    );

    await expect(publishSessionPlan(input)).rejects.toThrow(
      'Authentication required',
    );
  });

  it('declares referenced steps in the plan dependency manifest', async () => {
    let createdPlan: Record<string, unknown> | undefined;
    const referencedInput: PublishSessionPlanInput = {
      ...input,
      steps: [
        {
          command: 'Open note',
          durationMinutes: 5,
          id: 'note-step',
          title: 'Read the warning',
          track: 'main',
          visibility: 'dm-only',
        },
        {
          handoutBody: 'The sealed gate will open at midnight.',
          command: 'Share handout',
          durationMinutes: 0,
          id: 'handout-step',
          title: 'Sealed warning',
          track: 'parallel',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/assets/custom-map-asset-456`) {
          return json({
            assetId: 'custom-map-asset-456',
            url: '/users/co-dm/custom-map.png',
            width: 1200,
            height: 800,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({ objects: [] });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          const body = JSON.parse(String(requestInit?.body)) as {
            data: Record<string, unknown>;
            kind: string;
          };
          if (body.kind === 'note') {
            return json({
              object: {
                id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                kind: 'note',
                title: 'Read the warning',
                currentRevision: 1,
                status: 'draft',
              },
            });
          }
          createdPlan = body.data;
          return json({
            object: {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path === '/api/user/dm-1/upload') {
          return json({
            asset: { id: 'handout-asset', name: 'Sealed warning' },
          });
        }
        if (path.endsWith('/publish')) {
          return json({
            published: true,
            plan: { id: 'plan-1', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan(referencedInput);

    expect(createdPlan).toMatchObject({
      dependencies: [
        {
          target: 'campaign-object',
          campaignId: CAMPAIGN_ID,
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          revision: 1,
        },
        { target: 'asset', assetId: 'handout-asset' },
      ],
    });
  });

  it('publishes an authored encounter step as a pinned deploy-encounter step', async () => {
    const ENCOUNTER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    let createdPlan: Record<string, unknown> | undefined;
    let materializeBody: Record<string, unknown> | undefined;
    const goblin = {
      key: 'srd:goblin',
      name: 'Goblin',
      cr: '1/4',
      ac: 15,
      hp: 7,
      speed: 30,
      abilities: [8, 14, 10, 10, 8, 8],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path.endsWith('/materialize')) {
          expect(path).toBe(
            `/api/campaigns/${CAMPAIGN_ID}/prep/encounters/${ENCOUNTER_ID}/materialize`,
          );
          materializeBody = JSON.parse(String(requestInit?.body));
          return json({
            encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 4 },
            monsterCount: 1,
            created: true,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({ objects: [] });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          createdPlan = (
            JSON.parse(String(requestInit?.body)) as {
              data: Record<string, unknown>;
            }
          ).data;
          return json({
            object: {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path.endsWith('/publish')) {
          return json({
            published: true,
            plan: { id: 'plan-1', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan({
      ...input,
      steps: [
        {
          command: 'Deploy encounter',
          durationMinutes: 30,
          encounterId: ENCOUNTER_ID,
          encounterMonsters: [goblin],
          id: 'enc-step',
          title: 'Dock ambush',
          track: 'main',
          visibility: 'dm-only',
        },
      ],
    });

    expect(materializeBody).toEqual({ monsters: [goblin] });
    const steps = (createdPlan as { steps: Record<string, unknown>[] }).steps;
    expect(steps[0]).toMatchObject({
      type: 'deploy-encounter',
      encounterRef: { kind: 'encounter', id: ENCOUNTER_ID, revision: 4 },
    });
    expect(steps).toHaveLength(1);
    expect(createdPlan).toMatchObject({
      dependencies: [
        {
          target: 'definition',
          ref: { kind: 'encounter', id: ENCOUNTER_ID, revision: 4 },
        },
      ],
    });
  });

  it('surfaces the first publish validation issue', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json(
        {
          published: false,
          validation: {
            issues: [
              {
                message:
                  'A session step dependency is absent from the plan manifest',
                path: 'steps.0',
              },
            ],
          },
        },
        422,
      ),
    );

    await expect(publishSessionPlan(input)).rejects.toThrow(
      'A session step dependency is absent from the plan manifest (steps.0)',
    );
  });
});

describe('ensureSession', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns profile when authenticated', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url) === '/api/users/profile') {
        return json({ id: 'user-42' });
      }
      throw new Error(`Unexpected url: ${url}`);
    });

    const profile = await ensureSession();
    expect(profile.id).toBe('user-42');
  });

  it('throws AuthenticationRequiredError on 401 in production and never calls login or register', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) => {
        if (String(url) === '/api/users/profile') {
          return json({ error: 'Unauthorized' }, 401);
        }
        return json({ ok: true });
      });

    await expect(ensureSession()).rejects.toThrow(AuthenticationRequiredError);
    // Must only have called /api/users/profile once, never /auth/login or /auth/register
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/users/profile',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('attempts dev bootstrap only when VITE_DEV_AUTH_BOOTSTRAP is explicitly enabled in dev mode', async () => {
    vi.stubEnv('VITE_DEV_AUTH_BOOTSTRAP', 'true');
    vi.stubEnv('VITE_DEV_AUTH_EMAIL', 'test-dm@nexus.local');
    vi.stubEnv('VITE_DEV_AUTH_PASSWORD', 'test-password');

    let profileCalls = 0;
    let loginCalled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url);
      if (path === '/api/users/profile') {
        profileCalls++;
        if (profileCalls === 1) {
          return json({ error: 'Unauthorized' }, 401);
        }
        return json({ id: 'bootstrapped-dm' });
      }
      if (path === '/auth/login') {
        loginCalled = true;
        const body = JSON.parse(String(init?.body));
        expect(body.email).toBe('test-dm@nexus.local');
        expect(body.password).toBe('test-password');
        return json({ success: true });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const profile = await ensureSession();
    expect(profile.id).toBe('bootstrapped-dm');
    expect(loginCalled).toBe(true);
    expect(profileCalls).toBe(2);
  });
});

describe('fetchSessionPlanStatus', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns draft status when no plan object exists for the campaign', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = String(url);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/campaigns')
        return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
      if (path.endsWith('/prep/objects?kind=session-plan'))
        return json({ objects: [] });
      throw new Error(`Unexpected path: ${path}`);
    });

    const status = await fetchSessionPlanStatus({
      campaignId: CAMPAIGN_ID,
      planTitle: input.planTitle,
    });

    expect(status).toEqual({
      campaignId: CAMPAIGN_ID,
      status: 'draft',
      published: false,
    });
  });

  it('hydrates ready status and revision when plan is published', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = String(url);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/campaigns')
        return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
      if (path.endsWith('/prep/objects?kind=session-plan')) {
        return json({
          objects: [
            {
              id: 'plan-101',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 4,
              status: 'ready',
            },
          ],
        });
      }
      if (path.endsWith('/session-plans/active')) {
        return json({
          activation: {
            id: 'act-1',
            sessionId: 'sess-12',
            sessionPlanId: 'plan-101',
            planRevision: 2,
            currentStepIndex: 3,
            status: 'active',
          },
          latestPublishedRevision: 4,
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const status = await fetchSessionPlanStatus({
      campaignId: CAMPAIGN_ID,
      planTitle: input.planTitle,
    });

    expect(status).toEqual({
      planId: 'plan-101',
      campaignId: CAMPAIGN_ID,
      status: 'ready',
      revision: 4,
      published: true,
      activeSessionId: 'sess-12',
      activeActivationId: 'act-1',
      pinnedRevision: 2,
      activeCurrentStepIndex: 3,
      latestPublishedRevision: 4,
      isActivated: true,
    });
  });

  it('recovers active run metadata from /activations on 409 conflict', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = String(url);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path.endsWith('/prep/objects?kind=session-plan')) {
        return json({
          objects: [
            {
              id: 'plan-101',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 4,
              status: 'ready',
            },
          ],
        });
      }
      if (path.endsWith('/session-plans/active')) {
        return json({ error: 'Multiple active runs' }, 409);
      }
      if (path.endsWith('/session-plans/activations')) {
        return json({
          activations: [
            {
              activation: {
                id: 'act-2',
                sessionPlanId: 'plan-101',
                planRevision: 2,
                sessionId: 'ROOM2',
                currentStepIndex: 4,
                status: 'active',
              },
              planTitle: input.planTitle,
              latestPublishedRevision: 4,
            },
          ],
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const status = await fetchSessionPlanStatus({
      campaignId: CAMPAIGN_ID,
      planTitle: input.planTitle,
    });

    expect(status.isActivated).toBe(true);
    expect(status.activeActivationId).toBe('act-2');
    expect(status.pinnedRevision).toBe(2);
    expect(status.latestPublishedRevision).toBe(4);
    expect(status.activeRuns).toHaveLength(1);
  });

  it('strips raw mention tokens from player-facing published notes, handouts, and reminders', async () => {
    let capturedNoteData: Record<string, unknown> | undefined;
    let capturedHandoutBlobText: string | undefined;
    let publishedPlan: Record<string, unknown> | undefined;

    const mentionInput: PublishSessionPlanInput = {
      ...input,
      steps: [
        {
          command: 'Open note',
          durationMinutes: 5,
          id: 'note-step',
          title: 'Letter from Mira',
          body: 'Meet @[Mira](ref:npc-1) at @[The Docks](ref:loc-1) before midnight.',
          track: 'main',
          visibility: 'shared',
        },
        {
          command: 'Share handout',
          durationMinutes: 0,
          id: 'handout-step',
          title: 'Handout Map',
          body: 'DM ONLY: introduce this map after the ambush.',
          handoutBody: 'Follow the trail to @[Sunken Spire](ref:loc-2).',
          track: 'main',
          visibility: 'shared',
        },
        {
          command: 'Reminder',
          durationMinutes: 2,
          id: 'reminder-step',
          title: 'Check on @[Veyra](ref:npc-2)',
          body: 'Remember that @[Veyra](ref:npc-2) is watching.',
          track: 'parallel',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/assets/custom-map-asset-456`) {
          return json({
            assetId: 'custom-map-asset-456',
            url: '/users/co-dm/custom-map.png',
            width: 1200,
            height: 800,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({ objects: [] });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          const body = JSON.parse(String(requestInit?.body)) as {
            data: Record<string, unknown>;
            kind: string;
          };
          if (body.kind === 'note') {
            capturedNoteData = body.data;
            return json({
              object: {
                id: 'note-uuid',
                kind: 'note',
                title: 'Letter from Mira',
                currentRevision: 1,
                status: 'draft',
              },
            });
          }
          publishedPlan = body.data;
          return json({
            object: {
              id: 'plan-uuid',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path === '/api/user/dm-1/upload') {
          const form = requestInit?.body as FormData;
          const file = form.get('file') as Blob;
          capturedHandoutBlobText = await new Promise<string>(
            (resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsText(file);
            },
          );
          return json({
            asset: { id: 'handout-asset', name: 'Handout Map' },
          });
        }
        if (path.endsWith('/publish')) {
          const body = JSON.parse(String(requestInit?.body)) as {
            data?: Record<string, unknown>;
          };
          if (body.data) publishedPlan = body.data;
          return json({
            published: true,
            plan: { id: 'plan-uuid', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan(mentionInput);

    expect(capturedNoteData).toMatchObject({
      content: {
        value: {
          root: {
            children: [
              {
                children: [
                  {
                    type: 'text',
                    text: 'Meet Mira at The Docks before midnight.',
                  },
                ],
              },
            ],
          },
        },
      },
    });

    expect(capturedHandoutBlobText).toBe('Follow the trail to Sunken Spire.');

    const steps = publishedPlan?.steps as Array<{
      type: string;
      text?: string;
    }>;
    const reminderStep = steps.find((s) => s.type === 'reminder');
    expect(reminderStep?.text).toBe('Remember that Veyra is watching.');
  });
});

describe('activateSessionPlan', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('activates an already published plan directly without publishing a new revision', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, init) => {
        const path = String(url);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns')
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        if (path.endsWith('/prep/objects?kind=session-plan')) {
          return json({
            objects: [
              {
                id: 'plan-101',
                kind: 'session-plan',
                title: input.planTitle,
                currentRevision: 4,
                status: 'ready',
              },
            ],
          });
        }
        if (
          path ===
          `/api/campaigns/${CAMPAIGN_ID}/session-plans/plan-101/activate`
        ) {
          const body = JSON.parse(String(init?.body));
          expect(body.planRevision).toBe(4);
          return json({
            activation: {
              id: 'act-1',
              campaignId: CAMPAIGN_ID,
              sessionPlanId: 'plan-101',
              planRevision: 4,
              sessionId: 'sess-12',
              currentStepIndex: 0,
              status: 'active',
            },
            plan: { id: 'plan-101', revision: 4, status: 'ready' },
          });
        }
        throw new Error(`Unexpected path: ${path}`);
      });

    const result = await activateSessionPlan(input);

    expect(result.activation.planRevision).toBe(4);
    // Verify publish endpoint was NEVER called
    const calls = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(calls.some((url) => url.endsWith('/publish'))).toBe(false);
  });

  it('reuses an existing scene-template when step command is Activate scene', async () => {
    let publishedPlan: Record<string, unknown> | undefined;
    const sceneInput: PublishSessionPlanInput = {
      ...input,
      steps: [
        {
          command: 'Activate scene',
          durationMinutes: 10,
          id: 'scene-step',
          title: 'Glass Harbor Port',
          sceneTemplateId: 'scene-123',
          track: 'main',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/assets/custom-map-asset-456`) {
          return json({
            assetId: 'custom-map-asset-456',
            url: '/users/co-dm/custom-map.png',
            width: 1200,
            height: 800,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({
            objects: [
              {
                id: 'scene-123',
                kind: 'scene-template',
                title: 'Glass Harbor Port',
                currentRevision: 1,
                status: 'draft',
              },
              {
                id: 'plan-1',
                kind: 'session-plan',
                title: input.planTitle,
                currentRevision: 1,
                status: 'draft',
              },
            ],
          });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          return json({
            object: {
              id: 'plan-1',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path.endsWith('/publish')) {
          const body = JSON.parse(String(requestInit?.body)) as {
            data?: Record<string, unknown>;
          };
          publishedPlan = body.data;
          return json({
            published: true,
            plan: { id: 'plan-1', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan(sceneInput);

    expect(publishedPlan).toBeDefined();
    const steps = publishedPlan?.steps as Array<{
      type: string;
      sceneTemplateRef?: { id: string };
    }>;
    expect(steps[0]).toMatchObject({
      type: 'activate-scene',
      sceneTemplateRef: expect.objectContaining({ id: 'scene-123' }),
    });
  });

  it('creates a scene template from mapAssetId when step command is Activate scene', async () => {
    let createdScene: Record<string, unknown> | undefined;
    const sceneInput: PublishSessionPlanInput = {
      ...input,
      mapAssetId: 'custom-map-asset-456',
      steps: [
        {
          command: 'Activate scene',
          durationMinutes: 15,
          id: 'scene-step-2',
          title: 'Deep Caverns',
          track: 'main',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/assets/custom-map-asset-456`) {
          return json({
            assetId: 'custom-map-asset-456',
            url: '/users/co-dm/custom-map.png',
            width: 1200,
            height: 800,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({ objects: [] });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          const body = JSON.parse(String(requestInit?.body)) as {
            kind: string;
            data: Record<string, unknown>;
          };
          if (body.kind === 'scene-template') {
            createdScene = body.data;
            return json({
              object: {
                id: 'scene-456',
                kind: 'scene-template',
                title: 'Deep Caverns',
                currentRevision: 1,
                status: 'draft',
              },
            });
          }
          return json({
            object: {
              id: 'plan-1',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path.endsWith('/publish')) {
          return json({
            published: true,
            plan: { id: 'plan-1', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan(sceneInput);

    expect(createdScene).toBeDefined();
    expect(createdScene?.backgroundAssetRef).toEqual({
      target: 'asset',
      assetId: 'custom-map-asset-456',
    });
  });

  it('fails publish preflight with PublishValidationError when a referenced map asset is missing (CSA-59)', async () => {
    const sceneInput: PublishSessionPlanInput = {
      ...input,
      mapAssetId: 'missing-map-asset',
      steps: [
        {
          command: 'Activate scene',
          durationMinutes: 15,
          id: 'missing-scene-step',
          title: 'Missing Cavern',
          track: 'main',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({ objects: [] });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          return json({
            object: {
              id: 'scene-missing',
              kind: 'scene-template',
              title: 'Missing Cavern',
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/assets/missing-map-asset`) {
          return json({ error: 'Campaign asset not found.' }, 404);
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await expect(publishSessionPlan(sceneInput)).rejects.toMatchObject({
      name: 'PublishValidationError',
      stepId: 'missing-scene-step',
      message: expect.stringContaining('Missing Cavern'),
    });
  });
});

describe('map image upload', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows what the asset service allows and says why otherwise', () => {
    expect(mapImageProblem({ type: 'image/png', size: 1000 })).toBeUndefined();
    expect(mapImageProblem({ type: 'image/jpeg', size: 1000 })).toBeUndefined();
    expect(
      mapImageProblem({ type: 'image/webp', size: MAP_IMAGE_MAX_BYTES }),
    ).toBeUndefined();
    expect(mapImageProblem({ type: 'image/gif', size: 10 })).toMatch(
      /PNG, JPEG or WebP/,
    );
    expect(mapImageProblem({ type: 'image/svg+xml', size: 10 })).toMatch(
      /PNG, JPEG or WebP/,
    );
    expect(
      mapImageProblem({ type: 'image/png', size: MAP_IMAGE_MAX_BYTES + 1 }),
    ).toMatch(/5 MB/);
  });

  it('uploads to the signed-in user as a maps asset and returns its real id and path', async () => {
    let uploadBody: FormData | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request, init) => {
      const path = String(request);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/user/dm-1/upload') {
        uploadBody = init?.body as FormData;
        return json({
          asset: {
            id: 'asset-5',
            name: 'Cellar',
            fullImage: 'users/dm-1/asset-5.png',
          },
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    const file = new File(['x'], 'cellar.png', { type: 'image/png' });
    await expect(uploadMapImage(file, 'Cellar')).resolves.toEqual({
      assetId: 'asset-5',
      url: '/users/dm-1/asset-5.png',
    });
    expect(uploadBody?.get('category')).toBe('maps');
    expect(uploadBody?.get('name')).toBe('Cellar');
    expect((uploadBody?.get('file') as File).name).toBe('cellar.png');
  });

  it('refuses a bad file before any request is made', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(
      uploadMapImage(new File(['x'], 'm.gif', { type: 'image/gif' }), 'M'),
    ).rejects.toThrow('PNG, JPEG or WebP');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a response that does not say where the image was saved', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
      if (String(request) === '/api/users/profile') return json({ id: 'dm-1' });
      return json({ asset: { id: 'asset-5', name: 'x' } });
    });
    await expect(
      uploadMapImage(new File(['x'], 'm.png', { type: 'image/png' }), 'M'),
    ).rejects.toThrow('where the image was saved');
  });

  it('passes the server message through when the upload is refused', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
      if (String(request) === '/api/users/profile') return json({ id: 'dm-1' });
      return json({ error: 'Quota exceeded (50MB max)' }, 413);
    });
    await expect(
      uploadMapImage(new File(['x'], 'm.png', { type: 'image/png' }), 'M'),
    ).rejects.toThrow('Quota exceeded');
  });
});

describe('createSceneTemplateFromMap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates scene template with authored grid, lighting, and fog preset values', async () => {
    let createdPayload: Record<string, unknown> | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path.includes('/prep/objects')) {
          const body = JSON.parse(String(requestInit?.body));
          createdPayload = body.data;
          return json({
            object: {
              id: 'scene-789',
              kind: 'scene-template',
              title: body.data.name,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    const res = await createSceneTemplateFromMap({
      campaignId: CAMPAIGN_ID,
      mapTitle: 'Sunken Ruins',
      pinLabel: 'Entrance Arch',
      assetId: 'map-asset-ruins',
      grid: {
        type: 'hex',
        size: 150,
        snapToGrid: false,
      },
      lighting: {
        ambientLight: 0.8,
        darkness: 0.2,
      },
      fogPreset: {
        preset: 'clear',
      },
    });

    expect(res.id).toBe('scene-789');
    expect(createdPayload).toBeDefined();
    expect(createdPayload?.name).toBe('Sunken Ruins - Entrance Arch');
    expect(createdPayload?.grid).toEqual({
      enabled: true,
      type: 'hex',
      size: 150,
      offsetX: 0,
      offsetY: 0,
      snapToGrid: false,
    });
    expect(createdPayload?.lighting).toEqual({
      enabled: true,
      globalIllumination: false,
      ambientLight: 0.8,
      darkness: 0.2,
    });
    expect(createdPayload?.fogPreset).toEqual({
      mode: 'off',
      revealedShapes: [],
    });
  });

  it('falls back to default grid, lighting, and unexplored fog when omitted', async () => {
    let createdPayload: Record<string, unknown> | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path.includes('/prep/objects')) {
          const body = JSON.parse(String(requestInit?.body));
          createdPayload = body.data;
          return json({
            object: {
              id: 'scene-def',
              kind: 'scene-template',
              title: body.data.name,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await createSceneTemplateFromMap({
      campaignId: CAMPAIGN_ID,
      mapTitle: 'Default Grove',
    });

    expect(createdPayload).toBeDefined();
    expect(createdPayload?.name).toBe('Default Grove');
    expect(createdPayload?.grid).toEqual({
      enabled: true,
      type: 'square',
      size: 100,
      offsetX: 0,
      offsetY: 0,
      snapToGrid: true,
    });
    expect(createdPayload?.lighting).toEqual({
      enabled: true,
      globalIllumination: false,
      ambientLight: 0.35,
      darkness: 0.65,
    });
    expect(createdPayload?.fogPreset).toEqual({
      mode: 'concealed',
      revealedShapes: [],
    });
  });

  it('compiles StepCommandType IDs (open-scene, deploy-encounter, reveal-entry, share-handout, reminder) without downgrading to reminder (CS-INT-01 / CSA-14)', async () => {
    const SCENE_ID = '11111111-1111-4111-8111-111111111111';
    const ENCOUNTER_ID = '22222222-2222-4222-8222-222222222222';
    const ENTRY_ID = '33333333-3333-4333-8333-333333333333';
    const HANDOUT_ID = '44444444-4444-4444-8444-444444444444';
    let createdPlan: Record<string, unknown> | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (request, requestInit) => {
        const path = String(request);
        if (path === '/api/users/profile') return json({ id: 'dm-1' });
        if (path === '/api/campaigns') {
          return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
        }
        if (path === '/api/user/dm-1/assets') return json({ assets: [] });
        if (path === '/api/user/dm-1/upload') {
          return json({
            asset: { id: 'handout-asset-id', name: 'Secret Letter' },
          });
        }
        if (path.endsWith('/materialize')) {
          return json({
            encounterRef: {
              kind: 'encounter',
              id: ENCOUNTER_ID,
              revision: 2,
            },
            monsterCount: 1,
            created: true,
          });
        }
        if (path.endsWith('/prep/objects') && !requestInit?.method) {
          return json({
            objects: [
              {
                id: SCENE_ID,
                kind: 'scene-template',
                title: 'Harbor Docks',
                currentRevision: 1,
                status: 'draft',
              },
              {
                id: ENTRY_ID,
                kind: 'note',
                title: 'Harbormaster Log',
                currentRevision: 3,
                status: 'draft',
              },
            ],
          });
        }
        if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects`) {
          createdPlan = (
            JSON.parse(String(requestInit?.body)) as {
              data: Record<string, unknown>;
            }
          ).data;
          return json({
            object: {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          });
        }
        if (path.endsWith('/publish')) {
          return json({
            published: true,
            plan: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', revision: 1, status: 'ready' },
          });
        }
        throw new Error(`Unexpected request: ${path}`);
      },
    );

    await publishSessionPlan({
      ...input,
      steps: [
        {
          id: 'step-scene',
          command: 'open-scene',
          title: 'Open Harbor Docks',
          durationMinutes: 10,
          visibility: 'shared',
          track: 'main',
          objectId: SCENE_ID,
        },
        {
          id: 'step-enc',
          command: 'deploy-encounter',
          title: 'Pier Ambush',
          durationMinutes: 25,
          visibility: 'dm-only',
          track: 'main',
          objectId: ENCOUNTER_ID,
        },
        {
          id: 'step-entry',
          command: 'reveal-entry',
          title: 'Read Harbormaster Log',
          durationMinutes: 5,
          visibility: 'dm-only',
          track: 'main',
          objectId: ENTRY_ID,
        },
        {
          id: 'step-handout',
          command: 'share-handout',
          title: 'Secret Letter',
          durationMinutes: 5,
          visibility: 'shared',
          track: 'main',
          objectId: HANDOUT_ID,
          handoutBody: 'Meet at the lighthouse at dusk.',
        },
        {
          id: 'step-reminder',
          command: 'reminder',
          title: 'Check passive Perception',
          durationMinutes: 0,
          visibility: 'dm-only',
          track: 'parallel',
          body: 'Look for smugglers.',
        },
      ],
    });

    const steps = (createdPlan as { steps: Array<Record<string, unknown>> })
      .steps;
    expect(steps.map((s) => s.type)).toEqual([
      'activate-scene',
      'deploy-encounter',
      'open-entry',
      'share-handout',
      'reminder',
    ]);
    expect(steps[0]).toMatchObject({
      type: 'activate-scene',
      sceneTemplateRef: { id: SCENE_ID, revision: 1 },
    });
    expect(steps[1]).toMatchObject({
      type: 'deploy-encounter',
      encounterRef: { id: ENCOUNTER_ID, revision: 2 },
    });
    expect(steps[2]).toMatchObject({
      type: 'open-entry',
      entryRef: { id: ENTRY_ID, revision: 3 },
    });
  });

  it('rejects unresolved executable steps and non-UUID monster targets with PublishValidationError referencing stepId (CSA-16 / CS-INT-01)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request, init) => {
      const path = String(request);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/campaigns') {
        return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
      }
      if (path === '/api/user/dm-1/assets') return json({ assets: [] });
      if (path.endsWith('/prep/objects') && !init?.method) {
        return json({ objects: [] });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    await expect(
      publishSessionPlan({
        ...input,
        steps: [
          {
            id: 'bad-monster-step',
            command: 'deploy-encounter',
            title: 'Single monster mistake',
            durationMinutes: 10,
            visibility: 'dm-only',
            track: 'main',
            objectId: 'homebrew-763c7725-23df-4339-94e8-ce97ac503ac7',
          },
        ],
      }),
    ).rejects.toMatchObject({
      name: 'PublishValidationError',
      stepId: 'bad-monster-step',
    } satisfies Partial<PublishValidationError>);

    await expect(
      publishSessionPlan({
        ...input,
        steps: [
          {
            id: 'unlinked-entry-step',
            command: 'reveal-entry',
            title: 'Unlinked Reveal',
            durationMinutes: 5,
            visibility: 'dm-only',
            track: 'main',
          },
        ],
      }),
    ).rejects.toMatchObject({
      name: 'PublishValidationError',
      stepId: 'unlinked-entry-step',
    } satisfies Partial<PublishValidationError>);
  });

  it('createSceneTemplateFromMap forwards hex grid, lighting, fogPreset, and uploads bundled mapImagePath via ensureMapAsset (CSA-36)', async () => {
    const { createSceneTemplateFromMap } = await import('./campaign-prep-api');
    let uploadedMapRequest = false;
    let createdScenePayload: Record<string, unknown> | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request, init) => {
      const path = String(request);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/user/dm-1/assets') return json({ assets: [] });
      if (path === '/maps/canals.png') {
        return {
          ok: true,
          status: 200,
          blob: async () => ({
            type: 'image/png',
            arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
          }),
        } as unknown as Response;
      }
      if (path === '/api/user/dm-1/upload' && init?.method === 'POST') {
        uploadedMapRequest = true;
        return json({
          asset: {
            id: 'uploaded-scene-asset-99',
            name: 'Session Scene Map',
            fullImage: '/users/dm-1/scene.png',
          },
        });
      }
      if (
        path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects` &&
        init?.method === 'POST'
      ) {
        const body = JSON.parse(String(init.body)) as {
          kind: string;
          data: Record<string, unknown>;
        };
        createdScenePayload = body.data;
        return json({
          object: {
            id: body.data.id,
            kind: body.kind,
            title: body.data.name,
            currentRevision: 1,
            status: 'draft',
          },
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    await createSceneTemplateFromMap({
      campaignId: CAMPAIGN_ID,
      mapTitle: 'Glass Harbor',
      assetId: 'default-map-canals',
      mapImagePath: '/maps/canals.png',
      pinLabel: 'North Docks',
      grid: {
        enabled: true,
        type: 'hex',
        size: 75,
        offsetX: 12,
        offsetY: -8,
        snapToGrid: false,
      },
      lighting: {
        enabled: true,
        globalIllumination: false,
        ambientLight: 0.2,
        darkness: 0.8,
      },
      fogPreset: { preset: 'full' },
    });

    expect(uploadedMapRequest).toBe(true);
    expect(createdScenePayload).toMatchObject({
      name: 'Glass Harbor - North Docks',
      backgroundAssetRef: { target: 'asset', assetId: 'uploaded-scene-asset-99' },
      grid: {
        enabled: true,
        type: 'hex',
        size: 75,
        offsetX: 12,
        offsetY: -8,
        snapToGrid: false,
      },
      lighting: {
        enabled: true,
        globalIllumination: false,
        ambientLight: 0.2,
        darkness: 0.8,
      },
      fogPreset: { mode: 'concealed', revealedShapes: [] },
    });
  });

  it('derives a distinct scene-template UUID when sceneTemplateId collides with a campaign-map and fetches assets with no-store', async () => {
    const collidingMapId = '65bc5c98-67d4-49fc-b577-bdb52ef595b7';
    const createdScenes: Array<Record<string, unknown>> = [];
    const assetFetchInits: Array<RequestInit | undefined> = [];
    let uploadCount = 0;
    let uploadedAsset: Record<string, unknown> | undefined;

    const mapStepInput: PublishSessionPlanInput = {
      ...input,
      steps: [
        {
          command: 'open-scene',
          durationMinutes: 15,
          id: 'step-map-1',
          mapImagePath: '/assets/defaults/base_maps/forest.webp',
          sceneTemplateId: collidingMapId,
          title: 'Forest Checkpoint',
          track: 'main',
          visibility: 'shared',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (req, init) => {
      const path = String(req);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/campaigns') {
        return json([{ id: CAMPAIGN_ID, name: input.campaignTitle }]);
      }
      if (path === '/api/user/dm-1/assets') {
        assetFetchInits.push(init);
        return json({ assets: uploadedAsset ? [uploadedAsset] : [] });
      }
      if (path === '/assets/defaults/base_maps/forest.webp') {
        return {
          ok: true,
          status: 200,
          blob: async () => ({
            type: 'image/webp',
            arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
          }),
        } as unknown as Response;
      }
      if (path === '/api/user/dm-1/upload') {
        uploadCount += 1;
        const form = init?.body as FormData;
        uploadedAsset = {
          id: 'uploaded-map-1',
          name: String(form.get('name')),
          fullImage: 'users/dm-1/uploaded-map-1.png',
        };
        return json({ asset: uploadedAsset });
      }
      if (path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects` && !init?.method) {
        return json({
          objects: [
            {
              id: collidingMapId,
              kind: 'campaign-map',
              title: 'Forest Checkpoint',
              currentRevision: 1,
              status: 'draft',
            },
            {
              id: 'plan-1',
              kind: 'session-plan',
              title: input.planTitle,
              currentRevision: 1,
              status: 'draft',
            },
          ],
        });
      }
      if (
        path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects` &&
        init?.method === 'POST'
      ) {
        const body = JSON.parse(String(init.body)) as {
          kind: string;
          data: Record<string, unknown>;
        };
        if (body.kind === 'scene-template') {
          createdScenes.push(body.data);
        }
        return json({
          object: {
            id: body.data.id,
            kind: body.kind,
            title: body.data.name ?? body.data.title,
            currentRevision: 1,
            status: 'draft',
          },
        });
      }
      if (path.endsWith('/publish')) {
        return json({
          published: true,
          plan: { id: 'plan-1', revision: 1, status: 'ready' },
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    await publishSessionPlan(mapStepInput);
    await publishSessionPlan(mapStepInput);

    expect(createdScenes).toHaveLength(2);
    expect(createdScenes[0]?.id).not.toBe(collidingMapId);
    expect(createdScenes[1]?.id).toBe(createdScenes[0]?.id);
    expect(assetFetchInits).toHaveLength(2);
    expect(assetFetchInits[0]?.cache).toBe('no-store');
    expect(assetFetchInits[1]?.cache).toBe('no-store');
    expect(uploadCount).toBe(1);
  });

  it('requests fresh user assets with cache no-store in createSceneTemplateFromMap', async () => {
    let assetsInit: RequestInit | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (req, init) => {
      const path = String(req);
      if (path === '/api/users/profile') return json({ id: 'dm-1' });
      if (path === '/api/user/dm-1/assets') {
        assetsInit = init;
        return json({ assets: [] });
      }
      if (path === '/maps/canals.png') {
        return {
          ok: true,
          status: 200,
          blob: async () => ({
            type: 'image/png',
            arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer,
          }),
        } as unknown as Response;
      }
      if (path === '/api/user/dm-1/upload') {
        return json({
          asset: {
            id: 'uploaded-map-2',
            name: 'Session Scene Map',
            fullImage: 'users/dm-1/uploaded-map-2.png',
          },
        });
      }
      if (
        path === `/api/campaigns/${CAMPAIGN_ID}/prep/objects` &&
        init?.method === 'POST'
      ) {
        const body = JSON.parse(String(init.body)) as {
          kind: string;
          data: Record<string, unknown>;
        };
        return json({
          object: {
            id: body.data.id,
            kind: body.kind,
            title: body.data.name,
            currentRevision: 1,
            status: 'draft',
          },
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    await createSceneTemplateFromMap({
      campaignId: CAMPAIGN_ID,
      mapTitle: 'Canals',
      assetId: 'default-map-canals',
      mapImagePath: '/maps/canals.png',
    });

    expect(assetsInit?.cache).toBe('no-store');
  });
});
