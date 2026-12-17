import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { BundleStore, SaveResult } from './bundleStore';
import { DraftRecovery } from './DraftRecovery';
import { AddRow, EditableSection } from './EditableSection';
import { renderInSection } from './testUtils';

const initial = { name: 'Captain Serin', role: 'Harbor Master' };

/** Lets a test replace the saved entity, as a refetch would. */
let refetch: (next: Record<string, unknown>) => void = () => {};

function RefetchableSection() {
  const [saved, setSaved] = useState<Record<string, unknown>>(initial);
  refetch = setSaved;
  return (
    <EditableSection
      id="npc-1"
      initialDraft={saved}
      heading="Captain Serin"
      kind="npc"
      renderForm={(draft, setDraft) => (
        <>
          <label>
            Name
            <input
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
              value={String(draft.name)}
            />
          </label>
          <label>
            Role
            <input
              onChange={(event) =>
                setDraft({ ...draft, role: event.target.value })
              }
              value={String(draft.role)}
            />
          </label>
        </>
      )}
    >
      <p>read view</p>
    </EditableSection>
  );
}

function Section() {
  return (
    <EditableSection
      id="npc-1"
      initialDraft={initial}
      heading="Captain Serin"
      kind="npc"
      renderForm={(draft, setDraft) => (
        <label>
          Name
          <input
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
            value={String(draft.name)}
          />
        </label>
      )}
    >
      <p>read view</p>
    </EditableSection>
  );
}

function editableStore(
  updateItem: BundleStore['updateItem'],
  extra: Partial<BundleStore> = {},
): Partial<BundleStore> {
  return { editable: true, updateItem, ...extra };
}

