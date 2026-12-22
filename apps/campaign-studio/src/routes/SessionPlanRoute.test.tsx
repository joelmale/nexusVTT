import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryRouter, Route, Routes } from 'react-router-dom';

import {
  createEmptyBundle,
  type CampaignFixtureBundle,
} from '@/demo/fixture-registry';
import { CampaignContext } from '@/features/campaigns/CampaignContext';
import { CapabilityNoticeProvider } from '@/features/capability-notice';
import { ServerBackendContext } from '@/features/section-shell/ServerBackendContext';
import { StudioNavigationProvider } from '@/features/studio-shell/StudioNavigationProvider';
import * as campaignPrepApi from '@/services/campaign-prep-api';
import { SessionPlanRoute } from './SessionPlanRoute';

vi.mock('@/services/campaign-prep-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/services/campaign-prep-api')>();
  return {
    ...actual,
    activateSessionPlan: vi.fn(),
    fetchSessionPlanStatus: vi.fn(),
    publishSessionPlan: vi.fn(),
  };
});

function renderRoute(path = '/demo/ashes-of-veyra/sessions/session-12/plan') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CampaignContext.Provider
        value={{
          campaigns: [],
          createCampaign: vi.fn(),
          isDemoCampaign: true,
          reload: vi.fn(),
          rememberCampaign: vi.fn(),
          state: 'ready',
        }}
      >
        <ServerBackendContext.Provider value={null}>
          <CapabilityNoticeProvider>
            <StudioNavigationProvider>
              <Routes>
                <Route
                  element={<SessionPlanRoute />}
                  path="/demo/:fixtureSlug/sessions/:sessionId/plan"
                />
              </Routes>
            </StudioNavigationProvider>
          </CapabilityNoticeProvider>
        </ServerBackendContext.Provider>
      </CampaignContext.Provider>
    </MemoryRouter>,
  );
}

