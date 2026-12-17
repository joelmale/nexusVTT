import { describe, expect, it } from 'vitest';

import type {
  SessionPlan as CampaignSessionPlan,
  SessionPlanStep,
} from '@/demo/ashes-of-veyra/types';

import {
  applyConflictResolution,
  mergeSessionPlanDraft,
} from './sessionPlanMerge';

function makeStep(overrides: Partial<SessionPlanStep> = {}): SessionPlanStep {
  return {
    id: 'step-1',
    order: 1,
    kind: 'note',
    track: 'main',
    title: 'Opening beat',
    durationMinutes: 15,
    visibility: 'dm-only',
    body: 'Initial text',
    ...overrides,
  };
}

function makePlan(
  overrides: Partial<CampaignSessionPlan> = {},
): CampaignSessionPlan {
  return {
    version: 1,
    defaultVisibility: 'dm-only',
    revision: 1,
    lastEdited: 'Dec 16, 2026',
    estimatedMinutes: 15,
    readiness: [{ id: 'r1', label: 'Check map', complete: false }],
    dependencies: [],
    steps: [makeStep()],
    notes: [],
    playerFacingSummary: '',
    attachments: [],
    ...overrides,
  };
}

describe('mergeSessionPlanDraft', () => {
  it('keeps a local reorder while incorporating a remote note', () => {
    const base = makePlan({ steps: [makeStep(), makeStep({ id: 'b' })] });
    const local = { ...base, steps: [...base.steps].reverse() };
    const remote = { ...base, notes: ['New clue'] };
    const result = mergeSessionPlanDraft(base, local, remote);
    expect(result.merged.steps.map((step) => step.id)).toEqual(['b', 'step-1']);
    expect(result.merged.notes).toEqual(remote.notes);
  });
  it('merges disjoint scalar fields cleanly (co-DM note + owner player teaser)', () => {
    const base = makePlan();
    const local = makePlan({ playerFacingSummary: 'Teaser from owner' });
    const remote = makePlan({
      revision: 2,
      notes: ['Private note from co-DM'],
    });

    const result = mergeSessionPlanDraft(base, local, remote);

    expect(result.conflicts).toEqual([]);
    expect(result.remoteChangedFields).toContain('notes');
    expect(result.merged.notes).toEqual(['Private note from co-DM']);
    expect(result.merged.playerFacingSummary).toBe('Teaser from owner');
    expect(result.merged.revision).toBe(2);
  });

  it('merges disjoint fields on the same beat by stable step.id', () => {
    const base = makePlan({ steps: [makeStep()] });
    const local = makePlan({
      steps: [makeStep({ durationMinutes: 30 })],
    });
    const remote = makePlan({
      revision: 2,
      steps: [makeStep({ body: 'Updated co-DM run note' })],
    });

    const result = mergeSessionPlanDraft(base, local, remote);

    expect(result.conflicts).toEqual([]);
    expect(result.merged.steps[0]).toMatchObject({
      id: 'step-1',
      durationMinutes: 30,
      body: 'Updated co-DM run note',
    });
    expect(result.merged.estimatedMinutes).toBe(30);
  });

  it('preserves concurrent inserts from both collaborators and honors clean deletes', () => {
    const stepA = makeStep({ id: 'step-a', title: 'Beat A', durationMinutes: 10 });
    const stepB = makeStep({ id: 'step-b', title: 'Beat B', durationMinutes: 20 });
    const stepLocal = makeStep({
      id: 'step-local',
      title: 'Local beat',
      durationMinutes: 25,
    });
    const stepRemote = makeStep({
      id: 'step-remote',
      title: 'Remote beat',
      durationMinutes: 15,
    });

    const base = makePlan({ steps: [stepA, stepB] });
    const local = makePlan({ steps: [stepA, stepLocal] }); // deleted stepB, added stepLocal
    const remote = makePlan({ revision: 2, steps: [stepA, stepB, stepRemote] });

    const result = mergeSessionPlanDraft(base, local, remote);

    expect(result.conflicts).toEqual([]);
    expect(result.merged.steps.map((s) => s.id)).toEqual([
      'step-a',
      'step-local',
      'step-remote',
    ]);
    expect(result.merged.steps.map((s) => s.order)).toEqual([1, 2, 3]);
    expect(result.merged.estimatedMinutes).toBe(50);
  });

  it('flags conflicting edits to the same scalar field or same beat property and resolves via applyConflictResolution', () => {
    const base = makePlan({
      steps: [makeStep({ id: 'step-1', title: 'Original' })],
    });
    const local = makePlan({
      playerFacingSummary: 'Owner teaser',
      steps: [makeStep({ id: 'step-1', title: 'Owner title', durationMinutes: 20 })],
    });
    const remote = makePlan({
      revision: 2,
      notes: ['Remote untouched note kept'],
      playerFacingSummary: 'Co-DM teaser',
      steps: [makeStep({ id: 'step-1', title: 'Co-DM title', durationMinutes: 45 })],
    });

    const result = mergeSessionPlanDraft(base, local, remote);

    expect(result.conflicts.map((c) => c.key)).toEqual([
      'playerFacingSummary',
      'step:step-1',
    ]);
    // Safe default keeps remote until DM decides
    expect(result.merged.playerFacingSummary).toBe('Co-DM teaser');
    expect(result.merged.steps[0]?.title).toBe('Co-DM title');

    // DM chooses to keep local playerFacingSummary, accept remote step:step-1
    const resolved = applyConflictResolution(
      result,
      local,
      remote,
      new Set(['playerFacingSummary']),
    );
    expect(resolved.playerFacingSummary).toBe('Owner teaser');
    expect(resolved.steps[0]?.title).toBe('Co-DM title');
    expect(resolved.notes).toEqual(['Remote untouched note kept']);

    // DM chooses to keep both local conflicts
    const resolvedBoth = applyConflictResolution(
      result,
      local,
      remote,
      new Set(['playerFacingSummary', 'step:step-1']),
    );
    expect(resolvedBoth.steps[0]?.title).toBe('Owner title');
    expect(resolvedBoth.estimatedMinutes).toBe(20);
  });

  it('flags delete-vs-modify beat conflicts in both directions', () => {
    const base = makePlan({
      steps: [
        makeStep({ id: 's1', title: 'Keep me' }),
        makeStep({ id: 's2', title: 'Delete me' }),
      ],
    });
    const local = makePlan({
      steps: [makeStep({ id: 's1', title: 'Local modified' })], // deleted s2
    });
    const remote = makePlan({
      revision: 2,
      steps: [makeStep({ id: 's2', title: 'Remote modified s2' })], // deleted s1
    });

    const result = mergeSessionPlanDraft(base, local, remote);
    expect(result.conflicts.map((c) => c.key).sort()).toEqual([
      'step:s1',
      'step:s2',
    ]);

    const keepLocalDelete = applyConflictResolution(
      result,
      local,
      remote,
      new Set(['step:s1', 'step:s2']),
    );
    expect(keepLocalDelete.steps.map((s) => s.id)).toEqual(['s1']);
    expect(keepLocalDelete.steps[0]?.title).toBe('Local modified');
  });

  it('treats identical changes by both writers as non-conflicting', () => {
    const base = makePlan();
    const local = makePlan({
      playerFacingSummary: 'Same summary',
      notes: ['Same note'],
    });
    const remote = makePlan({
      revision: 2,
      playerFacingSummary: 'Same summary',
      notes: ['Same note'],
    });

    const result = mergeSessionPlanDraft(base, local, remote);
    expect(result.conflicts).toEqual([]);
    expect(result.merged.playerFacingSummary).toBe('Same summary');
    expect(result.merged.notes).toEqual(['Same note']);
  });
});
