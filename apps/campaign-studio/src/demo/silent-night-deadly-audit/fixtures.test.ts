import { describe, expect, it } from 'vitest';

import { SRD_MONSTERS } from '@/data/srdMonsters';

import { campaignCatalog } from '../campaign-catalog/catalog';
import {
  inspectSndaFixtureIntegrity,
  silentNightDeadlyAudit,
} from './index';

describe('Silent Night, Deadly Audit fixtures', () => {
  it('keeps every cross-reference and normalized map coordinate valid', () => {
    expect(inspectSndaFixtureIntegrity()).toEqual([]);
  });

  it('is a three-session level 5 holiday arc built for 3-4 players', () => {
    const f = silentNightDeadlyAudit;
    expect(f.campaign.status).toBe('active');
    expect(f.acts).toHaveLength(3);
    expect(f.sessions).toHaveLength(3);
    expect(f.campaign.sessionIds).toEqual(f.sessions.map((s) => s.id));
    expect(f.sessions.map((s) => s.status)).toEqual([
      'planned',
      'planned',
      'draft',
    ]);
    expect(f.sessions.map((s) => s.partyLevel)).toEqual([5, 5, 5]);
    expect(f.campaign.playerCharacters).toHaveLength(4);
    expect(f.campaign.playerCharacters.every((pc) => pc.level === 5)).toBe(
      true,
    );
    expect(f.campaign.currentSessionId).toBe(f.sessions[0].id);
  });

  it('fleshes out every session with a run plan, encounters, and handouts', () => {
    for (const session of silentNightDeadlyAudit.sessions) {
      const plan = session.plan!;
      expect(plan.steps.length, session.title).toBeGreaterThanOrEqual(7);
      expect(
        plan.steps.some((s) => s.kind === 'encounter'),
        session.title,
      ).toBe(true);
      expect(plan.playerFacingSummary.length, session.title).toBeGreaterThan(0);
      expect(session.encounterIds.length, session.title).toBeGreaterThan(0);
      expect(session.handoutIds.length, session.title).toBeGreaterThan(0);
    }
  });

  it('links every creature in every encounter to an existing SRD monster', () => {
    const srdNames = new Set(SRD_MONSTERS.map((m) => m.name.toLowerCase()));
    const unlinked: string[] = [];

    for (const encounter of silentNightDeadlyAudit.encounters) {
      for (const component of encounter.composition) {
        if (component.nonCreature) continue;
        if (!srdNames.has(component.name.toLowerCase())) {
          unlinked.push(`${encounter.id}:${component.name}`);
        }
      }
    }

    expect(unlinked).toEqual([]);
  });

  it('reports object counts that match the fixture records', () => {
    const f = silentNightDeadlyAudit;
    const counts = f.campaign.objectCounts;
    expect(counts.scenes).toBe(f.locations.length);
    expect(counts.encounters).toBe(f.encounters.length);
    expect(counts.npcs).toBe(f.npcs.length);
    expect(counts.lore).toBe(
      f.handouts.filter((h) => h.kind === 'lore').length,
    );
    expect(counts.handouts).toBe(
      f.handouts.filter((h) => h.kind === 'handout').length,
    );
    expect(counts.all).toBe(
      counts.scenes +
        counts.encounters +
        counts.npcs +
        counts.lore +
        counts.handouts +
        f.quests.length +
        f.factions.length +
        f.clues.length,
    );
  });

  it('keeps one map pin per pinned location with valid dimensions', () => {
    const f = silentNightDeadlyAudit;
    expect(f.maps).toHaveLength(1);
    expect(f.maps[0].dimensions).toEqual({ width: 1344, height: 756 });
    expect(f.pins).toHaveLength(9);

    for (const location of f.locations.filter((l) => l.pinId)) {
      const pin = f.pins.find((p) => p.id === location.pinId);
      expect(pin?.locationId, location.id).toBe(location.id);
    }
  });

  it('agrees with the catalog entry', () => {
    const entry = campaignCatalog.find(
      (e) => e.slug === 'silent-night-deadly-audit',
    );
    expect(entry).toBeDefined();
    expect(entry?.campaign.id).toBe(silentNightDeadlyAudit.campaign.id);
    expect(entry?.campaign.name).toBe(silentNightDeadlyAudit.campaign.title);
    expect(entry?.lifecycle).toBe(silentNightDeadlyAudit.campaign.status);
    expect(entry?.selectedSessionId).toBe(
      silentNightDeadlyAudit.campaign.currentSessionId,
    );
    expect(entry?.showcaseSessions).toEqual(silentNightDeadlyAudit.sessions);
  });
});
