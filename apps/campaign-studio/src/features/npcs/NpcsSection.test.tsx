import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import { renderInSection, renderSection } from '@/features/section-shell/testUtils';

import { NpcsSection, npcDraftToPatch } from './NpcsSection';

const withNpcParam = (prefix: string) => (
  <Routes>
    <Route path={`${prefix}/npcs/:npcId`} element={<NpcsSection />} />
  </Routes>
);

describe('NpcsSection', () => {
  it('lists NPCs grouped by faction and selects from the URL', () => {
    renderSection('/demo/ashes-of-veyra/npcs/npc-captain-serin');
    const nav = screen.getByRole('navigation', { name: 'NPC list' });
    expect(
      within(nav).getByRole('heading', { name: 'Unaffiliated' }),
    ).toBeVisible();
    expect(
      within(nav).getByRole('link', { name: /Captain Serin Dhal/ }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Captain Serin Dhal' }),
    ).toBeVisible();
    expect(screen.getByText('Motivation')).toBeVisible();
    expect(screen.getByText('Relationship to party')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /Find the Ember Key/ }),
    ).toBeVisible();
  });

  it('is read-only on examples', () => {
    renderSection('/demo/ashes-of-veyra/npcs/npc-captain-serin');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add NPC/ })).toBeNull();
  });

  it('shows a Leads chip for faction leaders', () => {
    renderSection('/demo/ashes-of-veyra/npcs/npc-elian-rook');
    expect(
      screen.getByRole('link', { name: /Harbor Watch \(Leads\)/ }),
    ).toBeVisible();
  });

  it('never shows the Unused marker on an active campaign', () => {
    renderSection('/demo/ashes-of-veyra/npcs');
    expect(screen.queryByText('Unused')).toBeNull();
  });

  it('shows not-found for unknown ids', () => {
    renderSection('/demo/ashes-of-veyra/npcs/npc-nope');
    expect(screen.getByText('Not found in this campaign')).toBeVisible();
  });

  it.each([
    ['crown-of-cinders', 'Prince Corvin Vell'],
    ['lanterns-of-mourningfen', 'Reeve Hesper Crane'],
    ['stars-below-kharad', 'Foreman Tamsin Brack'],
  ])('renders %s NPCs', (slug, name) => {
    renderSection(`/demo/${slug}/npcs`);
    expect(screen.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  });

  it('shows an empty list on a real campaign', async () => {
    renderSection('/campaigns/campaign-blank/npcs');
    expect(await screen.findByText('No NPCs yet.')).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'NPCs' })).toBeVisible(),
    );
  });

  it('toggles player view preview on an NPC detail and hides DM connections', async () => {
    const { user } = renderSection('/demo/ashes-of-veyra/npcs/npc-captain-serin');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Captain Serin Dhal' }),
    ).toBeVisible();

    const toggle = screen.getByRole('button', {
      name: 'Preview what players see',
    });
    expect(toggle).toBeVisible();

    await user.click(toggle);

    expect(
      screen.getByRole('region', { name: 'Player view preview notice' }),
    ).toBeInTheDocument();

    const exitBtn = screen.getByRole('button', {
      name: 'Exit player view preview',
    });
    await user.click(exitBtn);

    expect(
      screen.queryByRole('region', { name: 'Player view preview notice' }),
    ).toBeNull();
  });

  it('opens and closes monster stat block preview popover', async () => {
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const withMonsterRef = {
      ...bundle,
      npcs: bundle.npcs.map((npc) =>
        npc.id === 'npc-captain-serin'
          ? { ...npc, statBlockRef: { slug: 'guard', ruleset: '2014' as const } }
          : npc,
      ),
    };
    const { user } = renderInSection(withNpcParam('/demo/ashes-of-veyra'), {
      slug: 'ashes-of-veyra',
      path: '/demo/ashes-of-veyra/npcs/npc-captain-serin',
      store: { bundle: withMonsterRef },
      singlePane: false,
    });

    const trigger = screen.getByRole('button', {
      name: 'Preview guard stat block',
    });
    expect(trigger).toBeInTheDocument();
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', {
      name: 'guard stat block details',
    });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('Guard')).toBeInTheDocument();
    expect(within(dialog).getByText('Medium humanoid, CR 1/8')).toBeInTheDocument();

    await user.click(trigger);
    expect(screen.queryByRole('dialog', { name: 'guard stat block details' })).toBeNull();
  });

  it('renders portrait image when portraitUrl is present', () => {
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const withPortrait = {
      ...bundle,
      npcs: bundle.npcs.map((npc) =>
        npc.id === 'npc-captain-serin'
          ? { ...npc, portraitUrl: 'https://example.com/serin.jpg' }
          : npc,
      ),
    };
    renderInSection(withNpcParam('/demo/ashes-of-veyra'), {
      slug: 'ashes-of-veyra',
      path: '/demo/ashes-of-veyra/npcs/npc-captain-serin',
      store: { bundle: withPortrait },
      singlePane: false,
    });

    const portraits = screen.getAllByRole('img', { name: 'Captain Serin Dhal' });
    expect(portraits.length).toBeGreaterThan(0);
    expect(portraits[0]).toHaveAttribute('src', 'https://example.com/serin.jpg');
  });

  it('toggles pinning on NPCs', async () => {
    const togglePin = vi.fn();
    const { user } = renderInSection(withNpcParam('/campaigns/campaign-blank'), {
      path: '/campaigns/campaign-blank/npcs/npc-captain-serin',
      store: { editable: true, togglePin },
      singlePane: false,
    });
    const header = screen
      .getByRole('heading', { level: 2, name: 'Captain Serin Dhal' })
      .closest('article')!;
    const pinButton = within(header).getByRole('button', { name: 'Pin' });
    await user.click(pinButton);
    expect(togglePin).toHaveBeenCalledWith('npc-captain-serin');
  });
});

