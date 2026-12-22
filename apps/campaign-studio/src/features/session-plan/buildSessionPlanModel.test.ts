import { describe, expect, it } from 'vitest';

import { getFixtureBundle } from '@/demo/fixture-registry';
import {
  buildSessionPlanModel,
  findPlannedSession,
} from './buildSessionPlanModel';

const ASHES = getFixtureBundle('ashes-of-veyra')!;

describe('buildSessionPlanModel', () => {
  it('keeps linked player handout contents separate from run-sheet instructions', () => {
    const session = structuredClone(ASHES.sessions[0]);
    const handout = { ...ASHES.handouts[0], body: 'Actual player letter.' };
    session.plan = {
      version: 1,
      revision: 1,
      lastEdited: new Date().toISOString(),
      estimatedMinutes: 5,
      readiness: [],
      dependencies: [],
      notes: [],
      playerFacingSummary: '',
      attachments: [],
      steps: [
        {
          id: 'handout-step',
          order: 1,
          kind: 'handout',
          track: 'main',
          title: handout.title,
          objectId: handout.id,
          durationMinutes: 5,
          visibility: 'shared',
          body: 'DM ONLY: introduce the letter.',
        },
      ],
    };
    const model = buildSessionPlanModel(
      { ...ASHES, sessions: [session], handouts: [handout] },
      session.id,
    );
    expect(model?.steps[0].handoutBody).toBe('Actual player letter.');
    expect(model?.steps[0].body).toBe('DM ONLY: introduce the letter.');
  });
  it('findPlannedSession finds any existing session by id in the bundle', () => {
    const plannedSession = findPlannedSession(ASHES, 'session-12');
    expect(plannedSession).toBeDefined();
    expect(plannedSession?.title).toBe('The Glass Harbor');

    const unknownSession = findPlannedSession(ASHES, 'session-999');
    expect(unknownSession).toBeUndefined();
  });

  it('returns undefined when the session does not exist in the bundle', () => {
    const result = buildSessionPlanModel(ASHES, 'session-nonexistent');
    expect(result).toBeUndefined();
  });

  it('builds a rich view model for a session that has a pre-authored plan', () => {
    const result = buildSessionPlanModel(
      ASHES,
      'session-12',
      '/campaigns/ashes-of-veyra',
    );
    expect(result).toBeDefined();
    expect(result?.title).toContain('The Glass Harbor');
    expect(result?.backHref).toBe('/campaigns/ashes-of-veyra/sessions');
    expect(result?.breadcrumb).toContain('Session 12');
    expect(result?.steps.length).toBeGreaterThan(0);
    expect(result?.checklist.length).toBeGreaterThan(0);
    expect(result?.dependencies.length).toBeGreaterThan(0);
    expect(result?.durationLabel).toContain('hours');
  });

  it('generates a baseline fallback plan for a session that has no pre-authored plan', () => {
    // Session 11 in Ashes of Veyra is a chronicle session without an authored plan
    const planlessSession = ASHES.sessions.find((s) => s.id === 'session-11');
    expect(planlessSession).toBeDefined();
    expect(planlessSession?.plan).toBeUndefined();

    const result = buildSessionPlanModel(ASHES, 'session-11');
    expect(result).toBeDefined();
    expect(result?.title).toContain('Session 11');
    // Verify fallback synthesized narrative spine steps
    expect(result?.steps.length).toBeGreaterThanOrEqual(4);
    expect(result?.steps[0]?.command).toBe('Opening recap');
    expect(result?.steps[result.steps.length - 1]?.command).toBe(
      'Closing beat',
    );
    expect(result?.checklist.length).toBeGreaterThan(0);
    expect(result?.dateLabel).toBeDefined();
  });

  it('resolves a campaign-map ID stored in sceneTemplateId into mapId and clears sceneTemplateId', () => {
    const map = ASHES.maps[0]!;
    const session = structuredClone(ASHES.sessions[0]!);
    session.plan = {
      version: 1,
      revision: 1,
      lastEdited: new Date().toISOString(),
      estimatedMinutes: 15,
      readiness: [],
      dependencies: [],
      notes: [],
      playerFacingSummary: '',
      attachments: [],
      steps: [
        {
          id: 'map-step',
          order: 1,
          kind: 'scene',
          track: 'main',
          title: map.title,
          objectId: map.id,
          sceneTemplateId: map.id,
          durationMinutes: 15,
          visibility: 'shared',
          body: 'Open the map.',
        },
      ],
    };

    const model = buildSessionPlanModel(
      { ...ASHES, sessions: [session] },
      session.id,
    );

    expect(model?.steps[0]?.mapId).toBe(map.id);
    expect(model?.steps[0]?.sceneTemplateId).toBeUndefined();
    expect(model?.steps[0]?.mapSettings).toEqual({
      grid: map.grid,
      lighting: map.lighting,
      fogPreset: map.fogPreset,
    });
  });
});
