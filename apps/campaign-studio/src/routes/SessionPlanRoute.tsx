import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useCapabilityNotice } from '@/features/capability-notice';
import { resolveMapImage } from '@/features/map-preparation/buildMapPreparationModel';
import { ConflictDialog } from '@/features/section-shell/ConflictDialog';
import type { Draft } from '@/features/section-shell/draftUtils';
import { SessionPlan } from '@/features/session-plan/SessionPlan';
import {
  buildSessionPlanModel,
  resolveEncounterMonsters,
} from '@/features/session-plan/buildSessionPlanModel';
import {
  applyConflictResolution,
  mergeSessionPlanDraft,
  type SessionPlanMergeResult,
} from '@/features/session-plan/sessionPlanMerge';
import { toCommandSelectValue } from '@/features/session-plan/stepCommand';
import type {
  SessionPlanViewModel,
  SessionStepViewModel,
} from '@/features/session-plan/sessionPlanModels';
import type {
  SessionPlan as CampaignSessionPlan,
  SessionPlanStep,
} from '@/demo/ashes-of-veyra/types';
import type { BundleStore } from '@/features/section-shell/bundleStore';
import { EmptyState } from '@/features/section-shell/EmptyState';
import { SectionRoute } from '@/features/section-shell/SectionRoute';
import { useSectionBundle } from '@/features/section-shell/SectionContext';
import {
  activateSessionPlan,
  fetchSessionPlanStatus,
  publishSessionPlan,
  PublishValidationError,
  type PublishSessionPlanInput,
} from '@/services/campaign-prep-api';

interface SessionPlanContentProps {
  basePath: string;
  campaignId: string;
  sessionId: string;
  model: SessionPlanViewModel;
  /** Only bundles with publishing enabled call the prep API. */
  canPublish: boolean;
  store?: BundleStore;
  bundle?: import('@/demo/fixture-registry').CampaignFixtureBundle;
  session?: import('@/demo/fixture-registry').CampaignSession;
}

function buildPlanPatchFromSteps(
  steps: SessionStepViewModel[],
  existingPlan?: CampaignSessionPlan,
): CampaignSessionPlan {
  const stepKinds: Record<string, SessionPlanStep['kind']> = {
    'Opening recap': 'recap',
    'Activate scene': 'scene',
    'Open note': 'note',
    'Deploy encounter': 'encounter',
    'Share handout': 'handout',
    'Decision point': 'choice',
    'Closing beat': 'closing',
    Reminder: 'reminder',
    reminder: 'reminder',
    'open-scene': 'scene',
    'activate-scene': 'scene',
    'deploy-encounter': 'encounter',
    'share-handout': 'handout',
    'reveal-entry': 'note',
    'open-entry': 'note',
  };

  const planSteps: SessionPlanStep[] = steps.map((s, idx) => ({
    id: s.id,
    order: idx + 1,
    kind: stepKinds[s.command] ?? 'note',
    track: s.track,
    title: s.title,
    durationMinutes: s.durationMinutes,
    visibility: s.visibility,
    body: s.body,
    objectId: s.objectId || s.encounterId,
    sceneTemplateId: s.sceneTemplateId,
    mapId: s.mapId,
  }));

  const estimatedMinutes = planSteps.reduce(
    (acc, s) => acc + s.durationMinutes,
    0,
  );

  return {
    revision: (existingPlan?.revision ?? 0) + 1,
    lastEdited: new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    estimatedMinutes,
    readiness: existingPlan?.readiness ?? [],
    dependencies: existingPlan?.dependencies ?? [],
    steps: planSteps,
    notes: existingPlan?.notes ?? [],
    playerFacingSummary: existingPlan?.playerFacingSummary ?? '',
    attachments: existingPlan?.attachments ?? [],
    defaultVisibility: existingPlan?.defaultVisibility ?? 'dm-only',
  };
}

