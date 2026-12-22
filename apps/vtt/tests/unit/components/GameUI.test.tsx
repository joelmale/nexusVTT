import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GameUI } from '@/components/GameUI';
import { useCharacterStore } from '@/stores/characterStore';

let mockCurrentUser = { id: 'host-1', name: 'Host', type: 'host', isSpectator: false };
let mockActivePanels: string[] = ['dice'];
const mockSelectPanel = vi.fn();

// Mock dependencies
vi.mock('@/stores/gameStore', () => ({
  useActiveScene: vi.fn(() => ({ id: 'scene-1', name: 'Test Scene' })),
  useScenes: vi.fn(() => [{ id: 'scene-1', name: 'Test Scene' }]),
  useSettings: vi.fn(() => ({ enableGlassmorphism: false })),
  useColorScheme: vi.fn(() => ({ primary: '#000000', secondary: '#000000', background: '#000000', surface: '#000000', text: '#000000' })),
  useIsHost: vi.fn(() => true),
  useSession: vi.fn(() => ({ user: mockCurrentUser })),
  useSceneState: vi.fn(() => ({ scenes: [{ id: 'scene-1', name: 'Test Scene' }], activeSceneId: 'scene-1' })),
  // Selector-aware: the real useGameStore is `useGameStore(selector)`, so a
  // stub that ignores the selector and returns its whole fake state hands
  // every caller the wrong value. useThemeSync selects settings.colorScheme
  // and then does string maths on it, which is how that bug surfaced.
  useGameStore: Object.assign(
    vi.fn((selector?: (state: unknown) => unknown) => {
      const state = {
        user: mockCurrentUser,
        activeSceneId: 'scene-1',
        leaveRoom: vi.fn(),
        syncGameStateToServer: vi.fn(),
        settings: {
          theme: 'dark',
          colorScheme: {
            id: 'nexus-default',
            name: 'Nexus Default',
            primary: '#6366F1',
            secondary: '#8B5CF6',
            accent: '#06B6D4',
            surface: '#1E293B',
            text: '#F8FAFC',
          },
        },
      };
      return typeof selector === 'function' ? selector(state) : state;
    }),
    { getState: vi.fn(() => ({ activeSceneId: 'scene-1' })) }
  ),
  useServerRoomCode: vi.fn(() => 'TEST-123'),
}));

// Partial mock: modules downstream of GameUI (WorkspaceMenu ->
// layoutWorkspaceStore) read other exports of this store at module scope, so a
// factory that returns only the hooks breaks collection whenever a new export
// lands. Spread the real module and override just what this suite stubs.
vi.mock('@/stores/uiStackStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/stores/uiStackStore')>()),
  useUIStackStore: vi.fn((selector) => {
    // Return mock state based on the selector function's string representation
    const selectorStr = selector.toString();
    if (selectorStr.includes('activePanels')) return mockActivePanels;
    if (selectorStr.includes('togglePanel')) return vi.fn();
    if (selectorStr.includes('selectPanel')) return mockSelectPanel;
    return vi.fn();
  }),
  useStackZIndex: vi.fn(() => 70),
}));

vi.mock('@/components/Scene/SceneCanvas', () => ({
  SceneCanvas: () => <div data-testid="scene-canvas">Mock Canvas</div>,
}));

vi.mock('@/components/DiceBox3D', () => ({
  DiceBox3D: () => <div id="dice-box" data-testid="dice-box">Mock DiceBox3D</div>,
}));

vi.mock('@/components/Panels/SessionPlanPanel', () => ({
  SessionPlanPanel: () => (
    <div data-testid="session-plan-panel">Mock SessionPlanPanel</div>
  ),
}));

vi.mock('@/components/FloatingPanel', () => ({
  FloatingPanel: ({ children, panelId }: { children: React.ReactNode, panelId: string }) => (
    <div data-testid={`floating-panel-${panelId}`} className="mock-floating-panel">
      {children}
    </div>
  ),
}));

vi.mock('@/components/Generator/GeneratorOverlay', () => ({
  GeneratorOverlay: ({ children }: { children: React.ReactNode }) => <div data-testid="generator-overlay">{children}</div>,
}));

vi.mock('@/components/ContextPanel', () => ({
  ContextPanel: () => <div data-testid="context-panel">Mock ContextPanel</div>,
}));

vi.mock('@/components/GameToolbar', () => ({
  GameToolbar: () => <div data-testid="game-toolbar">Mock GameToolbar</div>,
}));

vi.mock('@/components/PlayerClusterFloating', () => ({
  PlayerClusterFloating: () => <div data-testid="player-cluster">Mock PlayerCluster</div>,
}));

describe('GameUI Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActivePanels = ['dice'];
    mockCurrentUser = { id: 'host-1', name: 'Host', type: 'host', isSpectator: false };
    // The real (unmocked) children log warnings from async effects that can
    // land after the test finishes. Vitest then fails the run with an
    // EnvironmentTeardownError ("Closing rpc while onUserConsoleLog was
    // pending"), so keep this suite's console quiet.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.mocked(console.warn).mockRestore();
    vi.mocked(console.error).mockRestore();
  });

  it('renders DiceBox3D outside of the scene-content-relative div to prevent z-index occlusion', async () => {
    render(<GameUI />);
    
    // Find the scene-content-relative div
    const sceneContent = document.querySelector('.scene-content-relative');
    expect(sceneContent).toBeInTheDocument();
    
    // Find the dice-box container
    // Need to use findByTestId because it's lazy loaded
    const diceBox = await screen.findByTestId('dice-box');
    expect(diceBox).toBeInTheDocument();
    
    // Regression check: Ensure the dice-box is NOT a child of sceneContent
    // This is critical because scene-content-relative creates a z-index stacking context (z-index: 1),
    // which traps the 3D dice behind floating panels (z-index: 70).
    expect(sceneContent?.contains(diceBox)).toBe(false);
  });

  it('renders onboarding banner when player has no character', async () => {
    mockCurrentUser = { id: 'p1', name: 'Mia', type: 'player', isSpectator: false };
    useCharacterStore.setState({ characters: [] });

    render(<GameUI />);

    const banner = await screen.findByTestId('desktop-onboarding-banner');
    expect(banner).toBeInTheDocument();
    expect(
      screen.getByText("You don't have a character assigned to this game yet."),
    ).toBeInTheDocument();

    const openBtn = screen.getByRole('button', { name: /Open Characters/i });
    fireEvent.click(openBtn);
    expect(mockSelectPanel).toHaveBeenCalledWith('characters');

    const dismissBtn = screen.getByRole('button', { name: /Dismiss banner/i });
    fireEvent.click(dismissBtn);
    expect(screen.queryByTestId('desktop-onboarding-banner')).not.toBeInTheDocument();
  });

  it('does not render onboarding banner for host or player with character', async () => {
    mockCurrentUser = { id: 'host-1', name: 'Host', type: 'host', isSpectator: false };
    render(<GameUI />);
    expect(screen.queryByTestId('desktop-onboarding-banner')).not.toBeInTheDocument();
  });

  it('resolves pre-existing object panels such as Session Run Sheet on first render', () => {
    mockActivePanels = ['panel:session-plan:active'];
    render(<GameUI />);
    expect(screen.getByTestId('floating-panel-panel:session-plan:active')).toBeInTheDocument();
    expect(screen.getByTestId('session-plan-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('context-panel')).not.toBeInTheDocument();
  });
});

