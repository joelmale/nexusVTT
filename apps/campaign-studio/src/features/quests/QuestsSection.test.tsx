import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import { PlayerViewProvider } from '@/features/player-view';
import {
  renderInSection,
  renderSection,
} from '@/features/section-shell/testUtils';

import { QuestsSection } from './QuestsSection';

/** `renderInSection` has no route table, so provide the `:questId` param. */
const withQuestParam = (prefix: string) => (
  <Routes>
    <Route path={`${prefix}/quests/:questId`} element={<QuestsSection />} />
  </Routes>
);

describe('QuestsSection', () => {
  it('lists quests with progress and is read-only on examples', () => {
    renderSection('/demo/ashes-of-veyra/quests', { singlePane: false });
    const list = screen.getByRole('navigation', { name: 'Quest list' });
    expect(within(list).getByText('Find the Ember Key')).toBeInTheDocument();
    expect(
      within(list).getAllByLabelText(/objectives complete/).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Add quest/ })).toBeNull();
  });

  it('shows objectives with anchors and no Edit on examples', () => {
    renderSection('/demo/ashes-of-veyra/quests/quest-find-ember-key', {
      singlePane: false,
    });
    expect(
      screen.getByRole('heading', { level: 2, name: 'Find the Ember Key' }),
    ).toBeInTheDocument();
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const objective = bundle.objectives.find(
      (o) => o.questId === 'quest-find-ember-key',
    )!;
    const item = screen.getByText(objective.title).closest('li');
    expect(item).toHaveAttribute('id', `objective-${objective.id}`);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows resolution for complete quests', () => {
    const bundle = getFixtureBundle('stars-below-kharad')!;
    const quest = bundle.quests.find((q) => q.status === 'complete')!;
    const withRes = {
      ...bundle,
      quests: bundle.quests.map((q) =>
        q.id === quest.id ? { ...q, resolution: 'The gate stayed shut.' } : q,
      ),
    };
    renderInSection(withQuestParam('/demo/stars-below-kharad'), {
      slug: 'stars-below-kharad',
      path: `/demo/stars-below-kharad/quests/${quest.id}`,
      store: { bundle: withRes },
      singlePane: false,
    });
    expect(screen.getByText('The gate stayed shut.')).toBeInTheDocument();
  });

  it('renders for all four fixtures, with Open thread in the paused one', () => {
    for (const slug of [
      'ashes-of-veyra',
      'crown-of-cinders',
      'lanterns-of-mourningfen',
      'stars-below-kharad',
    ]) {
      const { unmount } = renderSection(`/demo/${slug}/quests`, {
        singlePane: false,
      });
      expect(
        screen.getByRole('heading', { level: 1, name: 'Quests' }),
      ).toBeInTheDocument();
      if (slug === 'lanterns-of-mourningfen') {
        expect(screen.getAllByText('Open thread').length).toBeGreaterThan(0);
      }
      unmount();
    }
  });

  it('renders an empty state on a real empty campaign', () => {
    renderSection('/campaigns/campaign-blank/quests', { singlePane: false });
    expect(screen.getByText('No quests yet.')).toBeInTheDocument();
  });

  it('edits a quest with a new objective when the store is editable', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderInSection(withQuestParam('/campaigns/campaign-blank'), {
      path: '/campaigns/campaign-blank/quests/quest-find-ember-key',
      store: { editable: true, updateItem },
      singlePane: false,
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Add objective' }));
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const count = bundle.objectives.filter(
      (o) => o.questId === 'quest-find-ember-key',
    ).length;
    await user.type(
      screen.getByLabelText(`Objective ${count + 1} title`),
      'New step',
    );
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(updateItem.mock.calls[0][0]).toBe('quest');
    const patch = updateItem.mock.calls[0][2];
    expect(patch.objectives.at(-1)).toMatchObject({
      title: 'New step',
      order: count + 1,
    });
    expect(
      screen.getByRole('button', { name: /Add quest/ }),
    ).toBeInTheDocument();
  });

  it('edits quest priority, resolution, and objective links', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderInSection(withQuestParam('/campaigns/campaign-blank'), {
      path: '/campaigns/campaign-blank/quests/quest-find-ember-key',
      store: { editable: true, updateItem },
      singlePane: false,
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.selectOptions(screen.getByLabelText('Quest priority'), 'low');
    await user.type(screen.getByLabelText('Resolution'), 'All keys gathered.');

    const bundle = getFixtureBundle('ashes-of-veyra')!;
    if (bundle.locations.length > 0) {
      const locCheckbox = screen.getByLabelText(
        `Objective 1 location ${bundle.locations[0].name}`,
      );
      await user.click(locCheckbox);
    }
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(updateItem).toHaveBeenCalledWith(
      'quest',
      'quest-find-ember-key',
      { priority: 'low' },
    );
    expect(updateItem).toHaveBeenCalledWith(
      'quest',
      'quest-find-ember-key',
      { resolution: 'All keys gathered.' },
    );
  });

  it('displays reward items linked to the quest', () => {
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const questWithReward = {
      ...bundle,
      items: [
        {
          id: 'item-ember-blade',
          name: 'Ember Blade',
          questIds: ['quest-find-ember-key'],
          holder: { id: 'npc-kael', kind: 'npc' },
          sessionId: 'session-1',
        },
      ],
    };
    renderInSection(withQuestParam('/demo/ashes-of-veyra'), {
      slug: 'ashes-of-veyra',
      path: '/demo/ashes-of-veyra/quests/quest-find-ember-key',
      store: { bundle: questWithReward },
      singlePane: false,
    });
    const rewardSection = screen.getByRole('region', { name: 'Reward items' });
    expect(within(rewardSection).getByText('Ember Blade')).toBeInTheDocument();
  });

  it('toggles pinning on quests', async () => {
    const togglePin = vi.fn();
    const { user } = renderInSection(withQuestParam('/campaigns/campaign-blank'), {
      path: '/campaigns/campaign-blank/quests/quest-find-ember-key',
      store: { editable: true, togglePin },
      singlePane: false,
    });
    const header = screen
      .getByRole('heading', { level: 2, name: 'Find the Ember Key' })
      .closest('article')!;
    const pinButton = within(header).getByRole('button', { name: 'Pin' });
    await user.click(pinButton);
    expect(togglePin).toHaveBeenCalledWith('quest-find-ember-key');
  });

  it('hides incomplete quest resolution, unresolved clues, and DM-only rewards in Player View (CSA-44)', () => {
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const q = bundle.quests[0];
    const obj = bundle.objectives.find((o) => o.questId === q.id)!;
    const customBundle = {
      ...bundle,
      quests: bundle.quests.map((item) =>
        item.id === q.id
          ? {
              ...item,
              status: 'active' as const,
              resolution: 'Secret ending spoiler',
            }
          : item,
      ),
      objectives: bundle.objectives.map((item) =>
        item.id === obj.id
          ? { ...item, clueIds: ['clue-hidden', 'clue-shown'] }
          : item,
      ),
      clues: [
        {
          id: 'clue-hidden',
          campaignId: bundle.campaign.id,
          title: 'Hidden Cult Ledger',
          meaning: 'Hidden',
          sourceHandoutIds: [],
          relatedQuestIds: [q.id],
          locationIds: [],
          sessionIds: [],
          status: 'unresolved' as const,
        },
        {
          id: 'clue-shown',
          campaignId: bundle.campaign.id,
          title: 'Public Seal',
          meaning: 'Shown',
          sourceHandoutIds: [],
          relatedQuestIds: [q.id],
          locationIds: [],
          sessionIds: [],
          status: 'resolved' as const,
        },
      ],
      items: [
        {
          id: 'item-secret',
          campaignId: bundle.campaign.id,
          name: 'DM Cursed Crown',
          itemType: 'wondrous' as const,
          rarity: 'rare' as const,
          requiresAttunement: false,
          questIds: [q.id],
          holder: { id: 'npc-1', kind: 'npc' as const },
          visibility: 'dm-only' as const,
          discovered: false,
        },
      ],
    };

    renderInSection(
      <PlayerViewProvider initialActive>
        {withQuestParam('/demo/ashes-of-veyra')}
      </PlayerViewProvider>,
      {
        slug: 'ashes-of-veyra',
        path: `/demo/ashes-of-veyra/quests/${q.id}`,
        store: { bundle: customBundle },
        singlePane: false,
      },
    );
    expect(screen.queryByText('Secret ending spoiler')).toBeNull();
    expect(screen.queryByText('DM Cursed Crown')).toBeNull();
    expect(screen.queryByText('Public Seal')).toBeInTheDocument();
  });

  it('edits quest-level factionIds and locationIds in QuestForm (CSA-48)', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const bundle = getFixtureBundle('ashes-of-veyra')!;
    const faction = bundle.factions[0];
    const location = bundle.locations[0];
    const { user } = renderInSection(withQuestParam('/campaigns/campaign-blank'), {
      path: '/campaigns/campaign-blank/quests/quest-find-ember-key',
      store: { editable: true, updateItem },
      singlePane: false,
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByLabelText(`Quest faction ${faction.name}`));
    await user.click(screen.getByLabelText(`Quest location ${location.name}`));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(updateItem).toHaveBeenCalledWith('quest', 'quest-find-ember-key', {
      factionIds: expect.any(Array),
    });
    expect(updateItem).toHaveBeenCalledWith('quest', 'quest-find-ember-key', {
      locationIds: expect.any(Array),
    });
  });
});