function SessionPlanContent({
  basePath,
  campaignId,
  sessionId,
  model,
  canPublish,
  store,
  bundle,
  session,
}: SessionPlanContentProps) {
  const { notifyCapability } = useCapabilityNotice();
  const canActivate = canPublish && bundle?.campaignRole !== 'co-dm';
  const [persistedRevision, setPersistedRevision] = useState<number>();
  const [publishState, setPublishState] = useState<
    'idle' | 'publishing' | 'published' | 'error'
  >('idle');
  const [publishMessage, setPublishMessage] = useState<string>();
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const initialDraft =
    model.authoring ?? buildPlanPatchFromSteps(model.steps);
  const draftRef = useRef<CampaignSessionPlan>(structuredClone(initialDraft));
  const baseDraftRef = useRef<CampaignSessionPlan>(
    structuredClone(initialDraft),
  );
  const baseRevisionsRef = useRef(store?.getSessionRevisions?.(sessionId));
  const [overrideDraft, setOverrideDraft] = useState<CampaignSessionPlan>();
  const [syncVersion, setSyncVersion] = useState(0);
  const [invalidStepId, setInvalidStepId] = useState<string>();
  const [pendingConflict, setPendingConflict] = useState<{
    merge: SessionPlanMergeResult;
    local: CampaignSessionPlan;
    remote: CampaignSessionPlan;
    remoteRevisions: {
      sessionRevision?: number;
      planRevision?: number;
      planId?: string;
    };
  } | null>(null);
  const editRevision = useRef(0);
  const [planId, setPlanId] = useState(model.planId);
  const activationRequest = useRef<string | undefined>(undefined);
  const [activateState, setActivateState] = useState<
    'idle' | 'activating' | 'activated' | 'error'
  >('idle');
  const [activeActivationId, setActiveActivationId] = useState<string>();
  const [pinnedRevision, setPinnedRevision] = useState<number>();
  const [latestPublishedRevision, setLatestPublishedRevision] = useState<number>();
  const [pendingRestartSteps, setPendingRestartSteps] = useState<
    SessionStepViewModel[] | null
  >(null);
  const navigate = useNavigate();

  const activeModel = useMemo(() => {
    let resolved = model;
    if (overrideDraft && bundle) {
      const patchedBundle = {
        ...bundle,
        sessions: bundle.sessions.map((item) =>
          item.id === sessionId ? { ...item, plan: overrideDraft } : item,
        ),
      };
      resolved =
        buildSessionPlanModel(patchedBundle, sessionId, basePath) ?? model;
    }
    if (persistedRevision === undefined) return resolved;
    return {
      ...resolved,
      revision: persistedRevision,
    };
  }, [model, overrideDraft, bundle, sessionId, basePath, persistedRevision]);

  // Reconcile remote collaborator changes loaded by focus refresh or reload()
  useEffect(() => {
    if (!store?.editable || !session?.plan || isSaving) return;
    const latestRevisions = store.getSessionRevisions?.(sessionId);
    if (
      baseRevisionsRef.current?.sessionRevision === undefined &&
      latestRevisions?.sessionRevision !== undefined
    ) {
      baseRevisionsRef.current = latestRevisions;
    }
    const check = mergeSessionPlanDraft(
      baseDraftRef.current,
      baseDraftRef.current,
      session.plan,
    );
    if (check.remoteChangedFields.length === 0) return;

    if (!isDirty) {
      baseDraftRef.current = structuredClone(session.plan);
      draftRef.current = structuredClone(session.plan);
      baseRevisionsRef.current = latestRevisions;
      setOverrideDraft(undefined);
      setSyncVersion((v) => v + 1);
      return;
    }

    const merge = mergeSessionPlanDraft(
      baseDraftRef.current,
      draftRef.current,
      session.plan,
    );
    if (merge.conflicts.length === 0) {
      baseDraftRef.current = structuredClone(session.plan);
      baseRevisionsRef.current = latestRevisions;
      draftRef.current = structuredClone(merge.merged);
      setOverrideDraft(structuredClone(merge.merged));
      setSyncVersion((v) => v + 1);
      setPublishMessage('Merged updates from another editor. Save when ready.');
    }
  }, [session?.plan, sessionId, store, isDirty, isSaving]);

  useEffect(() => {
    if (!canPublish) return;
    let mounted = true;
    async function hydrate() {
      try {
        const status = await fetchSessionPlanStatus({
          campaignId,
          planTitle: model.title,
          ...(store?.editable && model.sessionId
            ? { sessionId: model.sessionId, planId: model.planId }
            : {}),
        });
        if (!mounted) return;
        if (editRevision.current > 0) return;
        setPlanId(status.planId);
        if (typeof status.latestPublishedRevision === 'number') {
          setLatestPublishedRevision(status.latestPublishedRevision);
        }
        if (status.published && status.revision) {
          setPersistedRevision(status.revision);
          setPublishState('published');
          setIsDirty(false);
          setPublishMessage(
            `Published revision ${status.revision} is ready in Nexus VTT.`,
          );
          if (status.isActivated) {
            setActivateState('activated');
            setActiveActivationId(status.activeActivationId);
            setPinnedRevision(status.pinnedRevision ?? status.revision);
          }
        } else if (status.isActivated) {
          setActivateState('activated');
          setActiveActivationId(status.activeActivationId);
          setPinnedRevision(status.pinnedRevision);
        }
      } catch {
        // Unauthenticated or offline: keep initial draft state without blocking the UI
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [
    campaignId,
    canPublish,
    model.campaignTitle,
    model.title,
    model.planId,
    model.sessionId,
    store?.editable,
  ]);

  function createPublishInput(
    steps: SessionStepViewModel[],
    sourceBundle = bundle,
  ): PublishSessionPlanInput {
    return {
      campaignId,
      planId,
      ...(store?.editable ? { sessionId: model.sessionId } : {}),
      authoring: draftRef.current,
      campaignDescription: activeModel.campaignDescription,
      campaignTitle: activeModel.campaignTitle,
      planTitle: activeModel.title,
      revision: activeModel.revision,
      sceneMapPath: activeModel.sceneMapPath,
      steps: steps.map((step) => {
        const command = toCommandSelectValue(step.command);
        if (command === 'deploy-encounter') {
          const encounterId = step.encounterId || step.objectId;
          const encounterMonsters = step.encounterMonsters?.length
            ? step.encounterMonsters
            : sourceBundle
              ? resolveEncounterMonsters(sourceBundle, encounterId)
              : [];
          return {
            ...step,
            ...(encounterId ? { encounterId } : {}),
            ...(encounterMonsters.length > 0 ? { encounterMonsters } : {}),
          };
        }
        if (command === 'open-scene') {
          const isSceneTemplate = (id?: string) =>
            Boolean(
              id && sourceBundle?.sceneTemplates.some((item) => item.id === id),
            );
          const candidateMapId =
            step.mapId || step.objectId || step.sceneTemplateId;
          const linkedMap =
            candidateMapId && !isSceneTemplate(candidateMapId)
              ? sourceBundle?.maps.find((item) => item.id === candidateMapId)
              : undefined;
          const stripCollidingSceneTemplate =
            Boolean(
              step.sceneTemplateId &&
                !isSceneTemplate(step.sceneTemplateId) &&
                sourceBundle?.maps.some(
                  (item) => item.id === step.sceneTemplateId,
                ),
            );
          if (step.mapAssetId || step.mapImagePath) {
            return stripCollidingSceneTemplate
              ? { ...step, sceneTemplateId: undefined }
              : step;
          }
          if (!linkedMap) {
            return stripCollidingSceneTemplate
              ? { ...step, sceneTemplateId: undefined }
              : step;
          }
          return {
            ...step,
            sceneTemplateId:
              step.sceneTemplateId === linkedMap.id
                ? undefined
                : step.sceneTemplateId,
            mapId: linkedMap.id,
            mapSettings: {
              grid: linkedMap.grid,
              lighting: linkedMap.lighting,
              fogPreset: linkedMap.fogPreset,
            },
            mapAssetId: linkedMap.imageAssetRef?.assetId,
            mapImagePath: resolveMapImage(linkedMap),
          };
        }
        if (command !== 'share-handout') return step;
        const source = sourceBundle?.handouts.find(
          (item) => item.id === step.objectId,
        );
        if (
          !source ||
          source.visibility !== 'shared' ||
          (source.audience && source.audience !== 'all')
        ) {
          throw new PublishValidationError(
            'Replace the private or missing handout with a public handout before sharing.',
            step.id,
          );
        }
        return {
          ...step,
          title: source.title,
          handoutBody: source.body ?? source.content.join('\n\n'),
        };
      }),
    };
  }

  async function publishPlan(steps: SessionStepViewModel[]) {
    const publishingEdit = editRevision.current;
    setInvalidStepId(undefined);
    setPublishState('publishing');
    setPublishMessage(
      'Saving the campaign objects and validating dependencies.',
    );
    try {
      const observed = store?.editable ? await saveDraft() : undefined;
      const savedBundle = store?.getLatestBundle?.();
      const savedModel = savedBundle &&
        buildSessionPlanModel(savedBundle, sessionId, basePath);
      if (observed && editRevision.current !== publishingEdit) {
        throw new Error('Your draft changed during save. Review it and publish again.');
      }
      if (observed && savedModel && observed.revision !== savedModel.revision) {
        throw new Error('The saved plan changed. Review the latest version before publishing.');
      }
      const result = await publishSessionPlan({
        ...createPublishInput(savedModel?.steps ?? steps, savedBundle ?? bundle),
        ...(savedModel?.authoring ? { authoring: savedModel.authoring } : {}),
        ...(observed
          ? { planId: observed.planId, revision: observed.revision! }
          : {}),
      });
      const unchanged = editRevision.current === publishingEdit;
      setPublishState(unchanged ? 'published' : 'idle');
      setIsDirty(!unchanged);
      setPersistedRevision(result.plan.revision);
      setLatestPublishedRevision(result.plan.revision);
      setPlanId(result.plan.id);
      setPublishMessage(
        `Published revision ${result.plan.revision} to Nexus VTT.`,
      );
      if (store?.editable) await store.reload();
    } catch (error) {
      setInvalidStepId(
        error instanceof PublishValidationError ? error.stepId : undefined,
      );
      setPublishState('error');
      setPublishMessage(
        error instanceof Error
          ? error.message
          : 'The plan could not be published.',
      );
    }
  }

  async function executeActivation(steps: SessionStepViewModel[]) {
    const isRestart = activateState === 'activated';
    setActivateState('activating');
    setPublishMessage(
      isRestart
        ? 'Restarting the run sheet at step 1...'
        : 'Activating plan in Nexus VTT...',
    );
    try {
      activationRequest.current ??= crypto.randomUUID();
      const result = await activateSessionPlan({
        ...createPublishInput(steps),
        activationRequestId: activationRequest.current,
      });
      setActivateState('activated');
      setActiveActivationId(result.activation.id);
      setPinnedRevision(result.activation.planRevision);
      if (result.plan?.revision) {
        setPersistedRevision(result.plan.revision);
        setLatestPublishedRevision(result.plan.revision);
      }
      setPublishMessage(
        isRestart
          ? `Run restarted for session ${result.activation.sessionId}. Step 1 is ready in VTT.`
          : `Plan activated for session ${result.activation.sessionId}! Step 1 is ready in VTT.`,
      );
      activationRequest.current = undefined;
    } catch (error) {
      setActivateState('error');
      setPublishMessage(
        error instanceof Error
          ? error.message
          : 'The plan could not be activated.',
      );
    }
  }

  async function activatePlan(steps: SessionStepViewModel[]) {
    if (!canActivate) {
      setPublishMessage('Only the campaign owner can run this session plan.');
      return;
    }
    if (isDirty || isSaving || publishState !== 'published') {
      setPublishMessage(
        'Save and publish your changes before playing this plan.',
      );
      return;
    }
    if (activateState === 'activated') {
      setPendingRestartSteps(steps);
      return;
    }
    await executeActivation(steps);
  }

  async function handleArchiveSession() {
    if (!store?.editable) return;
    const result = await store.updateItem('session', sessionId, {
      status: 'archived',
    });
    if (!result.ok) {
      setPublishMessage(result.error || 'Could not archive this session.');
      return;
    }
    navigate(`${basePath}/sessions`);
  }

  function beginDraft() {
    setIsDirty(true);
    setPublishState('idle');
    setPublishMessage(
      `Draft created from published revision ${persistedRevision ?? model.revision}.`,
    );
  }

  function markDirty() {
    editRevision.current += 1;
    setInvalidStepId(undefined);
    setIsDirty(true);
    setPublishState('idle');
    setPublishMessage('You have unpublished changes.');
  }

  function handleStepsChange(newSteps: SessionStepViewModel[]) {
    draftRef.current = buildPlanPatchFromSteps(newSteps, draftRef.current);
    markDirty();
  }

  function handleAuthoringChange(patch: Partial<CampaignSessionPlan>) {
    draftRef.current = { ...draftRef.current, ...patch };
    markDirty();
  }

  async function commitDraftSnapshot(
    snapshot: CampaignSessionPlan,
    revisions?: {
      sessionRevision?: number;
      planRevision?: number;
      planId?: string;
    },
  ) {
    if (!store?.editable)
      throw new Error('This campaign is read-only. Clone it to save changes.');
    const observedEdit = editRevision.current;
    const expected = revisions ?? baseRevisionsRef.current;
    const result = await store.updateItem('session', sessionId, {
      plan: snapshot,
      ...(expected?.sessionRevision !== undefined
        ? { expectedSessionRevision: expected.sessionRevision }
        : {}),
      ...(expected?.planRevision !== undefined
        ? { expectedPlanRevision: expected.planRevision }
        : {}),
    });

    if (!result.ok && result.conflict) {
      const latestBundle = store.getLatestBundle?.() ?? bundle;
      const latestSession = latestBundle?.sessions.find(
        (item) => item.id === sessionId,
      );
      const remoteRevisions = store.getSessionRevisions?.(sessionId) ?? {};
      const remotePlan = latestSession?.plan;
      if (!remotePlan) {
        throw new Error(
          result.error ||
            'The draft conflicted with another save. Reload and try again.',
        );
      }

      const merge = mergeSessionPlanDraft(
        baseDraftRef.current,
        snapshot,
        remotePlan,
      );
      if (merge.conflicts.length > 0) {
        setPendingConflict({
          merge,
          local: structuredClone(snapshot),
          remote: structuredClone(remotePlan),
          remoteRevisions,
        });
        setPublishMessage(
          'Conflicting edits found. Choose which changes to keep.',
        );
        throw new Error('Conflict resolution required before saving.');
      }

      const merged = structuredClone(merge.merged);
      baseDraftRef.current = structuredClone(remotePlan);
      baseRevisionsRef.current = remoteRevisions;
      draftRef.current = structuredClone(merged);
      setOverrideDraft(structuredClone(merged));
      setSyncVersion((v) => v + 1);

      const retryResult = await store.updateItem('session', sessionId, {
        plan: merged,
        ...(remoteRevisions.sessionRevision !== undefined
          ? { expectedSessionRevision: remoteRevisions.sessionRevision }
          : {}),
        ...(remoteRevisions.planRevision !== undefined
          ? { expectedPlanRevision: remoteRevisions.planRevision }
          : {}),
      });
      if (!retryResult.ok) {
        throw new Error(
          retryResult.error ||
            'The draft could not be saved after merging remote changes.',
        );
      }
      baseDraftRef.current = structuredClone(merged);
      baseRevisionsRef.current =
        store.getSessionRevisions?.(sessionId) ?? remoteRevisions;
      setOverrideDraft(undefined);
      const status = await fetchSessionPlanStatus({
        campaignId,
        sessionId,
        planTitle: model.title,
      });
      setPlanId(status.planId);
      if (status.revision) setPersistedRevision(status.revision);
      if (editRevision.current === observedEdit) {
        setIsDirty(false);
        setPublishMessage(
          'Draft saved (merged updates from another editor). Publish it before playing in VTT.',
        );
      }
      return status;
    }

    if (!result.ok)
      throw new Error(
        result.error ||
          'The draft could not be saved. Your edits are still available.',
      );

    baseDraftRef.current = structuredClone(snapshot);
    baseRevisionsRef.current = store.getSessionRevisions?.(sessionId);
    setOverrideDraft(undefined);
    setPendingConflict(null);
    const status = await fetchSessionPlanStatus({
      campaignId,
      sessionId,
      planTitle: model.title,
    });
    setPlanId(status.planId);
    if (status.revision) setPersistedRevision(status.revision);
    if (editRevision.current === observedEdit) {
      setIsDirty(false);
      setPublishMessage('Draft saved. Publish it before playing in VTT.');
    }
    return status;
  }

  async function saveDraft(
    explicitSnapshot?: CampaignSessionPlan,
    explicitRevisions?: {
      sessionRevision?: number;
      planRevision?: number;
      planId?: string;
    },
  ) {
    if (!store?.editable)
      throw new Error('This campaign is read-only. Clone it to save changes.');
    const snapshot = structuredClone(explicitSnapshot ?? draftRef.current);
    setIsSaving(true);
    try {
      return await commitDraftSnapshot(snapshot, explicitRevisions);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'The draft could not be saved.';
      if (message !== 'Conflict resolution required before saving.') {
        setPublishMessage(message);
        setPublishState('error');
      }
      throw error;
    } finally {
      setIsSaving(false);
    }
  }

  const conflictMineDraft = useMemo<Draft>(() => {
    if (!pendingConflict) return {};
    return Object.fromEntries(
      pendingConflict.merge.conflicts.map((conflict) => [
        conflict.key,
        conflict.localValue,
      ]),
    );
  }, [pendingConflict]);

  const conflictLatestDraft = useMemo<Draft>(() => {
    if (!pendingConflict) return {};
    return Object.fromEntries(
      pendingConflict.merge.conflicts.map((conflict) => [
        conflict.key,
        conflict.remoteValue,
      ]),
    );
  }, [pendingConflict]);

  async function handleRestorePlan(
    restoredSnapshot: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> {
    const restored = restoredSnapshot as unknown as CampaignSessionPlan;
    const baseRevs = store?.getSessionRevisions?.(sessionId);
    baseDraftRef.current = structuredClone(restored);
    draftRef.current = structuredClone(restored);
    setOverrideDraft(structuredClone(restored));
    setSyncVersion((v) => v + 1);
    try {
      await saveDraft(restored, baseRevs);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to restore session plan revision.',
      };
    }
  }

  return (
    <>
      <SessionPlan
        activateState={activateState}
        activeActivationId={activeActivationId}
        bundle={bundle}
        campaignId={campaignId}
        canActivate={canActivate}
        invalidStepId={invalidStepId}
        isDirty={isDirty}
        isSaving={isSaving}
        latestPublishedRevision={latestPublishedRevision}
        model={activeModel}
        onActivate={canActivate ? activatePlan : undefined}
        onArchiveSession={store?.editable ? handleArchiveSession : undefined}
        onBeginDraft={beginDraft}
        onCapability={notifyCapability}
        onDirty={markDirty}
        onPublish={canPublish ? publishPlan : undefined}
        onRestorePlan={store?.editable ? handleRestorePlan : undefined}
        onStepsChange={handleStepsChange}
        onAuthoringChange={handleAuthoringChange}
        onSaveDraft={
          store?.editable
            ? () => {
                void saveDraft().catch(() => undefined);
              }
            : undefined
        }
        persistedRevision={persistedRevision}
        pinnedRevision={pinnedRevision}
        publishMessage={publishMessage}
        publishState={publishState}
        session={session}
        syncVersion={syncVersion}
      />
      <ConfirmDialog
        confirmLabel="Restart run"
        description="Starting a new run closes the active run sheet and starts over at step 1 in Nexus VTT."
        onCancel={() => setPendingRestartSteps(null)}
        onConfirm={() => {
          const stepsToRun = pendingRestartSteps;
          setPendingRestartSteps(null);
          if (stepsToRun) void executeActivation(stepsToRun);
        }}
        open={pendingRestartSteps !== null}
        title="Restart live session run?"
      />
      {pendingConflict && (
        <ConflictDialog
          latest={conflictLatestDraft}
          mine={conflictMineDraft}
          onKeepMine={(selectedPatch) => {
            const keepMineKeys = new Set(Object.keys(selectedPatch));
            const resolved = applyConflictResolution(
              pendingConflict.merge,
              pendingConflict.local,
              pendingConflict.remote,
              keepMineKeys,
            );
            const remoteRevs = pendingConflict.remoteRevisions;
            baseDraftRef.current = structuredClone(pendingConflict.remote);
            baseRevisionsRef.current = remoteRevs;
            draftRef.current = structuredClone(resolved);
            setOverrideDraft(structuredClone(resolved));
            setSyncVersion((v) => v + 1);
            setPendingConflict(null);
            void saveDraft(resolved, remoteRevs).catch(() => undefined);
          }}
          onReload={() => {
            baseDraftRef.current = structuredClone(pendingConflict.remote);
            baseRevisionsRef.current = pendingConflict.remoteRevisions;
            draftRef.current = structuredClone(pendingConflict.remote);
            setOverrideDraft(undefined);
            setSyncVersion((v) => v + 1);
            setIsDirty(false);
            setPendingConflict(null);
            setPublishState('idle');
            setPublishMessage('Reloaded latest saved plan.');
          }}
        />
      )}
    </>
  );
}

function SessionPlanPage() {
  const { bundle, basePath, store } = useSectionBundle();
  const { sessionId = '' } = useParams();
  const session = useMemo(
    () => bundle.sessions.find((item) => item.id === sessionId),
    [bundle, sessionId],
  );
  const model = useMemo(
    () => buildSessionPlanModel(bundle, sessionId, basePath),
    [bundle, sessionId, basePath],
  );

  if (!model) {
    return (
      <main>
        <EmptyState
          action={<Link to={`${basePath}/sessions`}>Back to Sessions</Link>}
          description="This session does not exist in this campaign."
          title="Session not found"
        />
      </main>
    );
  }

  return (
    <SessionPlanContent
      basePath={basePath}
      bundle={bundle}
      campaignId={bundle.campaignId}
      canPublish={
        store?.editable === true || bundle.features.publishSessionPlans
      }
      key={`${bundle.slug}/${sessionId}`}
      model={model}
      session={session}
      sessionId={sessionId}
      store={store}
    />
  );
}

export function SessionPlanRoute() {
  return (
    <SectionRoute title="Session plan">
      <SessionPlanPage />
    </SectionRoute>
  );
}
