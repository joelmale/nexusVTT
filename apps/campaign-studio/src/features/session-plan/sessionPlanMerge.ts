import type {
  SessionPlan as CampaignSessionPlan,
  SessionPlanStep,
} from '@/demo/ashes-of-veyra/types';

export interface SessionPlanConflict {
  key: string;
  label: string;
  baseValue: unknown;
  localValue: unknown;
  remoteValue: unknown;
  stepId?: string;
}

export interface SessionPlanMergeResult {
  merged: CampaignSessionPlan;
  conflicts: SessionPlanConflict[];
  remoteChangedFields: string[];
}

function stableNormalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = stableNormalize(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

function sameValue(a: unknown, b: unknown): boolean {
  return (
    JSON.stringify(stableNormalize(a)) === JSON.stringify(stableNormalize(b))
  );
}

const SCALAR_FIELDS: Array<{
  key:
    | 'playerFacingSummary'
    | 'defaultVisibility'
    | 'notes'
    | 'readiness'
    | 'attachments'
    | 'dependencies';
  label: string;
}> = [
  { key: 'playerFacingSummary', label: 'Player facing summary' },
  { key: 'defaultVisibility', label: 'Default visibility' },
  { key: 'notes', label: 'Session notes' },
  { key: 'readiness', label: 'Readiness checklist' },
  { key: 'attachments', label: 'Attachments' },
  { key: 'dependencies', label: 'Dependencies' },
];

const STEP_COMPARE_KEYS: Array<
  keyof Pick<
    SessionPlanStep,
    | 'title'
    | 'kind'
    | 'track'
    | 'durationMinutes'
    | 'visibility'
    | 'body'
    | 'objectId'
    | 'sceneTemplateId'
    | 'mapId'
  >
> = [
  'title',
  'kind',
  'track',
  'durationMinutes',
  'visibility',
  'body',
  'objectId',
  'sceneTemplateId',
  'mapId',
];

function sameStep(
  a: SessionPlanStep | undefined,
  b: SessionPlanStep | undefined,
): boolean {
  if (!a || !b) return a === b;
  return STEP_COMPARE_KEYS.every((key) => sameValue(a[key], b[key]));
}

function mergeStepFields(
  base: SessionPlanStep,
  local: SessionPlanStep,
  remote: SessionPlanStep,
): { step: SessionPlanStep; conflicted: boolean } {
  const merged: SessionPlanStep = { ...structuredClone(remote) };
  let conflicted = false;

  for (const key of STEP_COMPARE_KEYS) {
    const baseVal = base[key];
    const localVal = local[key];
    const remoteVal = remote[key];

    if (sameValue(localVal, baseVal)) {
      continue;
    }
    if (sameValue(remoteVal, baseVal) || sameValue(localVal, remoteVal)) {
      (merged as unknown as Record<string, unknown>)[key] =
        structuredClone(localVal);
      continue;
    }
    conflicted = true;
  }

  return { step: merged, conflicted };
}

function mergeSteps(
  baseSteps: SessionPlanStep[],
  localSteps: SessionPlanStep[],
  remoteSteps: SessionPlanStep[],
  conflicts: SessionPlanConflict[],
  remoteChangedFields: string[],
): SessionPlanStep[] {
  const baseById = new Map(baseSteps.map((s) => [s.id, s]));
  const localById = new Map(localSteps.map((s) => [s.id, s]));
  const remoteById = new Map(remoteSteps.map((s) => [s.id, s]));

  const survivingRemote: SessionPlanStep[] = [];
  const handled = new Set<string>();

  for (const remoteStep of remoteSteps) {
    handled.add(remoteStep.id);
    const baseStep = baseById.get(remoteStep.id);
    const localStep = localById.get(remoteStep.id);

    if (!baseStep) {
      // Remote-added step (or identically added by both)
      if (!localStep || sameStep(localStep, remoteStep)) {
        remoteChangedFields.push(`step:${remoteStep.id}`);
        survivingRemote.push(structuredClone(remoteStep));
      } else {
        conflicts.push({
          key: `step:${remoteStep.id}`,
          label: `Beat: ${remoteStep.title}`,
          baseValue: undefined,
          localValue: structuredClone(localStep),
          remoteValue: structuredClone(remoteStep),
          stepId: remoteStep.id,
        });
        survivingRemote.push(structuredClone(remoteStep));
      }
      continue;
    }

    if (!localStep) {
      // Deleted locally
      if (sameStep(remoteStep, baseStep)) {
        // Remote untouched -> honor local delete
        continue;
      }
      // Deleted locally AND modified remotely -> conflict (default remote safe)
      conflicts.push({
        key: `step:${remoteStep.id}`,
        label: `Beat: ${remoteStep.title}`,
        baseValue: structuredClone(baseStep),
        localValue: '(deleted)',
        remoteValue: structuredClone(remoteStep),
        stepId: remoteStep.id,
      });
      survivingRemote.push(structuredClone(remoteStep));
      continue;
    }

    // Present in base, local, and remote
    const { step: mergedStep, conflicted } = mergeStepFields(
      baseStep,
      localStep,
      remoteStep,
    );
    if (!sameStep(remoteStep, baseStep)) {
      remoteChangedFields.push(`step:${remoteStep.id}`);
    }
    if (conflicted) {
      conflicts.push({
        key: `step:${remoteStep.id}`,
        label: `Beat: ${localStep.title || remoteStep.title}`,
        baseValue: structuredClone(baseStep),
        localValue: structuredClone(localStep),
        remoteValue: structuredClone(remoteStep),
        stepId: remoteStep.id,
      });
      survivingRemote.push(structuredClone(remoteStep));
    } else {
      survivingRemote.push(mergedStep);
    }
  }

  // Handle steps deleted remotely that still exist locally
  for (const baseStep of baseSteps) {
    if (handled.has(baseStep.id)) continue;
    const localStep = localById.get(baseStep.id);
    if (!localStep) {
      // Both deleted cleanly
      handled.add(baseStep.id);
      continue;
    }
    handled.add(baseStep.id);
    remoteChangedFields.push(`step:${baseStep.id}`);
    if (sameStep(localStep, baseStep)) {
      // Local untouched -> honor remote delete
      continue;
    }
    // Deleted remotely AND modified locally -> conflict (default omitted/remote)
    conflicts.push({
      key: `step:${baseStep.id}`,
      label: `Beat: ${localStep.title}`,
      baseValue: structuredClone(baseStep),
      localValue: structuredClone(localStep),
      remoteValue: '(deleted)',
      stepId: baseStep.id,
    });
  }

  // Interleave locally-added steps near their local predecessor
  const result = [...survivingRemote];
  for (let i = 0; i < localSteps.length; i += 1) {
    const localStep = localSteps[i]!;
    if (handled.has(localStep.id) || baseById.has(localStep.id) || remoteById.has(localStep.id)) {
      continue;
    }
    const prevId = i > 0 ? localSteps[i - 1]!.id : undefined;
    const anchorIndex = prevId ? result.findIndex((s) => s.id === prevId) : -1;
    const insertIndex = anchorIndex + 1;
    result.splice(insertIndex, 0, structuredClone(localStep));
  }

  const common = baseSteps.map((step) => step.id)
    .filter((id) => localById.has(id) && remoteById.has(id));
  const commonIds = new Set(common);
  const localOrder = localSteps.map((step) => step.id).filter((id) => commonIds.has(id));
  const remoteOrder = remoteSteps.map((step) => step.id).filter((id) => commonIds.has(id));
  if (!sameValue(common, remoteOrder)) remoteChangedFields.push('order');
  if (!sameValue(common, localOrder) && !sameValue(localOrder, remoteOrder)) {
    if (sameValue(common, remoteOrder)) {
      reorderSurvivingSteps(result, localSteps);
    } else {
      conflicts.push({ key: 'order', label: 'Beat order', baseValue: common,
        localValue: localOrder, remoteValue: remoteOrder });
    }
  }
  return result.map((step, index) => ({
    ...step,
    order: index + 1,
  }));
}

function reorderSurvivingSteps(steps: SessionPlanStep[], ordered: SessionPlanStep[]) {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const replacements = ordered.flatMap(({ id }) => byId.get(id) ?? []);
  const ids = new Set(replacements.map((step) => step.id));
  let index = 0;
  steps.forEach((step, slot) => {
    if (ids.has(step.id)) steps[slot] = replacements[index++]!;
  });
}

/**
 * Three-way merges a SessionPlan draft against its original loaded base snapshot
 * and the latest authoritative remote revision. Disjoint edits merge cleanly;
 * overlapping edits to the same scalar/list field or beat property surface as conflicts.
 */
export function mergeSessionPlanDraft(
  base: CampaignSessionPlan,
  local: CampaignSessionPlan,
  remote: CampaignSessionPlan,
): SessionPlanMergeResult {
  const conflicts: SessionPlanConflict[] = [];
  const remoteChangedFields: string[] = [];

  const merged: CampaignSessionPlan = {
    ...structuredClone(remote),
    revision: Math.max(remote.revision, local.revision),
    lastEdited: local.lastEdited || remote.lastEdited,
  };

  for (const { key, label } of SCALAR_FIELDS) {
    const baseVal = base[key];
    const localVal = local[key];
    const remoteVal = remote[key];

    if (!sameValue(remoteVal, baseVal)) {
      remoteChangedFields.push(key);
    }

    if (sameValue(localVal, baseVal)) {
      (merged as unknown as Record<string, unknown>)[key] =
        structuredClone(remoteVal);
      continue;
    }
    if (sameValue(remoteVal, baseVal) || sameValue(localVal, remoteVal)) {
      (merged as unknown as Record<string, unknown>)[key] =
        structuredClone(localVal);
      continue;
    }

    (merged as unknown as Record<string, unknown>)[key] =
      structuredClone(remoteVal);
    conflicts.push({
      key,
      label,
      baseValue: structuredClone(baseVal),
      localValue: structuredClone(localVal),
      remoteValue: structuredClone(remoteVal),
    });
  }

  const mergedSteps = mergeSteps(
    base.steps,
    local.steps,
    remote.steps,
    conflicts,
    remoteChangedFields,
  );
  merged.steps = mergedSteps;
  merged.estimatedMinutes = mergedSteps.reduce(
    (sum, step) => sum + step.durationMinutes,
    0,
  );

  return {
    merged,
    conflicts,
    remoteChangedFields: [...new Set(remoteChangedFields)],
  };
}

/**
 * Applies explicit per-field / per-beat user decisions on top of an existing
 * 3-way merge result without discarding auto-merged unrelated edits.
 */
export function applyConflictResolution(
  baseMerge: SessionPlanMergeResult,
  local: CampaignSessionPlan,
  remote: CampaignSessionPlan,
  keepMineKeys: ReadonlySet<string>,
): CampaignSessionPlan {
  const next = structuredClone(baseMerge.merged);

  for (const conflict of baseMerge.conflicts) {
    if (!keepMineKeys.has(conflict.key)) continue;

    if (conflict.key === 'order') {
      reorderSurvivingSteps(next.steps, local.steps);
      next.steps.forEach((step, index) => { step.order = index + 1; });
    } else if (conflict.stepId) {
      const localStep = local.steps.find((s) => s.id === conflict.stepId);
      const filtered = next.steps.filter((s) => s.id !== conflict.stepId);
      if (localStep) {
        const localIdx = local.steps.findIndex((s) => s.id === conflict.stepId);
        const prevId = localIdx > 0 ? local.steps[localIdx - 1]!.id : undefined;
        const anchorIdx = prevId
          ? filtered.findIndex((s) => s.id === prevId)
          : -1;
        const insertAt = anchorIdx + 1;
        filtered.splice(insertAt, 0, structuredClone(localStep));
      }
      next.steps = filtered.map((s, idx) => ({ ...s, order: idx + 1 }));
    } else {
      const key = conflict.key as keyof CampaignSessionPlan;
      (next as unknown as Record<string, unknown>)[key] = structuredClone(
        local[key] ?? remote[key],
      );
    }
  }

  next.estimatedMinutes = next.steps.reduce(
    (sum, step) => sum + step.durationMinutes,
    0,
  );
  next.revision = Math.max(remote.revision, local.revision);
  return next;
}