describe('EditableSection', () => {
  it('recovers a rejected draft after in-app navigation and saves on retry', async () => {
    const drafts = new Map<string, Record<string, unknown>>();
    const updateItem = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'Offline' })
      .mockResolvedValue({ ok: true });
    const renderEntry = () =>
      renderInSection(
        <DraftRecovery.Provider value={drafts}>
          <Section />
        </DraftRecovery.Provider>,
        { store: editableStore(updateItem) },
      );
    const first = renderEntry();
    await first.user.click(screen.getByRole('button', { name: 'Edit' }));
    await first.user.type(screen.getByLabelText('Name'), ' recovered');
    await first.user.tab();
    await screen.findByRole('alert');
    const download = screen.getByRole('link', {
      name: /Download private draft/,
    });
    expect(decodeURIComponent(download.getAttribute('href')!)).toContain(
      'Captain Serin recovered',
    );
    first.unmount();
    const second = renderEntry();
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      'Review your unsaved draft',
    );
    expect(screen.getByLabelText('Name')).toHaveValue(
      'Captain Serin recovered',
    );
    await second.user.click(
      screen.getByRole('button', { name: 'Keep my changes' }),
    );
    await waitFor(() => expect(drafts.size).toBe(0));
    expect(updateItem).toHaveBeenLastCalledWith('npc', 'npc-1', {
      name: 'Captain Serin recovered',
    });
  });
  it('applies field choices independently after a conflict', async () => {
    const updateItem = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, conflict: true })
      .mockResolvedValue({ ok: true });
    const { user } = renderInSection(<RefetchableSection />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const name = screen.getByLabelText('Name');
    const role = screen.getByLabelText('Role');
    await user.type(name, ' Dhal');
    fireEvent.change(role, { target: { value: 'Harbor Master retired' } });
    await user.tab();
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('checkbox', { name: 'Keep saved Name' }));
    await user.click(screen.getByRole('button', { name: 'Apply selection' }));
    expect(updateItem).toHaveBeenLastCalledWith('npc', 'npc-1', {
      role: 'Harbor Master retired',
    });
  });
  it('has no Edit button when the store is read-only', () => {
    renderInSection(<Section />);
    expect(
      screen.getByRole('heading', { name: 'Captain Serin' }),
    ).toBeVisible();
    expect(screen.getByText('read view')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('saves the diff on blur and stays in edit mode', async () => {
    let resolve!: (result: SaveResult) => void;
    const updateItem = vi.fn(
      () => new Promise<SaveResult>((r) => (resolve = r)),
    );
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByLabelText('Name');
    await user.clear(input);
    await user.type(input, 'Serin Dhal');
    expect(updateItem).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await user.tab();

    expect(updateItem).toHaveBeenCalledWith('npc', 'npc-1', {
      name: 'Serin Dhal',
    });
    expect(screen.getByText('Saving…')).toBeInTheDocument();

    resolve({ ok: true });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeVisible();
    expect(screen.queryByText('read view')).toBeNull();
  });

  it('does not call the store when blur has no changes', async () => {
    const updateItem = vi.fn();
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByLabelText('Name'));
    await user.tab();
    expect(updateItem).not.toHaveBeenCalled();
  });

  it('serializes two quick edits into two sequential calls', async () => {
    const resolvers: Array<(result: SaveResult) => void> = [];
    const updateItem = vi.fn(
      () => new Promise<SaveResult>((r) => resolvers.push(r)),
    );
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByLabelText('Name');
    await user.type(input, 'A');
    await user.tab();
    expect(updateItem).toHaveBeenCalledTimes(1);

    await user.click(input);
    await user.type(input, 'B');
    await user.tab();
    // the second save waits for the first
    expect(updateItem).toHaveBeenCalledTimes(1);

    resolvers[0]({ ok: true });
    await waitFor(() => expect(updateItem).toHaveBeenCalledTimes(2));
    expect(updateItem.mock.calls[0][2]).toEqual({ name: 'Captain SerinA' });
    expect(updateItem.mock.calls[1][2]).toEqual({ name: 'Captain SerinAB' });
    resolvers[1]({ ok: true });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('flushes a dirty draft on unmount', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const { user, unmount } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    expect(updateItem).not.toHaveBeenCalled();
    unmount();
    expect(updateItem).toHaveBeenCalledWith('npc', 'npc-1', {
      name: 'Captain Serin!',
    });
  });

  it('Done saves pending edits and exits edit mode', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByText('read view')).toBeVisible());
    expect(updateItem).toHaveBeenCalledTimes(1);
  });

  it('renders the status live region outside the header action bar while editing', async () => {
    let resolve!: (result: SaveResult) => void;
    const updateItem = vi.fn(
      () => new Promise<SaveResult>((r) => (resolve = r)),
    );
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const article = screen.getByRole('article', { name: 'Captain Serin' });
    const status = within(article).getByRole('status');
    const header = article.querySelector('header');
    expect(header).not.toBeNull();
    expect(header?.contains(status)).toBe(false);
    expect(status).toHaveTextContent('');

    const input = screen.getByLabelText('Name');
    await user.type(input, '!');
    expect(status).toHaveTextContent('Unsaved changes');

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(status).toHaveTextContent('Saving…');

    resolve({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible(),
    );
    expect(within(article).queryByRole('status')).toBeNull();
  });

  it('renders headerActions next to Edit', () => {
    renderInSection(
      <EditableSection
        headerActions={<button type="button">Remove</button>}
        id="npc-1"
        initialDraft={initial}
        heading="Captain Serin"
        kind="npc"
        renderForm={() => null}
      >
        <p>read view</p>
      </EditableSection>,
      { store: editableStore(vi.fn()) },
    );
    expect(screen.getByRole('button', { name: 'Remove' })).toBeVisible();
  });

  it('shows a conflict dialog, pauses autosave and Reload latest reloads', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: false, conflict: true });
    const reload = vi.fn().mockResolvedValue(undefined);
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem, { reload }),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.tab();

    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'changed elsewhere',
    );
    expect(screen.queryByText('Saved')).toBeNull();
    // stays in edit mode so the draft is not lost
    expect(screen.getByLabelText('Name')).toBeVisible();

    // further edits do not hit the store while paused
    await user.type(screen.getByLabelText('Name'), '?');
    await user.tab();
    expect(updateItem).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Reload latest' }));
    expect(reload).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByText('read view')).toBeVisible();
  });

  it('compares the rejected fields with the saved version', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: false, conflict: true });
    const { user } = renderInSection(<RefetchableSection />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.tab();

    const dialog = await screen.findByRole('alertdialog');
    // The store refetches on conflict; a co-DM had renamed the NPC.
    act(() => refetch({ ...initial, name: 'Serin the Bold' }));
    const row = within(dialog).getByRole('row', { name: /Name/ });
    expect(row).toHaveTextContent('Serin the Bold');
    expect(row).toHaveTextContent('Captain Serin!');
    expect(within(dialog).queryByRole('row', { name: /Role/ })).toBeNull();
  });

  it('keeps local edits and takes other fields when the entry is refetched', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: true });
    const { user } = renderInSection(<RefetchableSection />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), ' Dhal');

    act(() => refetch({ ...initial, role: 'Dockmaster' }));

    expect(screen.getByLabelText('Role')).toHaveValue('Dockmaster');
    expect(screen.getByLabelText('Name')).toHaveValue('Captain Serin Dhal');
    await user.tab();
    expect(updateItem).toHaveBeenCalledWith('npc', 'npc-1', {
      name: 'Captain Serin Dhal',
    });
  });

  it('Keep my changes re-sends the same patch after a conflict', async () => {
    const updateItem = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, conflict: true })
      .mockResolvedValueOnce({ ok: true });
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.tab();
    await user.click(
      await screen.findByRole('button', { name: 'Keep my changes' }),
    );
    await waitFor(() => expect(updateItem).toHaveBeenCalledTimes(2));
    expect(updateItem.mock.calls[1]).toEqual(updateItem.mock.calls[0]);
    expect(await screen.findByText('Saved')).toBeVisible();
  });

  it('shows an error banner and never "saved" on failure', async () => {
    const updateItem = vi.fn().mockResolvedValue({ ok: false, error: 'boom' });
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.tab();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save: boom',
    );
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('treats a thrown save as an error', async () => {
    const updateItem = vi.fn().mockRejectedValue(new Error('offline'));
    const { user } = renderInSection(<Section />, {
      store: editableStore(updateItem),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '!');
    await user.tab();
    expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  });
});

