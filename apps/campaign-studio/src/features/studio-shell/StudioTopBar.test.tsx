import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { CampaignContext } from '@/features/campaigns/CampaignContext';
import { TEST_CAMPAIGN } from '@/features/section-shell/testUtils';

import { StudioTopBar } from './StudioTopBar';

describe('StudioTopBar', () => {
  it('renders campaign context, VTT Home link, action buttons, and omits redundant NV button', async () => {
    const user = userEvent.setup();
    const onOpenNavigation = vi.fn();
    const onRestoreNavigation = vi.fn();
    const onQuickCapture = vi.fn();
    const onSearch = vi.fn();
    const onRelationshipWeb = vi.fn();
    const onTheme = vi.fn();
    const onSettings = vi.fn();

    render(
      <MemoryRouter initialEntries={[`/campaigns/${TEST_CAMPAIGN.id}/npcs`]}>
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
          <StudioTopBar
            contextLabel="Ashlands · NPCs"
            onOpenNavigation={onOpenNavigation}
            onQuickCapture={onQuickCapture}
            onRelationshipWeb={onRelationshipWeb}
            onRestoreNavigation={onRestoreNavigation}
            onSearch={onSearch}
            onSettings={onSettings}
            onTheme={onTheme}
          />
        </CampaignContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('Ashlands · NPCs')).toBeVisible();
    expect(screen.getByRole('link', { name: 'VTT Home' })).toHaveAttribute(
      'href',
      `/campaign-home?campaignId=${encodeURIComponent(TEST_CAMPAIGN.id)}`,
    );
    expect(screen.queryByRole('button', { name: 'NV' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Return to Nexus VTT' }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Open campaign navigation' }),
    );
    expect(onOpenNavigation).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Quick capture (Ctrl+Shift+N)' }),
    );
    expect(onQuickCapture).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Search campaign' }));
    expect(onSearch).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Open relationship web' }),
    );
    expect(onRelationshipWeb).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Change theme/i }));
    expect(onTheme).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Campaign settings' }));
    expect(onSettings).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', {
        name: 'Return to overview and expand campaign sidebar',
      }),
    );
    expect(onRestoreNavigation).toHaveBeenCalledTimes(1);
  });

  it('uses generic VTT Home link in demo campaigns', () => {
    render(
      <MemoryRouter initialEntries={['/demo/ashes-of-veyra/overview']}>
        <CampaignContext.Provider
          value={{
            activeCampaign: undefined,
            campaigns: [],
            createCampaign: vi.fn(),
            isDemoCampaign: true,
            reload: vi.fn(),
            rememberCampaign: vi.fn(),
            state: 'ready',
          }}
        >
          <StudioTopBar />
        </CampaignContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'VTT Home' })).toHaveAttribute(
      'href',
      '/campaign-home',
    );
  });
});