describe('SessionPlanRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hydrates published revision on mount when a published plan exists', async () => {
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      plan: {
        campaignId: 'camp-1',
        createdAt: '2026-04-26T12:00:00Z',
        data: {
          dependencies: [],
          estimatedMinutes: 240,
          lastEdited: '2 hours ago',
          readiness: [],
          revision: 4,
          steps: [],
        },
        id: 'plan-12',
        name: 'Session 12 - The Glass Harbor',
        revision: 4,
        status: 'ready',
        type: 'session-plan',
        updatedAt: '2026-04-26T12:00:00Z',
      },
      published: true,
      revision: 4,
      status: 'ready',
    });

    renderRoute();

    await waitFor(() => {
      expect(campaignPrepApi.fetchSessionPlanStatus).toHaveBeenCalledWith({
        campaignId: 'campaign-ashes-of-veyra',
        planTitle: 'Session 12 - The Glass Harbor',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/published \(rev 4\)/i)).toBeInTheDocument();
    });

    expect(
      screen.getAllByText('Published revision 4 is ready in Nexus VTT.').length,
    ).toBeGreaterThanOrEqual(1);

    const activateBtns = screen.getAllByRole('button', {
      name: /play in vtt/i,
    });
    expect(activateBtns.length).toBeGreaterThanOrEqual(1);
  }, 15000);

  it('remains in Draft status when no published plan exists on load', async () => {
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      plan: null,
      published: false,
      status: 'draft',
    });

    renderRoute();

    await waitFor(() => {
      expect(campaignPrepApi.fetchSessionPlanStatus).toHaveBeenCalled();
    });

    expect(screen.getByText(/^draft$/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /play in vtt/i })).toBeNull();
  });

  it('gracefully handles unauthenticated or offline errors during hydration', async () => {
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockRejectedValueOnce(
      new Error('Authentication required: please log in.'),
    );

    renderRoute();

    await waitFor(() => {
      expect(campaignPrepApi.fetchSessionPlanStatus).toHaveBeenCalled();
    });

    // Does not crash or lock up; remains in Draft
    expect(screen.getByText(/^draft$/i)).toBeInTheDocument();
  });

  it('publishes the plan and updates to published state with resulting revision', async () => {
    const user = userEvent.setup();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      plan: null,
      published: false,
      status: 'draft',
    });

    vi.mocked(campaignPrepApi.publishSessionPlan).mockResolvedValueOnce({
      campaign: {
        createdAt: '2026-04-26T12:00:00Z',
        description: 'Test',
        id: 'camp-1',
        title: 'Ashes of Veyra',
        updatedAt: '2026-04-26T12:00:00Z',
      },
      missingDependencies: [],
      plan: {
        campaignId: 'camp-1',
        createdAt: '2026-04-26T12:00:00Z',
        data: {
          dependencies: [],
          estimatedMinutes: 240,
          lastEdited: 'just now',
          readiness: [],
          revision: 5,
          steps: [],
        },
        id: 'plan-12',
        name: 'Session 12 - The Glass Harbor',
        revision: 5,
        status: 'ready',
        type: 'session-plan',
        updatedAt: '2026-04-26T12:00:00Z',
      },
      ready: true,
      validationIssues: [],
    });

    renderRoute();

    const publishBtns = screen.getAllByRole('button', {
      name: /publish plan/i,
    });
    await user.click(publishBtns[0]);

    await waitFor(() => {
      expect(campaignPrepApi.publishSessionPlan).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByText(/published \(rev 5\)/i)).toBeInTheDocument();
    });
    expect(
      screen.getAllByText('Published revision 5 to Nexus VTT.').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('activates an already published plan directly without error', async () => {
    const user = userEvent.setup();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      plan: {
        campaignId: 'camp-1',
        createdAt: '2026-04-26T12:00:00Z',
        data: {
          dependencies: [],
          estimatedMinutes: 240,
          lastEdited: '2 hours ago',
          readiness: [],
          revision: 4,
          steps: [],
        },
        id: 'plan-12',
        name: 'Session 12 - The Glass Harbor',
        revision: 4,
        status: 'ready',
        type: 'session-plan',
        updatedAt: '2026-04-26T12:00:00Z',
      },
      published: true,
      revision: 4,
      status: 'ready',
    });

    vi.mocked(campaignPrepApi.activateSessionPlan).mockResolvedValueOnce({
      activation: {
        activeStepId: 'step-1',
        createdAt: '2026-04-26T12:00:00Z',
        id: 'act-1',
        planId: 'plan-12',
        sessionId: 'session-12',
        status: 'active',
      },
      plan: {
        campaignId: 'camp-1',
        createdAt: '2026-04-26T12:00:00Z',
        data: {
          dependencies: [],
          estimatedMinutes: 240,
          lastEdited: '2 hours ago',
          readiness: [],
          revision: 4,
          steps: [],
        },
        id: 'plan-12',
        name: 'Session 12 - The Glass Harbor',
        revision: 4,
        status: 'ready',
        type: 'session-plan',
        updatedAt: '2026-04-26T12:00:00Z',
      },
    });

    renderRoute();

    await waitFor(() => {
      expect(screen.getByText(/published \(rev 4\)/i)).toBeInTheDocument();
    });

    const activateBtns = screen.getAllByRole('button', {
      name: /play in vtt/i,
    });
    await user.click(activateBtns[0]);

    await waitFor(() => {
      expect(campaignPrepApi.activateSessionPlan).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(
        screen.getAllByText(/Plan activated for session session-12!/i).length,
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it('creates a local draft from a published revision before republishing', async () => {
    const user = userEvent.setup();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      published: true,
      revision: 4,
      status: 'ready',
    });

    renderRoute();

    const createDraftButtons = await screen.findAllByRole('button', {
      name: /create draft/i,
    });
    await user.click(createDraftButtons[0]);

    expect(screen.getByText(/draft from rev 4/i)).toBeInTheDocument();
    expect(
      screen.getAllByText('Draft created from published revision 4.').length,
    ).toBeGreaterThanOrEqual(1);
    screen
      .getAllByRole('button', { name: /publish changes/i })
      .forEach((button) => expect(button).toBeEnabled());
  });

  it('restarts an activated plan and reports step one ready', async () => {
    const user = userEvent.setup();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      activeSessionId: 'session-12',
      isActivated: true,
      published: true,
      revision: 4,
      status: 'ready',
    });
    vi.mocked(campaignPrepApi.activateSessionPlan).mockResolvedValueOnce({
      activation: {
        id: 'act-2',
        campaignId: 'camp-1',
        sessionPlanId: 'plan-12',
        planRevision: 4,
        sessionId: 'session-12',
        currentStepIndex: 0,
        status: 'active',
      },
      plan: {
        id: 'plan-12',
        campaignId: 'camp-1',
        schemaVersion: 1,
        revision: 4,
        title: 'Session 12 - The Glass Harbor',
        status: 'ready',
        steps: [],
        dependencies: [],
        createdAt: '2026-04-26T12:00:00Z',
        updatedAt: '2026-04-26T12:00:00Z',
      },
    });

    renderRoute();

    const restartButtons = await screen.findAllByRole('button', {
      name: /restart run in vtt/i,
    });
    await user.click(restartButtons[0]);
    const confirmRestart = await screen.findByRole('button', {
      name: 'Restart run',
    });
    await user.click(confirmRestart);

    await waitFor(() => {
      expect(campaignPrepApi.activateSessionPlan).toHaveBeenCalledOnce();
    });
    expect(
      screen.getAllByText(
        'Run restarted for session session-12. Step 1 is ready in VTT.',
      ).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('renders another campaign plan without calling the prep API', async () => {
    const user = userEvent.setup();
    renderRoute(
      '/demo/crown-of-cinders/sessions/campaign-crown-of-cinders-session-1/plan',
    );

    expect(
      await screen.findByRole('heading', {
        name: /Session 1 - Embers at the Coronation/,
      }),
    ).toBeInTheDocument();
    expect(campaignPrepApi.fetchSessionPlanStatus).not.toHaveBeenCalled();
    expect(
      screen.getAllByRole('link', { name: /back to sessions/i })[0],
    ).toHaveAttribute('href', '/demo/crown-of-cinders/sessions');

    await user.click(
      screen.getAllByRole('button', { name: /publish plan/i })[0],
    );
    expect(campaignPrepApi.publishSessionPlan).not.toHaveBeenCalled();
  });

  it('shows not-found for an unknown session id', async () => {
    renderRoute('/demo/ashes-of-veyra/sessions/session-999/plan');

    expect(await screen.findByText('Session not found')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /back to sessions/i }),
    ).toHaveAttribute('href', '/demo/ashes-of-veyra/sessions');
    expect(campaignPrepApi.fetchSessionPlanStatus).not.toHaveBeenCalled();
  });

  it('synthesizes a baseline fallback run sheet for a session without a pre-authored plan', async () => {
    renderRoute('/demo/ashes-of-veyra/sessions/session-1/plan');

    expect(
      await screen.findByRole('heading', {
        name: /Session 1 - Wreck on the Black Shoals/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /publish plan/i })[0],
    ).toBeInTheDocument();
  });
});

