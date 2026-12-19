import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchSrdItems, srdItemFromEntity } from './srd-items-api';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('srdItemFromEntity', () => {
  it('maps a complete catalog entity including cost conversion and attunement', () => {
    const item = srdItemFromEntity({
      id: 'srd-longsword-1',
      ruleset: '2024',
      data: {
        name: ' Sun Blade ',
        category: 'weapon',
        rarity: 'rare',
        attunement: { required: true, requirement: 'by a paladin' },
        cost: { amount: 25, unit: 'pp' },
        weight: 3,
        text: 'Glows brightly.',
      },
    });

    expect(item).toEqual({
      id: 'srd-longsword-1',
      ruleset: '2024',
      name: 'Sun Blade',
      itemType: 'weapon',
      rarity: 'rare',
      requiresAttunement: true,
      attunementNote: 'by a paladin',
      valueGp: 250,
      weightLb: 3,
      description: 'Glows brightly.',
    });
  });

  it('defaults unknown category/rarity and returns undefined for invalid entities', () => {
    expect(srdItemFromEntity(null)).toBeUndefined();
    expect(srdItemFromEntity({ id: 'x', data: {} })).toBeUndefined();
    expect(
      srdItemFromEntity({
        id: 'mystery',
        data: {
          name: 'Odd Relic',
          category: 'unknown',
          rarity: 'mythic',
          cost: { amount: 50, unit: 'sp' },
        },
      }),
    ).toEqual({
      id: 'mystery',
      ruleset: '',
      name: 'Odd Relic',
      itemType: 'other',
      rarity: 'none',
      requiresAttunement: false,
      valueGp: 5,
      description: '',
    });
  });
});

describe('fetchSrdItems', () => {
  it('sorts valid entities alphabetically and skips malformed entries', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          entities: [
            { id: 'b', ruleset: '2024', data: { name: 'Rope' } },
            { id: 'bad', data: {} },
            { id: 'a', ruleset: '2024', data: { name: 'Alchemist Fire' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await fetchSrdItems('2024');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items.map((item) => item.name)).toEqual([
        'Alchemist Fire',
        'Rope',
      ]);
    }
  });

  it('returns ok: false on HTTP error, unexpected payload, and network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('down', { status: 503 }),
    );
    expect(await fetchSrdItems()).toEqual({
      ok: false,
      error: 'Catalog unavailable (503).',
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ wrong: true }), { status: 200 }),
    );
    expect(await fetchSrdItems()).toEqual({
      ok: false,
      error: 'Unexpected catalog response.',
    });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await fetchSrdItems()).toEqual({
      ok: false,
      error: 'offline',
    });
  });
});
