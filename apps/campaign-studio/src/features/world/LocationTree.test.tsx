import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { CampaignLocation } from '@/demo/fixture-registry';

import { LocationResults, LocationTree } from './LocationTree';
import type { LocationRow } from './worldModels';

function makeLocation(
  overrides: Partial<CampaignLocation> & { id: string; name: string },
): CampaignLocation {
  return {
    campaignId: 'c1',
    type: 'city',
    shortDescription: '',
    description: [],
    tags: [],
    npcIds: [],
    encounterIds: [],
    questIds: [],
    factionIds: [],
    clueIds: [],
    handoutIds: [],
    ...overrides,
  };
}

function makeRows(): LocationRow[] {
  return [
    {
      location: makeLocation({
        id: 'region-1',
        name: 'Ashlands',
        type: 'region',
        npcIds: ['n1'],
        encounterIds: ['e1', 'e2'],
      }),
      level: 1,
      position: 1,
      siblings: 2,
      hasChildren: true,
      expanded: true,
    },
    {
      location: makeLocation({
        id: 'city-1',
        name: 'Veyra',
        type: 'city',
        parentLocationId: 'region-1',
      }),
      parentId: 'region-1',
      level: 2,
      position: 1,
      siblings: 1,
      hasChildren: false,
      expanded: false,
    },
    {
      location: makeLocation({
        id: 'ruin-1',
        name: 'Old Spire',
        type: 'ruin',
      }),
      level: 1,
      position: 2,
      siblings: 2,
      hasChildren: true,
      expanded: false,
    },
  ];
}

function renderTree(
  rows = makeRows(),
  onToggle = vi.fn(),
  selectedId = 'region-1',
) {
  return {
    onToggle,
    ...render(
      <MemoryRouter initialEntries={['/campaigns/c1/world?q=ash']}>
        <Routes>
          <Route
            element={
              <LocationTree
                hrefFor={(id) => `/campaigns/c1/world/${id}`}
                nextSessionIds={new Set(['city-1'])}
                onToggle={onToggle}
                rows={rows}
                selectedId={selectedId}
              />
            }
            path="/campaigns/c1/world/*"
          />
          <Route
            element={<p data-testid="dest">navigated</p>}
            path="/campaigns/c1/world/:id"
          />
        </Routes>
      </MemoryRouter>,
    ),
  };
}

describe('LocationTree', () => {
  it('renders tree items, metadata counts, and next session badge', () => {
    renderTree();

    expect(screen.getByRole('tree', { name: 'Location tree' })).toBeVisible();
    const items = screen.getAllByRole('treeitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAttribute('aria-expanded', 'true');
    expect(items[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('1 NPC')).toBeVisible();
    expect(screen.getByText('2 encounters')).toBeVisible();
    expect(screen.getByText('Next session')).toBeVisible();
  });

  it('toggles expansion via chevron click and ArrowLeft/ArrowRight keys', () => {
    const { onToggle } = renderTree();
    fireEvent.click(screen.getByTestId('toggle-region-1'));
    expect(onToggle).toHaveBeenCalledWith('region-1', false);

    const items = screen.getAllByRole('treeitem');
    items[0]!.focus();
    fireEvent.keyDown(items[0]!, { key: 'ArrowLeft' });
    expect(onToggle).toHaveBeenLastCalledWith('region-1', false);

    fireEvent.keyDown(items[2]!, { key: 'ArrowRight' });
    expect(onToggle).toHaveBeenLastCalledWith('ruin-1', true);
  });

  it('supports ArrowDown, ArrowUp, Home, End, and Enter navigation', () => {
    renderTree();
    const items = screen.getAllByRole('treeitem');
    items[0]!.focus();

    fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();

    fireEvent.keyDown(items[1]!, { key: 'ArrowLeft' });
    expect(items[0]).toHaveFocus();

    fireEvent.keyDown(items[0]!, { key: 'ArrowRight' });
    expect(items[1]).toHaveFocus();

    fireEvent.keyDown(items[1]!, { key: 'End' });
    expect(items[2]).toHaveFocus();

    fireEvent.keyDown(items[2]!, { key: 'Home' });
    expect(items[0]).toHaveFocus();

    fireEvent.keyDown(items[0]!, { key: 'ArrowUp' });
    expect(items[0]).toHaveFocus();

    fireEvent.keyDown(items[1]!, { key: 'Enter' });
    expect(screen.getByTestId('dest')).toBeVisible();
  });
});

describe('LocationResults', () => {
  it('renders flat search results with breadcrumbs', () => {
    const rows = makeRows();
    render(
      <MemoryRouter initialEntries={['/campaigns/c1/world?q=veyra']}>
        <LocationResults
          entries={[{ row: rows[1]!, breadcrumb: ['Ashlands'] }]}
          hrefFor={(id) => `/campaigns/c1/world/${id}`}
          nextSessionIds={new Set(['city-1'])}
          selectedId="city-1"
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('navigation', { name: 'Location results' }),
    ).toBeVisible();
    expect(screen.getByText('Ashlands')).toBeVisible();
    expect(screen.getByRole('link', { name: /Veyra/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