describe('SessionPlanRoute conflicting save reconciliation (CS-INT-09)', () => {
  const initialPlan: import('@/demo/ashes-of-veyra/types').SessionPlan = {
    version: 1,
    defaultVisibility: 'dm-only',
    revision: 1,
    lastEdited: 'Dec 16, 2026',
    estimatedMinutes: 15,
    readiness: [{ id: 'ready-1', label: 'Review map', complete: false }],
    dependencies: [],
    steps: [
      {
        id: 'step-beat-1',
        order: 1,
        kind: 'note',
        track: 'main',
        title: 'Opening scene beat',
        durationMinutes: 15,
        visibility: 'dm-only',
        body: 'Original body',
      },
    ],
    notes: [],
    playerFacingSummary: '',
    attachments: [],
  };

  function makeServerBundle(
    plan: import('@/demo/ashes-of-veyra/types').SessionPlan,
  ): CampaignFixtureBundle {
    const campaignId = '11111111-1111-4111-8111-111111111111';
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const base = createEmptyBundle({
      id: campaignId,
      name: 'Conflict Test Campaign',
      description: 'Testing co-DM saves',
      role: 'owner',
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
      edition: '2024',
      mode: 'campaign',
    });
    return {
      ...base,
      source: 'server',
      campaign: {
        ...base.campaign,
        status: 'active',
        currentSessionId: sessionId,
        sessionIds: [sessionId],
      },
      sessions: [
        {
          id: sessionId,
          campaignId,
          actId: '',
          number: 1,
          title: 'Two-Writer Session',
          status: 'planned',
          summary: '',
          durationHours: 2,
          partyLevel: 3,
          tags: [],
          questIds: [],
          npcIds: [],
          factionIds: [],
          locationIds: [],
          encounterIds: [],
          clueIds: [],
          handoutIds: [],
          planId: '33333333-3333-4333-8333-333333333333',
          plan,
        },
      ],
    };
  }

  function renderServerRoute(
    controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController,
  ) {
    const campaignId = '11111111-1111-4111-8111-111111111111';
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const activeCampaign = {
      id: campaignId,
      name: 'Conflict Test Campaign',
      description: 'Testing co-DM saves',
      role: 'owner' as const,
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
      edition: '2024',
      mode: 'campaign' as const,
    };

    return render(
      <MemoryRouter
        initialEntries={[`/campaigns/${campaignId}/sessions/${sessionId}/plan`]}
      >
        <CampaignContext.Provider
          value={{
            activeCampaign,
            campaigns: [activeCampaign],
            createCampaign: vi.fn(),
            isDemoCampaign: false,
            reload: vi.fn(),
            rememberCampaign: vi.fn(),
            state: 'ready',
          }}
        >
          <ServerBackendContext.Provider
            value={{
              createServerBundleStore: () => controller,
              seedFromFixture: vi.fn(),
            }}
          >
            <CapabilityNoticeProvider>
              <StudioNavigationProvider>
                <Routes>
                  <Route
                    element={<SessionPlanRoute />}
                    path="/campaigns/:campaignId/sessions/:sessionId/plan"
                  />
                </Routes>
              </StudioNavigationProvider>
            </CapabilityNoticeProvider>
          </ServerBackendContext.Provider>
        </CampaignContext.Provider>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValue({
      isActivated: false,
      planId: '33333333-3333-4333-8333-333333333333',
      published: false,
      status: 'draft',
    });
  });

  it.each(['save draft', 'publish plan'])('preserves a collaborator note and beat after a 409 during %s', async (action) => {
    const user = userEvent.setup();
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const planId = '33333333-3333-4333-8333-333333333333';
    const remotePlan: import('@/demo/ashes-of-veyra/types').SessionPlan = {
      ...structuredClone(initialPlan),
      revision: 2,
      notes: ['Private note from co-DM'],
      steps: [...initialPlan.steps, {
        ...initialPlan.steps[0]!, id: 'remote-beat', title: 'Remote discovery',
        kind: 'reminder', order: initialPlan.steps.length + 1,
      }],
    };

    let currentSessionRev = 1;
    let currentPlanRev = 1;
    let currentBundle = makeServerBundle(structuredClone(initialPlan));
    const submittedUpdates: Array<{
      plan: import('@/demo/ashes-of-veyra/types').SessionPlan;
      expectedSessionRevision?: number;
      expectedPlanRevision?: number;
    }> = [];

    const controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController =
      {
        load: vi.fn(async () => currentBundle),
        getLatestBundle: () => currentBundle,
        getSessionRevisions: (id: string) =>
          id === sessionId
            ? {
                sessionRevision: currentSessionRev,
                planRevision: currentPlanRev,
                planId,
              }
            : {},
        updateItem: vi.fn(async (_kind, _id, patch) => {
          const submittedPlan =
            patch.plan as import('@/demo/ashes-of-veyra/types').SessionPlan;
          const expSessionRev = patch.expectedSessionRevision as
            | number
            | undefined;
          const expPlanRev = patch.expectedPlanRevision as number | undefined;
          submittedUpdates.push({
            plan: structuredClone(submittedPlan),
            expectedSessionRevision: expSessionRev,
            expectedPlanRevision: expPlanRev,
          });
          // Remote collaborator already saved revision 2 before first Save attempt
          if (submittedUpdates.length === 1) {
            currentSessionRev = 2;
            currentPlanRev = 2;
            currentBundle = makeServerBundle(structuredClone(remotePlan));
            return {
              ok: false,
              conflict: true,
              error: 'conflict',
            };
          }
          currentSessionRev = 3;
          currentPlanRev = 3;
          currentBundle = makeServerBundle({
            ...structuredClone(submittedPlan),
            revision: 3,
          });
          return { ok: true, bundle: currentBundle };
        }),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        restoreItem: vi.fn(),
        getBacklinks: vi.fn(async () => []),
        togglePin: vi.fn(),
      };

    renderServerRoute(controller);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Session 1 - Two-Writer Session/i }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /player facing/i }));
    const teaserBox = screen.getByRole('textbox', { name: /player facing/i });
    await user.type(teaserBox, 'Teaser from owner');

    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValue({
      status: 'draft', published: false, planId, revision: 3,
    });
    await user.click(screen.getAllByRole('button', { name: new RegExp(action, 'i') })[0]);

    await waitFor(() => {
      expect(submittedUpdates.length).toBeGreaterThanOrEqual(2);
    });

    const lastWrite = submittedUpdates[submittedUpdates.length - 1]!;
    expect(lastWrite.expectedPlanRevision).toBe(2);
    expect(lastWrite.plan.notes).toEqual(['Private note from co-DM']);
    if (action === 'publish plan') {
      await waitFor(() => expect(campaignPrepApi.publishSessionPlan).toHaveBeenCalledWith(
        expect.objectContaining({
          revision: 3,
          steps: expect.arrayContaining([expect.objectContaining({ id: 'remote-beat' })]),
        }),
      ));
    }
    expect(lastWrite.plan.playerFacingSummary).toBe('Teaser from owner');
  });

  it('preserves remote edits when focus refresh happens after local edit and before Save', async () => {
    const user = userEvent.setup();
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const planId = '33333333-3333-4333-8333-333333333333';
    const remotePlan: import('@/demo/ashes-of-veyra/types').SessionPlan = {
      ...structuredClone(initialPlan),
      revision: 2,
      notes: ['Private note from co-DM'],
    };

    let currentSessionRev = 1;
    let currentPlanRev = 1;
    let currentBundle = makeServerBundle(structuredClone(initialPlan));
    const submittedUpdates: Array<{
      plan: import('@/demo/ashes-of-veyra/types').SessionPlan;
      expectedPlanRevision?: number;
    }> = [];

    const controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController =
      {
        load: vi.fn(async () => currentBundle),
        getLatestBundle: () => currentBundle,
        getSessionRevisions: (id: string) =>
          id === sessionId
            ? {
                sessionRevision: currentSessionRev,
                planRevision: currentPlanRev,
                planId,
              }
            : {},
        updateItem: vi.fn(async (_kind, _id, patch) => {
          const submittedPlan =
            patch.plan as import('@/demo/ashes-of-veyra/types').SessionPlan;
          submittedUpdates.push({
            plan: structuredClone(submittedPlan),
            expectedPlanRevision: patch.expectedPlanRevision as
              | number
              | undefined,
          });
          currentSessionRev = 3;
          currentPlanRev = 3;
          currentBundle = makeServerBundle({
            ...structuredClone(submittedPlan),
            revision: 3,
          });
          return { ok: true, bundle: currentBundle };
        }),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        restoreItem: vi.fn(),
        getBacklinks: vi.fn(async () => []),
        togglePin: vi.fn(),
      };

    renderServerRoute(controller);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Session 1 - Two-Writer Session/i }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /player facing/i }));
    const teaserBox = screen.getByRole('textbox', { name: /player facing/i });
    await user.type(teaserBox, 'Teaser from owner');

    // Simulate a background focus refresh delivering remote co-DM note r2
    currentSessionRev = 2;
    currentPlanRev = 2;
    currentBundle = makeServerBundle(structuredClone(remotePlan));
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 20_000);
    try {
      window.dispatchEvent(new Event('focus'));
    } finally {
      nowSpy.mockRestore();
    }

    await waitFor(() => {
      expect(controller.load).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getAllByRole('button', { name: /save draft/i })[0]);

    await waitFor(() => {
      expect(submittedUpdates.length).toBeGreaterThanOrEqual(1);
    });

    const lastWrite = submittedUpdates[submittedUpdates.length - 1]!;
    expect(lastWrite.plan.notes).toEqual(['Private note from co-DM']);
    expect(lastWrite.plan.playerFacingSummary).toBe('Teaser from owner');
  });

  it('opens ConflictDialog when both collaborators modified the same field instead of overwriting', async () => {
    const user = userEvent.setup();
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const planId = '33333333-3333-4333-8333-333333333333';
    const remotePlan: import('@/demo/ashes-of-veyra/types').SessionPlan = {
      ...structuredClone(initialPlan),
      revision: 2,
      playerFacingSummary: 'Teaser from co-DM',
    };

    let currentSessionRev = 1;
    let currentPlanRev = 1;
    let currentBundle = makeServerBundle(structuredClone(initialPlan));
    let writeAttempts = 0;

    const controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController =
      {
        load: vi.fn(async () => currentBundle),
        getLatestBundle: () => currentBundle,
        getSessionRevisions: (id: string) =>
          id === sessionId
            ? {
                sessionRevision: currentSessionRev,
                planRevision: currentPlanRev,
                planId,
              }
            : {},
        updateItem: vi.fn(async () => {
          writeAttempts += 1;
          currentSessionRev = 2;
          currentPlanRev = 2;
          currentBundle = makeServerBundle(structuredClone(remotePlan));
          return { ok: false, conflict: true, error: 'conflict' };
        }),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        restoreItem: vi.fn(),
        getBacklinks: vi.fn(async () => []),
        togglePin: vi.fn(),
      };

    renderServerRoute(controller);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Session 1 - Two-Writer Session/i }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: /player facing/i }));
    await user.type(
      screen.getByRole('textbox', { name: /player facing/i }),
      'Teaser from owner',
    );
    await user.click(screen.getAllByRole('button', { name: /save draft/i })[0]);

    const dialog = await screen.findByRole('alertdialog', {
      name: /this entry changed elsewhere/i,
    });
    expect(within(dialog).getByText('Teaser from co-DM')).toBeInTheDocument();
    expect(within(dialog).getByText('Teaser from owner')).toBeInTheDocument();
    // Must not auto-retry over a same-field conflict
    expect(writeAttempts).toBe(1);
  });

  it('shows Copy published plan link instead of Play in VTT for co-DMs (CSA-59 / CS-INT-10)', async () => {
    const user = userEvent.setup();
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValueOnce({
      isActivated: false,
      planId: '33333333-3333-4333-8333-333333333333',
      published: true,
      revision: 2,
      status: 'ready',
    });

    const coDmBundle: import('@/demo/fixture-registry').CampaignFixtureBundle = {
      ...makeServerBundle(structuredClone(initialPlan)),
      campaignRole: 'co-dm',
    };
    const controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController =
      {
        load: vi.fn(async () => coDmBundle),
        getLatestBundle: () => coDmBundle,
        getSessionRevisions: () => ({}),
        updateItem: vi.fn(async () => ({ ok: true })),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        restoreItem: vi.fn(),
        getBacklinks: vi.fn(async () => []),
        togglePin: vi.fn(),
      };

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    renderServerRoute(controller);

    await waitFor(
      () => {
        expect(screen.getByText(/published \(rev 2\)/i)).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    expect(
      screen.queryByRole('button', { name: /play in vtt|restart run in vtt/i }),
    ).toBeNull();
    const copyButtons = screen.getAllByRole('button', {
      name: /copy published plan link/i,
    });
    expect(copyButtons.length).toBeGreaterThanOrEqual(1);

    await user.click(copyButtons[0]!);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(
      screen.getAllByText('Published plan link copied for the campaign owner.')
        .length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('strips colliding campaign-map sceneTemplateId when publishing an open-scene step', async () => {
    const user = userEvent.setup();
    const mapId = '65bc5c98-67d4-49fc-b577-bdb52ef595b7';
    vi.mocked(campaignPrepApi.fetchSessionPlanStatus).mockResolvedValue({
      isActivated: false,
      planId: '33333333-3333-4333-8333-333333333333',
      published: false,
      revision: 1,
      status: 'draft',
    });
    vi.mocked(campaignPrepApi.publishSessionPlan).mockResolvedValueOnce({
      plan: {
        campaignId: '11111111-1111-4111-8111-111111111111',
        createdAt: '2026-04-26T12:00:00Z',
        currentRevision: 2,
        id: '33333333-3333-4333-8333-333333333333',
        kind: 'session-plan',
        revision: 2,
        status: 'ready',
        title: 'Session 1 - Two-Writer Session',
        updatedAt: '2026-04-26T12:00:00Z',
      },
      published: true,
    } as unknown as Awaited<ReturnType<typeof campaignPrepApi.publishSessionPlan>>);

    const planWithCollidingMap: import('@/demo/ashes-of-veyra/types').SessionPlan =
      {
        ...structuredClone(initialPlan),
        steps: [
          {
            id: 'map-step-1',
            order: 1,
            kind: 'scene',
            track: 'main',
            title: 'Forest Checkpoint',
            durationMinutes: 15,
            visibility: 'shared',
            body: 'Open map.',
            objectId: mapId,
            sceneTemplateId: mapId,
          },
        ],
      };

    const bundleWithMap: import('@/demo/fixture-registry').CampaignFixtureBundle =
      {
        ...makeServerBundle(planWithCollidingMap),
        maps: [
          {
            id: mapId,
            campaignId: '11111111-1111-4111-8111-111111111111',
            title: 'Forest Checkpoint',
            description: '',
            imagePath: '/assets/defaults/base_maps/forest.webp',
            locationIds: [],
            layers: [],
            pins: [],
          },
        ],
      };

    const controller: import('@/features/section-shell/bundleStore').ServerBundleStoreController =
      {
        load: vi.fn(async () => bundleWithMap),
        getLatestBundle: () => bundleWithMap,
        getSessionRevisions: () => ({
          sessionRevision: 1,
          planRevision: 1,
          planId: '33333333-3333-4333-8333-333333333333',
        }),
        updateItem: vi.fn(async () => ({ ok: true, bundle: bundleWithMap })),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        restoreItem: vi.fn(),
        getBacklinks: vi.fn(async () => []),
        togglePin: vi.fn(),
      };

    renderServerRoute(controller);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Session 1 - Two-Writer Session/i }),
      ).toBeInTheDocument();
    });

    const publishButtons = screen.getAllByRole('button', {
      name: /publish plan/i,
    });
    await user.click(publishButtons[0]!);

    await waitFor(() => {
      expect(campaignPrepApi.publishSessionPlan).toHaveBeenCalledTimes(1);
    });
    const sentInput = vi.mocked(campaignPrepApi.publishSessionPlan).mock
      .calls[0]![0];
    expect(sentInput.steps[0]).toMatchObject({
      mapId,
      mapImagePath: '/assets/defaults/base_maps/forest.webp',
    });
    expect(sentInput.steps[0]?.sceneTemplateId).toBeUndefined();
  });
});
