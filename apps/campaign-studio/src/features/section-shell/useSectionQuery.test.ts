import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { useSectionQuery } from './useSectionQuery';

function wrapper(initialEntry = '/campaigns/c1/npcs?q=veyra&tab=all') {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      MemoryRouter,
      { initialEntries: [initialEntry] },
      children,
    );
  };
}

describe('useSectionQuery', () => {
  it('reads existing query parameters and returns empty string for absent keys', () => {
    const { result } = renderHook(() => useSectionQuery(), {
      wrapper: wrapper(),
    });

    expect(result.current.get('q')).toBe('veyra');
    expect(result.current.get('tab')).toBe('all');
    expect(result.current.get('missing')).toBe('');
    expect(result.current.search).toBe('q=veyra&tab=all');
  });

  it('sets, removes, and clears query parameters', () => {
    const { result } = renderHook(() => useSectionQuery(), {
      wrapper: wrapper(),
    });

    act(() => {
      result.current.set('status', 'active');
    });
    expect(result.current.get('status')).toBe('active');
    expect(result.current.get('q')).toBe('veyra');

    act(() => {
      result.current.set('tab', undefined);
    });
    expect(result.current.get('tab')).toBe('');

    act(() => {
      result.current.clear();
    });
    expect(result.current.search).toBe('');
  });
});
