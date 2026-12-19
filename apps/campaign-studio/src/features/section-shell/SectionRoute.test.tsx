import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import { CampaignContext } from '@/features/campaigns/CampaignContext';
import { CapabilityNoticeProvider } from '@/features/capability-notice';
import { StudioNavigationProvider } from '@/features/studio-shell/StudioNavigationProvider';

import type { BundleStore } from './bundleStore';
import { SectionRoute } from './SectionRoute';
import { TEST_CAMPAIGN } from './testUtils';
import type { BundleStoreState } from './useBundleStore';

const mockUseBundleStore = vi.fn<() => BundleStoreState>();

vi.mock('./useBundleStore', () => ({
  useBundleStore: () => mockUseBundleStore(),
}));

function renderSectionRoute(path = '/campaigns/c1/npcs') {
  return renderWithShell(
    <SectionRoute title="NPCs">
      <p>Section content</p>
    </SectionRoute>,
    path,
  );
}

function renderWithShell(node: React.ReactElement, path: string) {
  return {
    user: userEvent.setup(),
    ...renderRoute(node, path),
  };
}

function renderRoute(node: React.ReactElement, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CapabilityNoticeProvider>
        <StudioNavigationProvider>
          <CampaignContext.Provider
            value={{
              activeCampaign: TEST_CAMPAIGN,
              campaigns: [TEST_CAMPAIGN],
              createCampaign: vi.fn(),
              isDemoCampaign: false,
              reload: vi.fn(),
              rememberCampaign: vi.fn(),
              state: 'ready',
            }}
          >
            <Routes>
              <Route element={node} path="/campaigns/:campaignId/*" />
            </Routes>
          </CampaignContext.Provider>
        </StudioNavigationProvider>
      </CapabilityNoticeProvider>
    </MemoryRouter>,
  );
}

describe('SectionRoute', () => {
  const bundle = getFixtureBundle('ashes-of-veyra')!;

  beforeEach(() => {
    mockUseBundleStore.mockReset();
  });

  it('renders loading state while bundle store is loading', () => {
    mockUseBundleStore.mockReturnValue({ status: 'loading' });
    renderSectionRoute();
    expect(screen.getByText('Loading campaign…')).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('renders unavailable message for unknown demo slugs and missing campaigns', () => {
    mockUseBundleStore.mockReturnValue({
      status: 'missing',
      reason: 'unknown-slug',
    });
    const first = renderSectionRoute();
    expect(
      screen.getByRole('heading', { name: 'Example campaign unavailable' }),
    ).toBeVisible();
    first.unmount();

    mockUseBundleStore.mockReturnValue({
      status: 'missing',
      reason: 'error',
      message: 'Forbidden campaign.',
    });
    renderSectionRoute();
    expect(
      screen.getByRole('heading', { name: 'Campaign unavailable' }),
    ).toBeVisible();
    expect(screen.getByText('Forbidden campaign.')).toBeVisible();
  });

  it('renders an alert banner with Retry button when store.status is error (CSA-57)', async () => {
    const reload = vi.fn().mockResolvedValue(undefined);
    const store: BundleStore = {
      bundle,
      editable: true,
      status: 'error',
      error: 'Network timeout refreshing campaign.',
      updateItem: vi.fn().mockResolvedValue({ ok: true }),
      addItem: vi.fn().mockResolvedValue({ ok: true }),
      removeItem: vi.fn().mockResolvedValue({ ok: true }),
      restoreItem: vi.fn().mockResolvedValue({ ok: true }),
      reorderNotes: vi.fn().mockResolvedValue({ ok: true }),
      getBacklinks: vi.fn().mockResolvedValue([]),
      reload,
    };
    mockUseBundleStore.mockReturnValue({
      status: 'ready',
      basePath: '/campaigns/c1',
      store,
    });

    const { user } = renderSectionRoute();
    expect(screen.getByText('Section content')).toBeVisible();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Network timeout refreshing campaign.');

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reports archived or unavailable target when a deep-link hash is missing', () => {
    const store: BundleStore = {
      bundle,
      editable: false,
      status: 'ready',
      updateItem: vi.fn().mockResolvedValue({ ok: false }),
      addItem: vi.fn().mockResolvedValue({ ok: false }),
      reload: vi.fn().mockResolvedValue(undefined),
    };
    mockUseBundleStore.mockReturnValue({
      status: 'ready',
      basePath: '/campaigns/c1',
      store,
    });

    renderSectionRoute('/campaigns/c1/npcs#secret-missing-id');
    expect(
      screen.getByText('This record is archived or unavailable.'),
    ).toBeVisible();
  });
});