describe('npcDraftToPatch', () => {
  const initial = {
    name: 'A',
    role: 'r',
    ancestry: '',
    motivation: '',
    relationship: '',
    tags: 'x',
    factionId: 'f1',
  };
  it('emits only changed fields and converts tags and faction', () => {
    expect(
      npcDraftToPatch(
        { ...initial, role: 'boss', tags: 'a, b ,', factionId: 'f2' },
        initial,
        { factionIds: ['f1', 'f3'] },
      ),
    ).toEqual({ role: 'boss', tags: ['a', 'b'], factionIds: ['f2', 'f3'] });
    expect(npcDraftToPatch(initial, initial, { factionIds: ['f1'] })).toEqual(
      {},
    );
    expect(
      npcDraftToPatch({ ...initial, factionId: '' }, initial, {
        factionIds: ['f1', 'f3'],
      }),
    ).toEqual({ factionIds: ['f3'] });
  });

  it('converts combatSummary and statBlockRef in patches', () => {
    expect(
      npcDraftToPatch(
        { ...initial, hp: '25', ac: '15', cr: '1', statBlockSlug: 'guard' },
        initial,
        { factionIds: [] },
      ),
    ).toEqual({
      combatSummary: { hp: 25, maxHp: 25, ac: 15, cr: '1' },
      statBlockRef: { slug: 'guard', ruleset: '2014' },
    });

    expect(
      npcDraftToPatch(
        { ...initial, hp: '', ac: '', cr: '', statBlockSlug: '' },
        { ...initial, hp: '25', ac: '15', cr: '1', statBlockSlug: 'guard' },
        { factionIds: [] },
      ),
    ).toEqual({
      combatSummary: undefined,
      statBlockRef: undefined,
    });
  });

  it('derives ruleset 2024 when campaign edition is 2024 and diffs portraitUrl', () => {
    expect(
      npcDraftToPatch(
        { ...initial, statBlockSlug: 'guard', portraitUrl: 'https://img.test/pic.png' },
        initial,
        { factionIds: [] },
        '2024 revision',
      ),
    ).toEqual({
      statBlockRef: { slug: 'guard', ruleset: '2024' },
      portraitUrl: 'https://img.test/pic.png',
    });
  });

  it('diffs CR and alignment edits cleanly (CSA-43)', () => {
    expect(
      npcDraftToPatch(
        { ...initial, hp: '22', ac: '14', cr: '1/2', alignment: 'Chaotic Good' },
        initial,
        { factionIds: [] },
      ),
    ).toEqual({
      alignment: 'Chaotic Good',
      combatSummary: { hp: 22, maxHp: 22, ac: 14, cr: '1/2' },
    });
  });
});
