import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import {
  renderInSection,
  renderSection,
} from '@/features/section-shell/testUtils';

import { buildSessionsModel } from './sessionsModels';
import { SessionsSection } from './SessionsSection';

const SLUGS = [
  'ashes-of-veyra',
  'crown-of-cinders',
  'lanterns-of-mourningfen',
  'stars-below-kharad',
  'tides-of-betrayal',
  'silent-night-deadly-audit',
];

function bundleOf(slug: string) {
  const bundle = getFixtureBundle(slug, 'test');
  if (!bundle) throw new Error(slug);
  return bundle;
}

describe('SessionsSection', () => {
  it.each(SLUGS)('%s renders a timeline and a default detail', (slug) => {
    const model = buildSessionsModel(bundleOf(slug));
    renderSection(`/demo/${slug}/sessions`);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sessions' }),
    ).toBeTruthy();
    const nav = screen.getByRole('navigation', {
      name: `Session ${model.timelineLabel.toLowerCase()}`,
    });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(model.totalCount);
    const current = links.find(
      (link) => link.getAttribute('aria-current') === 'page',
    );
    expect(current?.getAttribute('href')).toContain(
      `/sessions/${model.defaultSessionId}`,
    );
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(
      0,
    );
  });

  it('shows Open run sheet only for sessions with a plan', () => {
    const bundle = bundleOf('ashes-of-veyra');
    const planned = bundle.sessions.find((s) => s.plan);
    const unplanned = bundle.sessions.find((s) => !s.plan);
    expect(planned).toBeTruthy();
    const first = renderSection(`/demo/ashes-of-veyra/sessions/${planned?.id}`);
    const link = screen.getByRole('link', { name: 'Open run sheet' });
    expect(link.getAttribute('href')).toBe(
      `/demo/ashes-of-veyra/sessions/${planned?.id}/plan`,
    );
    first.unmount();
    if (unplanned) {
      renderSection(`/demo/ashes-of-veyra/sessions/${unplanned.id}`);
      expect(screen.queryByRole('link', { name: 'Open run sheet' })).toBeNull();
    }
  });

  it('navigates when a row is clicked', async () => {
    const { user } = renderSection('/demo/ashes-of-veyra/sessions');
    const target = bundleOf('ashes-of-veyra').sessions.find(
      (s) => s.number === 1,
    );
    const nav = screen.getByRole('navigation', { name: /Session/ });
    const row = within(nav)
      .getAllByRole('link')
      .find((l) => l.getAttribute('href')?.endsWith(`/${target?.id}`));
    expect(row).toBeTruthy();
    await user.click(row as HTMLElement);
    expect(screen.getByTestId('location').textContent).toContain(
      `/sessions/${target?.id}`,
    );
  });

  it('shows not found for an unknown session id', () => {
    renderSection('/demo/ashes-of-veyra/sessions/session-nope');
    expect(screen.getByText('Not found in this campaign')).toBeTruthy();
  });

  it('filters by status through the query string', async () => {
    const { user } = renderSection('/demo/ashes-of-veyra/sessions');
    await user.selectOptions(screen.getByLabelText('Status'), 'complete');
    const expected = bundleOf('ashes-of-veyra').sessions.filter(
      (s) => s.status === 'complete',
    ).length;
    const nav = screen.getByRole('navigation', { name: /Session/ });
    expect(within(nav).getAllByRole('link')).toHaveLength(expected);
  });

  it('shows an empty state for a real campaign and gates planning on store.editable (CSA-23)', () => {
    renderSection('/campaigns/campaign-blank/sessions');
    expect(screen.getByText('No sessions yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Plan a session' })).toBeNull();

    renderInSection(
      <Routes>
        <Route path="/campaigns/:campaignId/sessions" element={<SessionsSection />} />
      </Routes>,
      {
        path: '/campaigns/campaign-blank/sessions',
        store: {
          bundle: { ...bundleOf('ashes-of-veyra'), sessions: [] },
          editable: true,
        },
      },
    );
    expect(screen.getByRole('button', { name: 'Plan a session' })).toBeTruthy();
  });

  it('opens SessionPlannerModal when clicking Plan a session header button in editable store', async () => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
    }
    const { user } = renderInSection(
      <Routes>
        <Route path="/campaigns/:campaignId/sessions" element={<SessionsSection />} />
      </Routes>,
      {
        path: '/campaigns/campaign-blank/sessions',
        store: { bundle: bundleOf('ashes-of-veyra'), editable: true },
      },
    );
    const planBtn = screen.getByTestId('plan-session-header-btn');
    await user.click(planBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Plan a Session/)).toBeInTheDocument();
  });

  it('opens SessionPlannerModal pre-filled when clicking Edit plan in editable store and surfaces status update error', async () => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
    }
    const bundle = bundleOf('ashes-of-veyra');
    const sessionWithPlan = bundle.sessions.find((s) => s.plan)!;
    const updateItem = vi
      .fn()
      .mockResolvedValue({ ok: false, error: 'Status save failed.' });
    const { user } = renderInSection(
      <Routes>
        <Route
          path="/campaigns/:campaignId/sessions/:sessionId"
          element={<SessionsSection />}
        />
      </Routes>,
      {
        path: `/campaigns/campaign-blank/sessions/${sessionWithPlan.id}`,
        store: { bundle, editable: true, updateItem },
      },
    );
    await user.selectOptions(
      screen.getByTestId(`status-select-${sessionWithPlan.id}`),
      'complete',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Status save failed.',
    );

    const editBtn = screen.getByTestId(`edit-plan-btn-${sessionWithPlan.id}`);
    await user.click(editBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`Plan Session #${sessionWithPlan.number}`)),
    ).toBeInTheDocument();
  });

  it('opens RunSheetExportModal when clicking Export / Print button', async () => {
    const bundle = bundleOf('ashes-of-veyra');
    const sessionToExport = bundle.sessions[0];
    const { user } = renderSection(`/demo/ashes-of-veyra/sessions/${sessionToExport?.id}`);

    const exportBtn = screen.getByTestId(`export-runsheet-btn-${sessionToExport?.id}`);
    expect(exportBtn).toBeInTheDocument();
    await user.click(exportBtn);

    expect(
      screen.getByRole('dialog', { name: /Session Run Sheet Export/i }),
    ).toBeInTheDocument();
  });
});
