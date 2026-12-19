import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ConflictDialog } from './ConflictDialog';

describe('ConflictDialog', () => {
  it('focuses Reload latest on mount and compares differing field values', () => {
    render(
      <ConflictDialog
        latest={{
          title: 'Saved Title',
          notes: '',
          hiddenFlag: true,
          tags: ['city'],
        }}
        mine={{
          title: 'My Title',
          notes: 'Draft notes',
          hiddenFlag: false,
          tags: ['harbor'],
        }}
        onKeepMine={vi.fn()}
        onReload={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(
      screen.getByRole('heading', { name: 'This entry changed elsewhere' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload latest' })).toHaveFocus();
    expect(screen.getByText('(empty)')).toBeVisible();
    expect(screen.getByText('true')).toBeVisible();
    expect(screen.getByText('["city"]')).toBeVisible();
  });

  it('shows recovering draft copy and omits table when mine is empty', () => {
    const onReload = vi.fn();
    render(
      <ConflictDialog
        latest={{}}
        mine={{}}
        onKeepMine={vi.fn()}
        onReload={onReload}
        recovering
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Review your unsaved draft' }),
    ).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reload latest' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('lets the user keep selected saved fields and apply the rest', async () => {
    const user = userEvent.setup();
    const onKeepMine = vi.fn();

    render(
      <ConflictDialog
        latest={{ displayName: 'Veyra', summary: 'Old' }}
        mine={{ displayName: 'Ash Veyra', summary: 'New' }}
        onKeepMine={onKeepMine}
        onReload={vi.fn()}
      />,
    );

    const submit = screen.getByRole('button', { name: 'Keep my changes' });
    const checkbox = screen.getByRole('checkbox', {
      name: 'Keep saved Display name',
    });

    await user.click(checkbox);
    expect(submit).toHaveTextContent('Apply selection');

    // Toggle off and back on to exercise both checkbox branches
    await user.click(checkbox);
    expect(submit).toHaveTextContent('Keep my changes');
    await user.click(checkbox);

    await user.click(submit);
    expect(onKeepMine).toHaveBeenCalledWith({ summary: 'New' });
  });
});