describe('AddRow', () => {
  const row = (
    <AddRow kind="npc" label="Add NPC" nameField="name" sectionPath="npcs" />
  );

  it('renders nothing for a read-only store', () => {
    renderInSection(row);
    expect(screen.queryByRole('button', { name: /Add NPC/ })).toBeNull();
  });

  it('creates the object and navigates to it', async () => {
    const addItem = vi.fn().mockResolvedValue({ ok: true, id: 'npc-new' });
    const { user } = renderInSection(row, {
      store: { editable: true, addItem },
    });
    await user.click(screen.getByRole('button', { name: '+ Add NPC' }));
    await user.type(screen.getByLabelText('Add NPC name'), 'Bram');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    expect(addItem).toHaveBeenCalledWith('npc', { name: 'Bram' });
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/demo/ashes-of-veyra/npcs/npc-new',
      ),
    );
  });

  it('requires a name and shows server errors', async () => {
    const addItem = vi.fn().mockResolvedValue({ ok: false, error: 'nope' });
    const { user } = renderInSection(row, {
      store: { editable: true, addItem },
    });
    await user.click(screen.getByRole('button', { name: '+ Add NPC' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name');
    expect(addItem).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Add NPC name'), 'Bram');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('nope');
  });

  it('toggles player view preview and hides the edit button', async () => {
    const { user } = renderInSection(<Section />, {
      store: { editable: true },
    });

    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
    const toggleBtn = screen.getByRole('button', {
      name: 'Preview what players see',
    });
    expect(toggleBtn).toBeVisible();

    await user.click(toggleBtn);

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Player view preview notice' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Exit player view preview' }),
    );

    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Player view preview notice' }),
    ).toBeNull();
  });

  it('renders pin button and calls store.togglePin when editable', async () => {
    const togglePin = vi
      .fn()
      .mockResolvedValue({ ok: true, id: 'npc-1', pinned: true });
    const { user } = renderInSection(<Section />, {
      store: { editable: true, togglePin },
      bundle: { pinnedObjectIds: [] },
    });

    const pinBtn = screen.getByRole('button', { name: 'Pin' });
    expect(pinBtn).toBeVisible();
    expect(pinBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(pinBtn);
    expect(togglePin).toHaveBeenCalledWith('npc-1');
  });

  it('renders unpin button when item is already pinned', async () => {
    const togglePin = vi
      .fn()
      .mockResolvedValue({ ok: true, id: 'npc-1', pinned: false });
    const { user } = renderInSection(
      <EditableSection
        id="npc-1"
        initialDraft={initial}
        heading="Captain Serin"
        kind="npc"
        pinned={true}
        renderForm={() => null}
      >
        <p>read view</p>
      </EditableSection>,
      {
        store: { editable: true, togglePin },
      },
    );

    const pinBtn = screen.getByRole('button', { name: 'Unpin' });
    expect(pinBtn).toBeVisible();
    expect(pinBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(pinBtn);
    expect(togglePin).toHaveBeenCalledWith('npc-1');
  });

  it('suppresses its local PlayerViewBanner when bannerHoisted is provided by SectionRoute (CSA-52)', async () => {
    const { PlayerViewProvider } = await import('@/features/player-view/PlayerViewContext');
    renderInSection(
      <PlayerViewProvider bannerHoisted initialActive>
        <Section />
      </PlayerViewProvider>,
      { store: { editable: true } },
    );
    expect(
      screen.queryByRole('region', { name: 'Player view preview notice' }),
    ).toBeNull();
  });
});
