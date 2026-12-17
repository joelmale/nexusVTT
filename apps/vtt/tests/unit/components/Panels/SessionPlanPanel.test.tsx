import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import { SessionPlanPanel } from '../../../../src/components/Panels/SessionPlanPanel';
import { campaignPrepClient } from '../../../../src/services/campaignPrepClient';
import { commandClient } from '../../../../src/services/commandClient';
import {
  panelRegistry,
  type ObjectLink,
} from '../../../../src/services/panelRegistry';
import { useGameStore } from '../../../../src/stores/gameStore';

vi.mock('../../../../src/services/campaignPrepClient', () => ({
  CampaignPrepRequestError: class CampaignPrepRequestError extends Error {
    constructor(
      message: string,
      public readonly status: number,
    ) {
      super(message);
    }
  },
  campaignPrepClient: {
    advanceActivationStep: vi.fn(),
    getActiveSessionPlan: vi.fn(),
    updateActivationProgress: vi.fn(),
    activateSessionPlan: vi.fn(),
    deployActivationEncounter: vi.fn(),
  },
}));

vi.mock('../../../../src/services/commandClient', () => ({
  commandClient: {
    deployEncounter: vi.fn(),
    revealHandout: vi.fn(),
    startEncounter: vi.fn(),
  },
}));
vi.mock('@/services/encounterRunClient', () => ({
  placeEncounterTokens: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../../src/services/panelRegistry', () => ({
  panelRegistry: {
    open: vi.fn(),
    close: vi.fn(),
    register: vi.fn(),
    getLink: vi.fn(),
    getDefinition: vi.fn(),
  },
}));

