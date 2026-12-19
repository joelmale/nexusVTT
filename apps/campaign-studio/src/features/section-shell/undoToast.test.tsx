import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearUndoToast, showUndoToast } from './undoToast';

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('undoToast', () => {
  afterEach(async () => {
    clearUndoToast();
    vi.useRealTimers();
    await flushMicrotasks();
  });

  it('renders a status toast and dismisses cleanly when Undo succeeds', async () => {
    const onUndo = vi.fn().mockResolvedValue(undefined);
    await act(async () => {
      showUndoToast({ message: 'Removed Harbin.', onUndo });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Removed Harbin.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await flushMicrotasks();

    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows failure text when Undo resolves to an error message', async () => {
    const onUndo = vi.fn().mockResolvedValue('conflict');
    await act(async () => {
      showUndoToast({ message: 'Removed Harbin.', onUndo });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    });
    await flushMicrotasks();

    expect(screen.getByRole('status')).toHaveTextContent(
      'Removed Harbin. Undo failed: conflict',
    );
  });

  it('auto-dismisses after durationMs and supports manual dismiss', async () => {
    vi.useFakeTimers();
    await act(async () => {
      showUndoToast({
        message: 'Removed note.',
        onUndo: vi.fn().mockResolvedValue(undefined),
        durationMs: 2500,
      });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Removed note.');

    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    await flushMicrotasks();

    expect(screen.queryByRole('status')).toBeNull();

    await act(async () => {
      showUndoToast({
        message: 'Removed quest.',
        onUndo: vi.fn().mockResolvedValue(undefined),
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    });
    await flushMicrotasks();

    expect(screen.queryByRole('status')).toBeNull();
  });
});