const mockPlan = {
  id: 'plan-123',
  campaignId: 'camp-123',
  schemaVersion: 1,
  revision: 3,
  title: 'Session 12 - The Glass Harbor',
  status: 'ready' as const,
  steps: [
    {
      id: 'step-1',
      title: 'Recap & Harbor Welcome',
      estimatedMinutes: 10,
      visibility: 'players' as const,
      type: 'reminder' as const,
      text: 'Recap the previous night events and introduce Captain Serin.',
    },
    {
      id: 'step-2',
      title: 'Glass Harbor Docks Scene',
      estimatedMinutes: 20,
      visibility: 'players' as const,
      type: 'activate-scene' as const,
      sceneTemplateRef: {
        target: 'campaign-object' as const,
        campaignId: 'camp-123',
        id: 'scene-docks-1',
        revision: 1,
      },
    },
    {
      id: 'step-3',
      title: 'Smuggler Ambush',
      estimatedMinutes: 30,
      visibility: 'dm-only' as const,
      type: 'deploy-encounter' as const,
      encounterRef: {
        kind: 'encounter' as const,
        source: 'campaign' as const,
        id: 'enc-smugglers-1',
        revision: 1,
      },
    },
    {
      id: 'step-4',
      title: 'Harbor Map Handout',
      estimatedMinutes: 5,
      visibility: 'players' as const,
      type: 'share-handout' as const,
      publicText: 'A crate arrived.',
      assetRef: {
        target: 'asset' as const,
        assetId: 'asset-map-1',
      },
    },
    {
      id: 'step-5',
      title: 'Captain Serin Profile',
      estimatedMinutes: 10,
      visibility: 'dm-only' as const,
      type: 'open-entry' as const,
      entryRef: {
        target: 'campaign-object' as const,
        campaignId: 'camp-123',
        id: 'entry-serin-1',
        revision: 1,
      },
    },
  ],
  dependencies: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const mockActivation = {
  id: 'act-123',
  campaignId: 'camp-123',
  sessionPlanId: 'plan-123',
  planRevision: 3,
  sessionId: 'room-abc',
  currentStepIndex: 0,
  revision: 7,
  stepStates: {},
  status: 'active' as const,
  activatedAt: new Date().toISOString(),
  completedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('SessionPlanPanel', () => {
  const mockLink: ObjectLink = {
    kind: 'session-plan',
    id: 'active',
    campaignId: 'camp-123',
    title: 'Session Run Sheet',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useGameStore.setState({
      syncGameStateToServer: vi.fn(),
      user: {
        id: 'dm-user-1',
        name: 'Game Master',
        type: 'host',
        color: '#ff0000',
        connected: true,
      },
      session: {
        roomCode: 'room-abc',
        hostId: 'dm-user-1',
        campaignId: 'camp-123',
        players: [],
        status: 'connected',
      },
      sceneState: {
        activeSceneId: 'scene-docks-1',
        scenes: [
          {
            id: 'scene-docks-1',
            sourceTemplateRef: { id: 'scene-docks-1', revision: 1 },
            name: 'Glass Harbor Docks',
            background: '',
            grid: { size: 50, color: '#fff', visible: true, type: 'square' },
            lighting: {
              ambientColor: '#000',
              ambientIntensity: 1,
              enabled: false,
            },
            fog: { enabled: false, shapes: [] },
            placedTokens: [],
            placedProps: [],
            drawings: [],
            visibility: 'everyone',
            createdAt: 0,
            updatedAt: 0,
            roomCode: 'room-abc',
          },
        ],
      },
    });
  });

  it('renders DM Access Only message if the user is not a host', async () => {
    useGameStore.setState({
      user: {
        id: 'player-1',
        name: 'Player One',
        type: 'player',
        color: '#00ff00',
        connected: true,
      },
      session: {
        roomCode: 'room-abc',
        hostId: 'other-host',
        campaignId: 'camp-123',
        players: [],
        status: 'connected',
      },
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    expect(screen.getByText('DM Access Only')).toBeInTheDocument();
  });

  it('renders empty state when no active session plan exists', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce(
      null,
    );

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('No Active Session Plan')).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: /check for activated plan/i }),
    ).toBeInTheDocument();
  });

  it('renders active plan with steps and progress summary', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: mockActivation,
      plan: mockPlan,
    });

    render(
      <SessionPlanPanel isPopout={true} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(
        screen.getByText('Session 12 - The Glass Harbor'),
      ).toBeInTheDocument();
    });

    expect(screen.getByText('Rev 3')).toBeInTheDocument();
    expect(screen.getByText('Multi-Display')).toBeInTheDocument();
    expect(screen.getByText('~75 min estimated')).toBeInTheDocument();
    expect(screen.getByText('Recap & Harbor Welcome')).toBeInTheDocument();
    expect(screen.getByText('Glass Harbor Docks Scene')).toBeInTheDocument();
    expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
  });

  it('handles activating a scene from a step', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 1 },
      plan: mockPlan,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Glass Harbor Docks Scene')).toBeInTheDocument();
    });

    const activateBtn = screen.getByRole('button', { name: /activate scene/i });
    fireEvent.click(activateBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/switched to scene: glass harbor docks/i),
      ).toBeInTheDocument();
    });
  });

  it('instantiates and activates scene with background map from template when not yet in room', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 1 },
      plan: mockPlan,
    });

    // Set initial default empty room state (Scene 1 with no background)
    useGameStore.setState({
      syncGameStateToServer: vi.fn(),
      sceneState: {
        activeSceneId: 'scene-1',
        scenes: [
          {
            id: 'scene-1',
            name: 'Scene 1',
            roomCode: 'room-abc',
            description: '',
            visibility: 'public',
            isEditable: true,
            createdBy: 'dm-user-1',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            gridSettings: {
              enabled: true,
              type: 'square',
              size: 50,
              color: '#ffffff',
              opacity: 0.1,
              snapToGrid: true,
              showToPlayers: true,
            },
            lightingSettings: {
              enabled: false,
              globalIllumination: true,
              ambientLight: 0.5,
              darkness: 0,
            },
            drawings: [],
            placedTokens: [],
            placedProps: [],
            isActive: true,
            playerCount: 0,
          },
        ],
        camera: { x: 0, y: 0, zoom: 1 },
        activeTool: 'select',
        followDM: false,
      },
    });

    const originalFetch = globalThis.fetch;
    const fetchSpy = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/prep/objects/')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              revision: {
                data: {
                  id: 'scene-docks-1',
                  name: 'Glass Harbor Docks',
                  fogPreset: { mode: 'concealed', revealedShapes: [] },
                  backgroundAssetRef: {
                    target: 'asset',
                    assetId: 'glass-harbor-map',
                  },
                  grid: {
                    enabled: true,
                    type: 'square',
                    size: 100,
                    offsetX: 0,
                    offsetY: 0,
                    snapToGrid: true,
                  },
                  lighting: {
                    enabled: true,
                    globalIllumination: false,
                    ambientLight: 0.35,
                    darkness: 0.65,
                  },
                },
              },
            }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      } as Response);
    });
    globalThis.fetch = fetchSpy;

    try {
      render(
        <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
      );

      await waitFor(() => {
        expect(
          screen.getByText('Glass Harbor Docks Scene'),
        ).toBeInTheDocument();
      });

      const activateBtn = screen.getByRole('button', {
        name: /activate scene/i,
      });
      fireEvent.click(activateBtn);

      await waitFor(() => {
        expect(
          screen.getByText(/activated scene: glass harbor docks/i),
        ).toBeInTheDocument();
      });

      const updatedScene = useGameStore.getState().sceneState.scenes[0];
      expect(updatedScene.name).toBe('Glass Harbor Docks');
      expect(updatedScene.backgroundImage?.url).toBe(
        '/demo/ashes-of-veyra/glass-harbor-map.png',
      );
      expect(updatedScene.gridSettings.size).toBe(100);
      expect(updatedScene.fog).toEqual({ enabled: true, shapes: [] });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('creates new scene with offset hex grid, lighting, and fogPreset before setActiveScene, and preserves prior fog reveals on scene reuse (CS-INT-03)', async () => {
    useGameStore.setState({
      sceneState: {
        activeSceneId: 'existing-other-scene',
        scenes: [
          {
            id: 'existing-other-scene',
            name: 'Tavern Courtyard',
            description: 'Played scene',
            backgroundImage: {
              url: '/tavern.png',
              width: 1000,
              height: 1000,
              offsetX: -500,
              offsetY: -500,
              scale: 1,
            },
            gridSettings: {
              enabled: true,
              type: 'square',
              size: 100,
              color: '#ffffff',
              opacity: 0.2,
              snapToGrid: true,
              showToPlayers: true,
            },
            lightingSettings: {
              enabled: false,
              globalIllumination: true,
              ambientLight: 1,
              darkness: 0,
            },
            fog: { enabled: false, shapes: [] },
            placedTokens: [],
            placedProps: [],
            drawings: [],
            visibility: 'everyone',
            createdAt: 0,
            updatedAt: 0,
            roomCode: 'room-abc',
          },
          {
            id: 'played-scene-id',
            name: 'Already Played Harbor',
            description: 'Has existing reveals',
            sourceTemplateRef: { id: 'scene-played', revision: 1 },
            gridSettings: {
              enabled: true,
              type: 'hex',
              size: 80,
              color: '#ffffff',
              opacity: 0.2,
              snapToGrid: true,
              showToPlayers: true,
            },
            fog: {
              enabled: true,
              shapes: [{ id: 'reveal-1', type: 'rect', x: 0, y: 0, width: 120, height: 120 }],
            },
            placedTokens: [],
            placedProps: [],
            drawings: [],
            visibility: 'everyone',
            createdAt: 0,
            updatedAt: 0,
            roomCode: 'room-abc',
          },
        ],
      },
    });

    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 1 },
      plan: {
        ...mockPlan,
        steps: [
          ...mockPlan.steps,
          {
            id: 'step-played',
            title: 'Return to Harbor',
            estimatedMinutes: 10,
            visibility: 'players' as const,
            type: 'activate-scene' as const,
            track: 'main' as const,
            sceneTemplateRef: {
              target: 'campaign-object' as const,
              campaignId: 'camp-123',
              id: 'scene-played',
              revision: 1,
            },
          },
        ],
      },
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/prep/objects/')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              revision: {
                data: {
                  id: 'scene-docks-1',
                  name: 'Smuggler Shoals',
                  fogPreset: { mode: 'concealed', revealedShapes: [] },
                  backgroundAssetRef: {
                    target: 'asset',
                    assetId: 'glass-harbor-map',
                  },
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
                },
              },
            }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      } as Response);
    });

    try {
      render(
        <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
      );

      await waitFor(() => {
        expect(screen.getByText('Glass Harbor Docks Scene')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /activate scene/i }));

      await waitFor(() => {
        expect(
          screen.getByText(/created and activated scene: smuggler shoals/i),
        ).toBeInTheDocument();
      });

      const createdScene = useGameStore
        .getState()
        .sceneState.scenes.find((s) => s.name === 'Smuggler Shoals');
      expect(createdScene).toBeDefined();
      expect(createdScene!.gridSettings).toMatchObject({
        enabled: true,
        type: 'hex',
        size: 75,
        offsetX: 12,
        offsetY: -8,
        snapToGrid: false,
      });
      expect(createdScene!.lightingSettings).toEqual({
        enabled: true,
        globalIllumination: false,
        ambientLight: 0.2,
        darkness: 0.8,
      });
      expect(createdScene!.fog).toEqual({ enabled: true, shapes: [] });
      expect(useGameStore.getState().sceneState.activeSceneId).toBe(
        createdScene!.id,
      );

      // Reusing an already-played scene preserves its prior fog reveals
      fireEvent.click(
        screen.getByRole('button', { name: /Step 6: Return to Harbor/i }),
      );
      const returnButtons = screen.getAllByRole('button', {
        name: /activate scene/i,
      });
      fireEvent.click(returnButtons[returnButtons.length - 1]);

      await waitFor(() => {
        expect(
          screen.getByText(/switched to scene: already played harbor/i),
        ).toBeInTheDocument();
      });
      const reused = useGameStore
        .getState()
        .sceneState.scenes.find((s) => s.id === 'played-scene-id');
      expect(reused!.fog?.shapes).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('handles deploying and starting an encounter', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 2 },
      plan: mockPlan,
    });

    vi.mocked(
      campaignPrepClient.deployActivationEncounter,
    ).mockResolvedValueOnce({
      encounterRunId: 'run-ambush-99',
      duplicate: false,
      activation: { ...mockActivation, currentStepIndex: 2 },
    });

    vi.mocked(commandClient.startEncounter).mockResolvedValueOnce({
      success: true,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
    });

    const deployBtn = screen.getByRole('button', { name: /deploy encounter/i });
    fireEvent.click(deployBtn);

    await waitFor(() => {
      expect(campaignPrepClient.deployActivationEncounter).toHaveBeenCalledWith(
        mockActivation.campaignId,
        mockActivation.id,
        mockPlan.steps[2].id,
        { sceneId: 'scene-docks-1' },
      );
      expect(
        screen.getByText(/encounter deployed on active scene/i),
      ).toBeInTheDocument();
    });

    const startCombatBtn = screen.getByRole('button', {
      name: /start combat/i,
    });
    fireEvent.click(startCombatBtn);

    await waitFor(() => {
      expect(commandClient.startEncounter).toHaveBeenCalledWith(
        'camp-123',
        'run-ambush-99',
      );
      expect(panelRegistry.open).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'encounter',
          id: 'run-ambush-99',
        }),
      );
    });
  });

  it('advances to next beat and updates activation progress', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: mockActivation,
      plan: mockPlan,
    });

    vi.mocked(campaignPrepClient.advanceActivationStep).mockResolvedValueOnce({
      ...mockActivation,
      currentStepIndex: 1,
      stepStates: {
        'step-1': { completed: true, completedAt: new Date().toISOString() },
      },
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Recap & Harbor Welcome')).toBeInTheDocument();
    });

    const advanceBtn = screen.getByRole('button', {
      name: /complete & next beat/i,
    });
    fireEvent.click(advanceBtn);

    await waitFor(() => {
      expect(campaignPrepClient.advanceActivationStep).toHaveBeenCalledWith(
        'camp-123',
        'act-123',
        'step-1',
        0,
        7,
      );
    });
  });

  it('shows an actionable error when advancing a beat fails', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: mockActivation,
      plan: mockPlan,
    });
    vi.mocked(campaignPrepClient.advanceActivationStep).mockRejectedValueOnce(
      new Error('Campaign DM access required'),
    );

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    fireEvent.click(
      await screen.findByRole('button', {
        name: /complete & next beat/i,
      }),
    );

    expect(
      await screen.findByRole('alert', {
        name: '',
      }),
    ).toHaveTextContent('Campaign DM access required');
  });

  it('reloads the active plan when a progress write loses a revision race', async () => {
    const { CampaignPrepRequestError } =
      await import('../../../../src/services/campaignPrepClient');
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValue({
      activation: mockActivation,
      plan: mockPlan,
    });
    vi.mocked(campaignPrepClient.advanceActivationStep).mockRejectedValueOnce(
      new CampaignPrepRequestError('Failed to advance (409): stale', 409),
    );

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /complete & next beat/i }),
    );

    await waitFor(() => {
      expect(campaignPrepClient.getActiveSessionPlan).toHaveBeenCalledTimes(2);
    });
  });

  it('shares handout and opens entry', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 3 },
      plan: mockPlan,
    });
    vi.mocked(commandClient.revealHandout).mockResolvedValueOnce({
      success: true,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Harbor Map Handout')).toBeInTheDocument();
    });

    const shareBtn = screen.getByRole('button', { name: /reveal handout/i });
    fireEvent.click(shareBtn);

    await waitFor(() => {
      expect(commandClient.revealHandout).toHaveBeenCalledWith(
        'camp-123',
        mockPlan.steps[3].assetRef,
        'Harbor Map Handout',
        'step-4',
      );
      expect(
        screen.getByText(/handout revealed to players/i),
      ).toBeInTheDocument();
    });

    // Expand step 5
    fireEvent.click(screen.getByText('Captain Serin Profile'));
    const viewEntryBtn = screen.getByRole('button', {
      name: /view campaign entry/i,
    });
    fireEvent.click(viewEntryBtn);
    expect(panelRegistry.open).toHaveBeenCalledWith({
      kind: 'campaign-entry',
      id: 'entry-serin-1',
      campaignId: 'camp-123',
      revision: 1,
      title: 'Captain Serin Profile',
    });
  });

  it('renders error state and handles retry button', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan)
      .mockRejectedValueOnce(new Error('Network disconnected'))
      .mockResolvedValueOnce({
        activation: mockActivation,
        plan: mockPlan,
      });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Error Loading Plan')).toBeInTheDocument();
      expect(screen.getByText('Network disconnected')).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /retry/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(
        screen.getByText('Session 12 - The Glass Harbor'),
      ).toBeInTheDocument();
    });
  });

  it('handles encounter deployment error gracefully', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 2 },
      plan: mockPlan,
    });

    vi.mocked(
      campaignPrepClient.deployActivationEncounter,
    ).mockRejectedValueOnce(new Error('Encounter template missing'));

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
    });

    const deployBtn = screen.getByRole('button', { name: /deploy encounter/i });
    fireEvent.click(deployBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/encounter template missing/i),
      ).toBeInTheDocument();
    });
  });

  it('refuses to start combat before the encounter is deployed', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: { ...mockActivation, currentStepIndex: 2 },
      plan: mockPlan,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );
    await waitFor(() => {
      expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /start combat/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/deploy the encounter before/i),
      ).toBeInTheDocument();
    });
    expect(commandClient.startEncounter).not.toHaveBeenCalled();
  });

  it('starts combat from the run id persisted on the activation', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: {
        ...mockActivation,
        currentStepIndex: 2,
        stepStates: {
          [mockPlan.steps[2].id]: {
            completed: false,
            encounterRunId: '77777777-7777-4777-8777-777777777777',
          },
        },
      },
      plan: mockPlan,
    });
    vi.mocked(commandClient.startEncounter).mockResolvedValueOnce({
      success: true,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );
    await waitFor(() => {
      expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /start combat/i }));

    await waitFor(() => {
      expect(commandClient.startEncounter).toHaveBeenCalledWith(
        'camp-123',
        '77777777-7777-4777-8777-777777777777',
      );
    });
  });

  it('handles combat start error gracefully', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: {
        ...mockActivation,
        currentStepIndex: 2,
        stepStates: {
          [mockPlan.steps[2].id]: {
            completed: false,
            encounterRunId: '77777777-7777-4777-8777-777777777777',
          },
        },
      },
      plan: mockPlan,
    });

    vi.mocked(commandClient.startEncounter).mockRejectedValueOnce(
      new Error('Combat start failed'),
    );

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('Smuggler Ambush')).toBeInTheDocument();
    });

    const startCombatBtn = screen.getByRole('button', {
      name: /start combat/i,
    });
    fireEvent.click(startCombatBtn);

    await waitFor(() => {
      expect(screen.getByText(/combat start failed/i)).toBeInTheDocument();
    });
  });

  it('jumps to another step when Set Active is clicked and handles refresh', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValue({
      activation: mockActivation,
      plan: mockPlan,
    });

    vi.mocked(
      campaignPrepClient.updateActivationProgress,
    ).mockResolvedValueOnce({
      ...mockActivation,
      currentStepIndex: 4,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(
        screen.getByText('Session 12 - The Glass Harbor'),
      ).toBeInTheDocument();
    });

    // Expand step 5
    fireEvent.click(screen.getByText('Captain Serin Profile'));
    const setActiveBtn = screen.getByRole('button', { name: /set active/i });
    fireEvent.click(setActiveBtn);

    await waitFor(() => {
      expect(campaignPrepClient.updateActivationProgress).toHaveBeenCalledWith(
        'camp-123',
        'act-123',
        { currentStepIndex: 4, expectedRevision: 7 },
      );
    });

    // Click refresh button in header
    const refreshBtn = screen.getByRole('button', {
      name: /refresh run sheet/i,
    });
    fireEvent.click(refreshBtn);
    expect(campaignPrepClient.getActiveSessionPlan).toHaveBeenCalledTimes(2);
  });

  it('renders parallel threads section separately from main timeline', async () => {
    const planWithParallel = {
      ...mockPlan,
      steps: [
        {
          id: 'step-main-1',
          title: 'Opening Recap',
          estimatedMinutes: 10,
          visibility: 'players' as const,
          type: 'reminder' as const,
          track: 'main' as const,
          text: 'Set the scene.',
        },
        {
          id: 'step-parallel-1',
          title: 'Quest: Find the Ember Key',
          estimatedMinutes: 0,
          visibility: 'dm-only' as const,
          type: 'open-entry' as const,
          track: 'parallel' as const,
          entryRef: {
            target: 'campaign-object' as const,
            campaignId: 'camp-123',
            id: 'entry-ember-key',
            revision: 1,
          },
        },
        {
          id: 'step-parallel-2',
          title: 'Decision: Trust Selka Marr?',
          estimatedMinutes: 0,
          visibility: 'dm-only' as const,
          type: 'reminder' as const,
          track: 'parallel' as const,
          text: 'Note the party instinct — no forced resolution.',
        },
      ],
    };

    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      plan: planWithParallel,
      activation: mockActivation,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(
        screen.getByText('Session 12 - The Glass Harbor'),
      ).toBeInTheDocument();
    });

    // Main step visible
    expect(screen.getByText('Opening Recap')).toBeInTheDocument();

    const parallelTab = screen.getByRole('tab', { name: 'Parallel (2)' });
    expect(parallelTab).toBeInTheDocument();
    fireEvent.click(parallelTab);

    // Parallel section header
    expect(screen.getByText('Parallel Threads')).toBeInTheDocument();

    // Parallel steps visible
    expect(screen.getByText('Quest: Find the Ember Key')).toBeInTheDocument();
    expect(screen.getByText('Decision: Trust Selka Marr?')).toBeInTheDocument();

    // Header shows correct beat count (only main steps)
    expect(screen.getByText('1 beats')).toBeInTheDocument();
    // Parallel count in header meta
    expect(screen.getByText('+2 parallel')).toBeInTheDocument();
  });

  it('allows parallel steps to be toggled done independently of currentStepIndex', async () => {
    const planWithParallel = {
      ...mockPlan,
      steps: [
        {
          id: 'step-main-1',
          title: 'Opening Recap',
          estimatedMinutes: 10,
          visibility: 'players' as const,
          type: 'reminder' as const,
          track: 'main' as const,
          text: 'Set the scene.',
        },
        {
          id: 'step-parallel-1',
          title: 'Handout: Port Authority Writ',
          estimatedMinutes: 2,
          visibility: 'players' as const,
          type: 'share-handout' as const,
          publicText: 'A crate arrived.',
          track: 'parallel' as const,
          assetRef: {
            target: 'asset' as const,
            assetId: 'asset-writ',
          },
        },
      ],
    };

    const updatedActivation = {
      ...mockActivation,
      stepStates: {
        'step-parallel-1': {
          completed: true,
          completedAt: new Date().toISOString(),
          completedBy: 'dm-user-1',
        },
      },
    };

    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      plan: planWithParallel,
      activation: { ...mockActivation, currentStepIndex: 0 },
    });
    vi.mocked(
      campaignPrepClient.updateActivationProgress,
    ).mockResolvedValueOnce(updatedActivation);

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('tab', { name: 'Parallel (1)' }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Parallel (1)' }));
    expect(
      screen.getByText('Handout: Port Authority Writ'),
    ).toBeInTheDocument();

    // Expand the parallel step
    fireEvent.click(screen.getByText('Handout: Port Authority Writ'));

    await waitFor(() => {
      // The "Mark Done" toggle button should be available even though
      // currentStepIndex is 0 (the main step hasn't advanced)
      expect(
        screen.getByRole('button', { name: /mark done/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /mark done/i }));

    await waitFor(() => {
      expect(campaignPrepClient.updateActivationProgress).toHaveBeenCalledWith(
        'camp-123',
        'act-123',
        expect.objectContaining({
          expectedRevision: 7,
          stepStates: expect.objectContaining({
            'step-parallel-1': expect.objectContaining({ completed: true }),
          }),
        }),
      );
    });
  });

  it('marks the active session completed and can reopen it', async () => {
    vi.mocked(campaignPrepClient.getActiveSessionPlan).mockResolvedValueOnce({
      activation: mockActivation,
      plan: mockPlan,
    });
    vi.mocked(campaignPrepClient.updateActivationProgress)
      .mockResolvedValueOnce({ ...mockActivation, status: 'completed' })
      .mockResolvedValueOnce({ ...mockActivation, status: 'active' });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    const completeButton = await screen.findByRole('button', {
      name: /complete session/i,
    });
    fireEvent.click(completeButton);

    await waitFor(() => {
      expect(campaignPrepClient.updateActivationProgress).toHaveBeenCalledWith(
        'camp-123',
        'act-123',
        { status: 'completed', expectedRevision: 7 },
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /reopen session/i }));
    await waitFor(() => {
      expect(
        campaignPrepClient.updateActivationProgress,
      ).toHaveBeenLastCalledWith('camp-123', 'act-123', {
        expectedRevision: 7,
        status: 'active',
      });
    });
  });

  it('clears feedback caches when activation.id changes and offers outcome save/retry on completion (CS-INT-05, CS-INT-12)', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 503,
    })) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);

    vi.mocked(campaignPrepClient.getActiveSessionPlan)
      .mockResolvedValueOnce({
        activation: mockActivation,
        plan: mockPlan,
      })
      .mockResolvedValueOnce({
        activation: { ...mockActivation, id: 'act-restarted', revision: 1 },
        plan: mockPlan,
      });

    vi.mocked(campaignPrepClient.advanceActivationStep).mockResolvedValueOnce({
      ...mockActivation,
      currentStepIndex: 1,
      revision: 8,
    });
    vi.mocked(campaignPrepClient.updateActivationProgress).mockResolvedValueOnce({
      ...mockActivation,
      status: 'completed',
      revision: 8,
    });

    render(
      <SessionPlanPanel isPopout={false} link={mockLink} onClose={vi.fn()} />,
    );

    await screen.findByText('Session 12 - The Glass Harbor');
    // Type an unsaved private outcome
    fireEvent.click(screen.getByText('Record outcome'));
    const outcomeBox = screen.getByLabelText('Private session outcome');
    fireEvent.change(outcomeBox, {
      target: { value: 'Spared the harbormaster' },
    });

    // Click Complete Session -> inline prompt appears instead of losing outcome
    fireEvent.click(screen.getByRole('button', { name: /complete session/i }));
    const saveAndFinishBtn = await screen.findByRole('button', {
      name: 'Save outcome and finish',
    });
    await screen.findByRole('button', { name: 'Finish without outcome' });

    // First attempt fails -> outcome text stays intact and completion does not run yet
    fireEvent.click(saveAndFinishBtn);
    await screen.findByText(/Save unconfirmed/i);
    expect(outcomeBox).toHaveValue('Spared the harbormaster');
    expect(campaignPrepClient.updateActivationProgress).not.toHaveBeenCalled();

    // Retry succeeds -> outcome clears and session finishes showing Completed Run Summary
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 201,
        json: async () => ({ id: 'note-1' }),
      })) as unknown as typeof fetch,
    );
    fireEvent.click(saveAndFinishBtn);
    const completedSummary = await screen.findByTestId('completed-run-summary');
    expect(completedSummary).toHaveTextContent(
      /Run completed for Session 12 - The Glass Harbor/i,
    );
    expect(
      screen.getByRole('link', { name: /review in studio/i }),
    ).toHaveAttribute('href', expect.stringContaining('/campaigns/camp-123/notes?tab=inbox'));

    // Refresh loads a restarted activation -> old completed state & feedback cleared
    fireEvent.click(screen.getByRole('button', { name: 'Refresh run sheet' }));
    await waitFor(() => {
      expect(screen.queryByTestId('completed-run-summary')).toBeNull();
    });
    vi.unstubAllGlobals();
  });
});
