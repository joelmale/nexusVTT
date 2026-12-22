import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AlertCircle from 'lucide-react/dist/esm/icons/alert-circle';
import BookOpen from 'lucide-react/dist/esm/icons/book-open';
import Check from 'lucide-react/dist/esm/icons/check';
import ChevronDown from 'lucide-react/dist/esm/icons/chevron-down';
import ChevronRight from 'lucide-react/dist/esm/icons/chevron-right';
import Clock from 'lucide-react/dist/esm/icons/clock';
import ExternalLink from 'lucide-react/dist/esm/icons/external-link';
import FileText from 'lucide-react/dist/esm/icons/file-text';
import Play from 'lucide-react/dist/esm/icons/play';
import RefreshCw from 'lucide-react/dist/esm/icons/refresh-cw';
import Share2 from 'lucide-react/dist/esm/icons/share-2';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles';
import Swords from 'lucide-react/dist/esm/icons/swords';

import type {
  SessionPlan,
  SessionPlanActivation,
  SessionPlanStep,
} from '@nexus/game-contracts';

import { commandClient } from '@/services/commandClient';
import { loadPreparedScene } from '@/services/preparedScene';
import { placeEncounterTokens } from '@/services/encounterRunClient';
import {
  panelRegistry,
  type PanelComponentProps,
} from '@/services/panelRegistry';
import {
  campaignPrepClient,
  CampaignPrepRequestError,
} from '@/services/campaignPrepClient';
import { useGameStore } from '@/stores/gameStore';
import { buildCampaignStudioUrl } from '@/utils/productUrls';
import styles from './SessionPlanPanel.module.css';

function RecordOutcome({
  text,
  status,
  pending,
  onTextChange,
  onSave,
}: {
  text: string;
  status: string;
  pending: boolean;
  onTextChange: (nextText: string) => void;
  onSave: () => Promise<boolean>;
}) {
  return (
    <details open={Boolean(text.trim() || status)}>
      <summary>Record outcome</summary>
      <label>
        Private session outcome
        <textarea
          value={text}
          disabled={pending}
          maxLength={4000}
          onChange={(e) => onTextChange(e.target.value)}
        />
      </label>
      <button
        className={styles.actionBtnPrimary}
        type="button"
        disabled={pending || !text.trim()}
        onClick={() => void onSave()}
      >
        {pending ? 'Saving…' : 'Save to Studio Inbox'}
      </button>
      <span role="status">{status}</span>
    </details>
  );
}

const LAST_ACTIVATION_STORAGE_PREFIX = 'nexus-vtt:last-activation:';

function lastActivationStorageKey(campaignId: string, sessionId: string) {
  return `${LAST_ACTIVATION_STORAGE_PREFIX}${campaignId}:${sessionId}`;
}

function readUrlActivationId(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('activationId');
  return raw && raw.trim() ? raw.trim() : null;
}

function isValidCampaignId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  return trimmed.length > 0 && trimmed !== 'default-campaign';
}

export const SessionPlanPanel: React.FC<PanelComponentProps> = ({
  link,
  isPopout,
}) => {
  const session = useGameStore((state) => state.session);
  const user = useGameStore((state) => state.user);
  const gameConfig = useGameStore((state) => state.gameConfig);
  const sceneState = useGameStore((state) => state.sceneState);
  const setActiveScene = useGameStore((state) => state.setActiveScene);
  const createScene = useGameStore((state) => state.createScene);
  const updateScene = useGameStore((state) => state.updateScene);
  const updateCamera = useGameStore((state) => state.updateCamera);

  const isHost =
    user?.type === 'host' ||
    (session
      ? user?.id === session.hostId ||
        (session.coHostIds?.includes(user?.id) ?? false)
      : true);

  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(
    (isValidCampaignId(link.campaignId) ? link.campaignId : null) ||
      (isValidCampaignId(session?.campaignId) ? session.campaignId : null) ||
      (isValidCampaignId(gameConfig?.campaignId)
        ? gameConfig.campaignId
        : null),
  );

  const campaignId =
    activeCampaignId ||
    link.campaignId ||
    session?.campaignId ||
    gameConfig?.campaignId ||
    '';
  const sessionId = session?.roomCode || 'default';

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activation, setActivation] = useState<SessionPlanActivation | null>(
    null,
  );
  const [plan, setPlan] = useState<SessionPlan | null>(null);
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<Record<string, string>>(
    {},
  );
  const [actionInProgress, setActionInProgress] = useState<
    Record<string, boolean>
  >({});
  const [progressError, setProgressError] = useState<string | null>(null);
  const [deployedEncounters, setDeployedEncounters] = useState<
    Record<string, string>
  >({});
  const [activeTrackTab, setActiveTrackTab] = useState<'timeline' | 'parallel'>(
    'timeline',
  );
  const [outcomeText, setOutcomeText] = useState('');
  const [outcomeStatus, setOutcomeStatus] = useState('');
  const [outcomePending, setOutcomePending] = useState(false);
  const [outcomeRequestId, setOutcomeRequestId] = useState(() =>
    crypto.randomUUID(),
  );
  const [finishPromptOpen, setFinishPromptOpen] = useState(false);
  const prevActivationIdRef = useRef<string | null>(null);

  useEffect(() => {
    const currentId = activation?.id ?? null;
    if (
      prevActivationIdRef.current !== null &&
      prevActivationIdRef.current !== currentId
    ) {
      setActionFeedback({});
      setDeployedEncounters({});
      setProgressError(null);
      setFinishPromptOpen(false);
      setOutcomeText('');
      setOutcomeStatus('');
      setOutcomeRequestId(crypto.randomUUID());
    }
    prevActivationIdRef.current = currentId;
  }, [activation?.id]);

  const fetchActivePlan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let targetCampaignId =
        (isValidCampaignId(link.campaignId) ? link.campaignId : undefined) ||
        (isValidCampaignId(session?.campaignId)
          ? session.campaignId
          : undefined) ||
        (isValidCampaignId(gameConfig?.campaignId)
          ? gameConfig.campaignId
          : undefined) ||
        (isValidCampaignId(activeCampaignId) ? activeCampaignId : undefined);

      if (!targetCampaignId) {
        try {
          const res = await fetch('/api/campaigns', { credentials: 'include' });
          if (res.ok) {
            const campaigns = (await res.json()) as Array<{
              id: string;
              name?: string;
              lastRoomCode?: string;
            }>;
            const match =
              (session?.roomCode
                ? campaigns.find(
                    (c) =>
                      c.lastRoomCode?.toUpperCase() ===
                      session.roomCode.toUpperCase(),
                  )
                : undefined) ||
              (campaigns.length === 1 ? campaigns[0] : undefined);
            if (match) {
              targetCampaignId = match.id;
              setActiveCampaignId(match.id);
              useGameStore.setState((state) => {
                if (state.session) {
                  state.session.campaignId = match.id;
                }
              });
            }
          }
        } catch {
          // ignore auto-lookup failure
        }
      }

      if (!targetCampaignId) {
        setActivation(null);
        setPlan(null);
        setError(
          'No active campaign linked to this session. Please launch from your campaign dashboard or activate a plan in Campaign Studio.',
        );
        setLoading(false);
        return;
      }

      const explicitActivationId = readUrlActivationId();
      let data =
        explicitActivationId &&
        typeof campaignPrepClient.getSessionPlanActivation === 'function'
          ? await campaignPrepClient.getSessionPlanActivation(
              targetCampaignId,
              explicitActivationId,
            )
          : null;
      if (!data) {
        data = await campaignPrepClient.getActiveSessionPlan(
          targetCampaignId,
          sessionId,
        );
      }
      if (
        !data &&
        typeof window !== 'undefined' &&
        typeof campaignPrepClient.getSessionPlanActivation === 'function'
      ) {
        const rememberedId = window.sessionStorage.getItem(
          lastActivationStorageKey(targetCampaignId, sessionId),
        );
        if (rememberedId) {
          data = await campaignPrepClient.getSessionPlanActivation(
            targetCampaignId,
            rememberedId,
          );
        }
      }
      if (data) {
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(
            lastActivationStorageKey(data.activation.campaignId, sessionId),
            data.activation.id,
          );
        }
        setActivation(data.activation);
        setPlan(data.plan);
        setActiveCampaignId(data.activation.campaignId);
        const currentStep = data.plan.steps.filter(
          (step) => step.track !== 'parallel',
        )[data.activation.currentStepIndex];
        if (currentStep) {
          setExpandedStepId(currentStep.id);
        }
      } else {
        setActivation(null);
        setPlan(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load active session plan',
      );
    } finally {
      setLoading(false);
    }
  }, [
    link.campaignId,
    session?.campaignId,
    session?.roomCode,
    gameConfig?.campaignId,
    activeCampaignId,
    sessionId,
  ]);

  useEffect(() => {
    fetchActivePlan();
  }, [fetchActivePlan]);

  const totalMinutes = useMemo(() => {
    if (!plan?.steps) return 0;
    return plan.steps
      .filter((s) => s.track !== 'parallel')
      .reduce((sum, step) => sum + (step.estimatedMinutes || 0), 0);
  }, [plan]);

  const mainSteps = useMemo(
    () => plan?.steps.filter((s) => s.track !== 'parallel') ?? [],
    [plan],
  );

  const parallelSteps = useMemo(
    () => plan?.steps.filter((s) => s.track === 'parallel') ?? [],
    [plan],
  );

  const completedStepsCount = useMemo(() => {
    if (!mainSteps.length || !activation) return 0;
    return mainSteps.filter(
      (step, idx) =>
        activation.stepStates?.[step.id]?.completed ||
        idx < activation.currentStepIndex,
    ).length;
  }, [mainSteps, activation]);

  const progressPercent = useMemo(() => {
    if (!mainSteps.length) return 0;
    return Math.round((completedStepsCount / mainSteps.length) * 100);
  }, [completedStepsCount, mainSteps]);

  // A 409 means another tab or co-host moved the run first; reload the
  // authoritative activation so the next click carries a fresh revision.
  const reloadOnConflict = (err: unknown) => {
    if (err instanceof CampaignPrepRequestError && err.status === 409) {
      void fetchActivePlan();
    }
  };

  const handleAdvanceStep = async (stepId: string, stepIndex: number) => {
    if (!activation) return;
    setActionInProgress((current) => ({ ...current, [stepId]: true }));
    setProgressError(null);
    try {
      const updated = await campaignPrepClient.advanceActivationStep(
        activation.campaignId,
        activation.id,
        stepId,
        stepIndex,
        activation.revision,
      );
      setActivation(updated);
      const nextStep = mainSteps[updated.currentStepIndex];
      if (nextStep) {
        setExpandedStepId(nextStep.id);
      }
    } catch (err) {
      reloadOnConflict(err);
      setProgressError(
        err instanceof Error ? err.message : 'Failed to complete the step.',
      );
    } finally {
      setActionInProgress((current) => ({ ...current, [stepId]: false }));
    }
  };

  const handleJumpToStep = async (targetIndex: number, stepId: string) => {
    if (!activation) return;
    setProgressError(null);
    try {
      const updated = await campaignPrepClient.updateActivationProgress(
        activation.campaignId,
        activation.id,
        {
          expectedRevision: activation.revision,
          currentStepIndex: targetIndex,
        },
      );
      setActivation(updated);
      setExpandedStepId(stepId);
    } catch (err) {
      reloadOnConflict(err);
      setProgressError(
        err instanceof Error ? err.message : 'Failed to set the active step.',
      );
    }
  };

  const handleActivateScene = async (step: SessionPlanStep) => {
    if (step.type !== 'activate-scene') return;
    setActionInProgress((prev) => ({ ...prev, [step.id]: true }));
    try {
      const sourceTemplateRef = {
        id: step.sceneTemplateRef.id,
        revision: step.sceneTemplateRef.revision,
      };
      const existingMatchingScene = sceneState?.scenes?.find(
        (scene) =>
          scene.sourceTemplateRef?.id === sourceTemplateRef.id &&
          scene.sourceTemplateRef.revision === sourceTemplateRef.revision,
      );
      if (existingMatchingScene) {
        setActiveScene(existingMatchingScene.id);
        updateCamera?.({ x: 0, y: 0, zoom: 0.54 });
        setActionFeedback((prev) => ({
          ...prev,
          [step.id]: `Switched to scene: ${existingMatchingScene.name}`,
        }));
        return;
      }

      const { template, image } = await loadPreparedScene(
        campaignId,
        sourceTemplateRef.id,
        sourceTemplateRef.revision,
        user.id,
      );
      const bgWidth = image.width;
      const bgHeight = image.height;
      const backgroundImage = {
        url: image.url,
        width: bgWidth,
        height: bgHeight,
        offsetX: -bgWidth / 2,
        offsetY: -bgHeight / 2,
        scale: 1.0,
      };

      const sceneName = template.name || step.title;

      const gridSettings = {
        enabled: template?.grid?.enabled ?? true,
        type: (template?.grid?.type as 'square' | 'hex') || 'square',
        size: template?.grid?.size || 100,
        color: '#ffffff',
        opacity: 0.2,
        snapToGrid: template?.grid?.snapToGrid ?? true,
        showToPlayers: true,
        offsetX: template?.grid?.offsetX || 0,
        offsetY: template?.grid?.offsetY || 0,
      };

      const fog = { enabled: template.fogPreset?.mode === 'concealed', shapes: [] };
      const lightingSettings = {
        enabled: template?.lighting?.enabled ?? true,
        globalIllumination: template?.lighting?.globalIllumination ?? false,
        ambientLight: template?.lighting?.ambientLight ?? 0.35,
        darkness: template?.lighting?.darkness ?? 0.65,
      };

      // 3. If there is only one scene and it's the initial default empty "Scene 1", update it in-place
      const scenes = sceneState?.scenes || [];
      const isDefaultSceneOnly =
        scenes.length === 1 &&
        scenes[0].name.toLowerCase() === 'scene 1' &&
        !scenes[0].backgroundImage &&
        (!scenes[0].drawings || scenes[0].drawings.length === 0) &&
        (!scenes[0].placedTokens || scenes[0].placedTokens.length === 0);

      if (isDefaultSceneOnly) {
        updateScene(scenes[0].id, {
          name: sceneName,
          description: 'Prepared scene from Campaign Studio',
          sourceTemplateRef,
          backgroundImage,
          gridSettings: {
            ...scenes[0].gridSettings,
            ...gridSettings,
          },
          lightingSettings,
          fog,
        });
        setActiveScene(scenes[0].id);
        updateCamera?.({ x: 0, y: 0, zoom: 0.54 });
        setActionFeedback((prev) => ({
          ...prev,
          [step.id]: `Activated scene: ${sceneName}`,
        }));
      } else {
        const newScene = createScene({
          name: sceneName,
          sourceTemplateRef,
          description: 'Prepared scene from Campaign Studio',
          visibility: 'public',
          isEditable: true,
          createdBy: user?.id || session?.hostId || 'unknown',
          backgroundImage,
          gridSettings,
          lightingSettings,
          fog,
          drawings: [],
          placedTokens: [],
          placedProps: [],
          isActive: true,
          playerCount: 0,
        });
        setActiveScene(newScene.id);
        updateCamera?.({ x: 0, y: 0, zoom: 0.54 });
        setActionFeedback((prev) => ({
          ...prev,
          [step.id]: `Created and activated scene: ${sceneName}`,
        }));
      }
    } catch (err) {
      console.error('Failed to activate scene:', err);
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]:
          err instanceof Error ? err.message : 'Failed to activate scene',
      }));
    } finally {
      setActionInProgress((prev) => ({ ...prev, [step.id]: false }));
    }
  };

  const handleDeployEncounter = async (step: SessionPlanStep) => {
    if (step.type !== 'deploy-encounter' || !activation) return;
    setActionInProgress((prev) => ({ ...prev, [step.id]: true }));
    try {
      const activeSceneId = sceneState?.activeSceneId ?? '';
      const result = await campaignPrepClient.deployActivationEncounter(
        activation.campaignId,
        activation.id,
        step.id,
        { sceneId: activeSceneId },
      );
      setActivation(result.activation);
      await placeEncounterTokens(campaignId, result.encounterRunId);
      setDeployedEncounters((prev) => ({
        ...prev,
        [step.id]: result.encounterRunId,
      }));
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]: result.duplicate
          ? 'Encounter already deployed.'
          : 'Encounter deployed on active scene!',
      }));
    } catch (err) {
      reloadOnConflict(err);
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]: err instanceof Error ? err.message : 'Deployment failed',
      }));
    } finally {
      setActionInProgress((prev) => ({ ...prev, [step.id]: false }));
    }
  };

  const handleStartCombat = async (step: SessionPlanStep) => {
    const runId =
      deployedEncounters[step.id] ||
      activation?.stepStates?.[step.id]?.encounterRunId;
    if (!runId) {
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]: 'Deploy the encounter before starting combat.',
      }));
      return;
    }
    setActionInProgress((prev) => ({ ...prev, [step.id]: true }));
    try {
      const started = await commandClient.startEncounter(campaignId, runId);
      if (!started.success)
        throw new Error(
          started.error || 'Combat could not be started. Refresh and retry.',
        );
      panelRegistry.open({
        kind: 'encounter',
        id: runId,
        campaignId,
        title: step.title,
      });
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]: 'Combat encounter started!',
      }));
    } catch (err) {
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]:
          err instanceof Error ? err.message : 'Failed to start combat',
      }));
    } finally {
      setActionInProgress((prev) => ({ ...prev, [step.id]: false }));
    }
  };

  const handleOpenEntry = (step: SessionPlanStep) => {
    if (step.type !== 'open-entry') return;
    panelRegistry.open({
      kind: 'campaign-entry',
      id: step.entryRef.id,
      campaignId: step.entryRef.campaignId,
      revision: step.entryRef.revision,
      title: step.title,
    });
  };

  const handleShareHandout = async (step: SessionPlanStep) => {
    if (
      step.type !== 'share-handout' ||
      !step.publicText ||
      step.visibility !== 'players'
    )
      return;
    setActionInProgress((prev) => ({ ...prev, [step.id]: true }));
    try {
      const result = await commandClient.revealHandout(
        campaignId,
        step.assetRef,
        step.title,
        step.id,
      );
      if (!result.success) {
        throw new Error(result.error || 'The handout could not be revealed.');
      }
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]: 'Handout revealed to players.',
      }));
    } catch (shareError) {
      setActionFeedback((prev) => ({
        ...prev,
        [step.id]:
          shareError instanceof Error
            ? shareError.message
            : 'The handout could not be revealed.',
      }));
    } finally {
      setActionInProgress((prev) => ({ ...prev, [step.id]: false }));
    }
  };

  const saveOutcome = async (): Promise<boolean> => {
    if (!activation || outcomePending || !outcomeText.trim()) return false;
    setOutcomePending(true);
    try {
      const response = await fetch(
        '/api/campaigns/' + activation.campaignId + '/prep/outcomes',
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: outcomeRequestId,
            activationId: activation.id,
            text: outcomeText,
          }),
        },
      );
      if (!response.ok) throw new Error();
      setOutcomeStatus('Saved privately to Studio Inbox.');
      setOutcomeText('');
      setOutcomeRequestId(crypto.randomUUID());
      return true;
    } catch {
      setOutcomeStatus('Save unconfirmed. Check the active session and retry.');
      return false;
    } finally {
      setOutcomePending(false);
    }
  };

  const applySessionStatus = async (nextStatus: 'active' | 'completed') => {
    if (!activation) return;
    setActionInProgress((prev) => ({ ...prev, session: true }));
    try {
      const updated = await campaignPrepClient.updateActivationProgress(
        activation.campaignId,
        activation.id,
        {
          expectedRevision: activation.revision,
          status: nextStatus,
        },
      );
      setActivation(updated);
      setFinishPromptOpen(false);
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          lastActivationStorageKey(updated.campaignId, sessionId),
          updated.id,
        );
      }
    } catch (statusError) {
      reloadOnConflict(statusError);
      setError(
        statusError instanceof Error
          ? statusError.message
          : 'Failed to update session status.',
      );
    } finally {
      setActionInProgress((prev) => ({ ...prev, session: false }));
    }
  };

  const handleSessionStatus = async () => {
    if (!activation) return;
    const isCompleting = activation.status !== 'completed';
    if (isCompleting && outcomeText.trim().length > 0 && !finishPromptOpen) {
      setFinishPromptOpen(true);
      return;
    }
    await applySessionStatus(isCompleting ? 'completed' : 'active');
  };

  if (!isHost) {
    return (
      <div className={styles.container} data-testid="session-plan-panel">
        <div className={styles.emptyCard}>
          <AlertCircle size={32} color="var(--indigo-400)" />
          <h3 className={styles.emptyTitle}>DM Access Only</h3>
          <p className={styles.emptyText}>
            Session run sheets contain confidential DM notes, hidden encounters,
            and campaign beats.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={styles.container} data-testid="session-plan-panel">
        <div className={styles.loadingSpinner}>
          <RefreshCw className="animate-spin" size={28} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.container} data-testid="session-plan-panel">
        <div className={styles.emptyCard}>
          <AlertCircle size={28} color="var(--rose-400, #f87171)" />
          <h3 className={styles.emptyTitle}>Error Loading Plan</h3>
          <p className={styles.emptyText}>{error}</p>
          <button
            className={styles.actionBtnSecondary}
            onClick={fetchActivePlan}
            type="button"
          >
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (!plan || !activation) {
    return (
      <div className={styles.container} data-testid="session-plan-panel">
        <div className={styles.emptyCard}>
          <BookOpen size={36} color="var(--indigo-400)" />
          <h3 className={styles.emptyTitle}>No Active Session Plan</h3>
          <p className={styles.emptyText}>
            Publish and activate a session plan from Campaign Studio to run your
            session sheet live inside Nexus VTT.
          </p>
          <button
            className={styles.actionBtnPrimary}
            onClick={fetchActivePlan}
            type="button"
          >
            <RefreshCw size={14} /> Check for Activated Plan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container} data-testid="session-plan-panel">
      <header className={styles.header}>
        <div className={styles.headerInfo}>
          <div className={styles.titleLine}>
            <h2 className={styles.title}>{plan.title}</h2>
            <span className={styles.revBadge}>Rev {plan.revision}</span>
            <span className={styles.statusBadge}>{activation.status}</span>
            {isPopout && (
              <span className={styles.popoutBadge}>Multi-Display</span>
            )}
          </div>
          <div className={styles.headerMeta}>
            <span>Session {activation.sessionId}</span>
            <span>•</span>
            <span>{mainSteps.length} beats</span>
            <span>•</span>
            {parallelSteps.length > 0 && (
              <>
                <span>+{parallelSteps.length} parallel</span>
                <span>•</span>
              </>
            )}
            <span>~{totalMinutes} min estimated</span>
          </div>
        </div>

        <div className={styles.headerActions}>
          <button
            aria-label="Refresh run sheet"
            className={styles.iconBtn}
            onClick={fetchActivePlan}
            title="Refresh run sheet"
            type="button"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </header>
      <RecordOutcome
        text={outcomeText}
        status={outcomeStatus}
        pending={outcomePending}
        onTextChange={(nextText) => {
          setOutcomeText(nextText);
          setOutcomeRequestId(crypto.randomUUID());
          setOutcomeStatus('');
        }}
        onSave={saveOutcome}
      />

      {activation.status === 'completed' && (
        <section
          aria-label="Completed run summary"
          className={styles.summaryCard}
          data-testid="completed-run-summary"
        >
          <p className={styles.emptyText}>
            Run completed for <strong>{plan.title}</strong> (Rev {plan.revision}
            ) — {completedStepsCount} of {mainSteps.length} beats completed.
          </p>
          <a
            className={styles.actionBtnSecondary}
            href={buildCampaignStudioUrl(activation.campaignId, 'notes?tab=inbox')}
            rel="noopener noreferrer"
            target="_blank"
          >
            Review in Studio <ExternalLink aria-hidden="true" size={13} />
          </a>
        </section>
      )}

      <section className={styles.summaryCard}>
        <div className={styles.statsRow}>
          <div className={styles.statItem}>
            <span>Progress:</span>
            <span className={styles.statValue}>
              {completedStepsCount} of {mainSteps.length} beats (
              {progressPercent}%)
            </span>
          </div>
          <div className={styles.statItem}>
            <Clock size={13} />
            <span>Total: {totalMinutes}m</span>
          </div>
        </div>
        <div
          aria-label="Run sheet progress"
          className={styles.progressBarTrack}
          role="progressbar"
        >
          <div
            className={styles.progressBarFill}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <button
          className={styles.sessionStatusButton}
          disabled={actionInProgress.session || outcomePending}
          onClick={handleSessionStatus}
          type="button"
        >
          <Check size={13} />
          {activation.status === 'completed'
            ? 'Reopen Session'
            : 'Complete Session'}
        </button>
        {finishPromptOpen && (
          <div role="alert" style={{ marginTop: 8 }}>
            <p className={styles.emptyText}>
              You have an unsaved private outcome. Save it to Studio Inbox before
              finishing?
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
              <button
                className={styles.actionBtnPrimary}
                disabled={outcomePending || actionInProgress.session}
                onClick={() => {
                  void (async () => {
                    const ok = await saveOutcome();
                    if (ok) {
                      await applySessionStatus('completed');
                    }
                  })();
                }}
                type="button"
              >
                Save outcome and finish
              </button>
              <button
                className={styles.actionBtnSecondary}
                disabled={outcomePending || actionInProgress.session}
                onClick={() => void applySessionStatus('completed')}
                type="button"
              >
                Finish without outcome
              </button>
              <button
                className={styles.actionBtnSecondary}
                disabled={outcomePending || actionInProgress.session}
                onClick={() => setFinishPromptOpen(false)}
                type="button"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      <div
        aria-label="Run sheet tracks"
        className={styles.trackTabs}
        role="tablist"
      >
        <button
          aria-selected={activeTrackTab === 'timeline'}
          className={activeTrackTab === 'timeline' ? styles.activeTrackTab : ''}
          onClick={() => setActiveTrackTab('timeline')}
          role="tab"
          type="button"
        >
          Timeline ({mainSteps.length})
        </button>
        <button
          aria-selected={activeTrackTab === 'parallel'}
          className={activeTrackTab === 'parallel' ? styles.activeTrackTab : ''}
          disabled={parallelSteps.length === 0}
          onClick={() => setActiveTrackTab('parallel')}
          role="tab"
          type="button"
        >
          Parallel ({parallelSteps.length})
        </button>
      </div>

      <div className={styles.stepsContainer}>
        {activeTrackTab === 'timeline' &&
          mainSteps.map((step, idx) => {
            const isCompleted =
              activation.stepStates?.[step.id]?.completed ||
              idx < activation.currentStepIndex;
            const isActive =
              idx === activation.currentStepIndex && !isCompleted;
            const isExpanded = expandedStepId === step.id;

            const stepStatusClass = isActive
              ? styles.activeStep
              : isCompleted
                ? styles.completedStep
                : styles.upcomingStep;

            return (
              <article
                className={`${styles.stepCard} ${stepStatusClass}`}
                key={step.id}
              >
                <button
                  aria-expanded={isExpanded}
                  aria-label={`Step ${idx + 1}: ${step.title}`}
                  className={styles.stepHeader}
                  onClick={() => setExpandedStepId(isExpanded ? null : step.id)}
                  type="button"
                >
                  <div className={styles.stepHeaderLeft}>
                    <span className={styles.stepNumber}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className={styles.kindBadge}>
                      {step.type === 'activate-scene' && <Sparkles size={12} />}
                      {step.type === 'deploy-encounter' && <Swords size={12} />}
                      {step.type === 'open-entry' && <BookOpen size={12} />}
                      {step.type === 'share-handout' && <FileText size={12} />}
                      {step.type === 'reminder' && <Clock size={12} />}
                      {step.type.replace('-', ' ')}
                    </span>
                    <span className={styles.stepTitle}>{step.title}</span>
                  </div>

                  <div className={styles.stepHeaderRight}>
                    <span className={styles.stepDuration}>
                      <Clock size={11} /> {step.estimatedMinutes}m
                    </span>
                    <span
                      className={`${styles.stepStatePill} ${
                        isActive
                          ? styles.pillActive
                          : isCompleted
                            ? styles.pillCompleted
                            : styles.pillUpcoming
                      }`}
                    >
                      {isActive ? 'Active' : isCompleted ? 'Done' : 'Pending'}
                    </span>
                    {isExpanded ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className={styles.stepBody}>
                    {step.type === 'reminder' && (
                      <p className={styles.stepText}>{step.text}</p>
                    )}

                    <div className={styles.actionRow}>
                      {step.type === 'activate-scene' && (
                        <button
                          className={styles.actionBtnPrimary}
                          disabled={actionInProgress[step.id]}
                          onClick={() => handleActivateScene(step)}
                          type="button"
                        >
                          <Sparkles size={14} /> Activate Scene
                        </button>
                      )}

                      {step.type === 'deploy-encounter' && (
                        <>
                          <button
                            className={styles.actionBtnPrimary}
                            disabled={actionInProgress[step.id]}
                            onClick={() => handleDeployEncounter(step)}
                            type="button"
                          >
                            <Swords size={14} /> Deploy Encounter
                          </button>

                          <button
                            className={styles.actionBtnSecondary}
                            disabled={actionInProgress[step.id]}
                            onClick={() => handleStartCombat(step)}
                            type="button"
                          >
                            <Play size={14} /> Start Combat
                          </button>
                        </>
                      )}

                      {step.type === 'open-entry' && (
                        <button
                          className={styles.actionBtnSecondary}
                          onClick={() => handleOpenEntry(step)}
                          type="button"
                        >
                          <ExternalLink size={14} /> View Campaign Entry
                        </button>
                      )}

                      {step.type === 'share-handout' &&
                        (step.publicText && step.visibility === 'players' ? (
                          <div>
                            <strong>Player preview · {step.title}</strong>
                            <p>{step.publicText}</p>
                            <button
                              className={styles.actionBtnPrimary}
                              disabled={actionInProgress[step.id]}
                              onClick={() => handleShareHandout(step)}
                              type="button"
                            >
                              <Share2 size={14} /> Reveal Handout
                            </button>
                          </div>
                        ) : (
                          <p>
                            Review and republish this handout in Studio before
                            revealing it.
                          </p>
                        ))}

                      {actionFeedback[step.id] && (
                        <span className={styles.actionFeedback}>
                          <Check size={13} /> {actionFeedback[step.id]}
                        </span>
                      )}
                    </div>

                    <div className={styles.progressControls}>
                      {isActive && (
                        <button
                          className={styles.advanceBtn}
                          disabled={actionInProgress[step.id]}
                          onClick={() => handleAdvanceStep(step.id, idx)}
                          type="button"
                        >
                          <Check size={13} />
                          {actionInProgress[step.id]
                            ? 'Completing...'
                            : 'Complete & Next Beat'}
                        </button>
                      )}

                      {!isActive && (
                        <button
                          className={styles.jumpBtn}
                          onClick={() => handleJumpToStep(idx, step.id)}
                          type="button"
                        >
                          Set Active
                        </button>
                      )}
                    </div>
                    {progressError && (
                      <p className={styles.progressError} role="alert">
                        {progressError}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}

        {/* ── PARALLEL THREADS ──────────────────────────────────────── */}
        {activeTrackTab === 'parallel' && parallelSteps.length > 0 && (
          <>
            <div className={styles.trackDivider}>
              <span>Parallel Threads</span>
              <small>
                Always available — act independently of timeline progress
              </small>
            </div>

            {parallelSteps.map((step) => {
              const isCompleted = !!activation.stepStates?.[step.id]?.completed;
              const isExpanded = expandedStepId === step.id;

              const stepStatusClass = isCompleted
                ? styles.completedStep
                : styles.parallelStep;

              return (
                <article
                  className={`${styles.stepCard} ${stepStatusClass}`}
                  key={step.id}
                >
                  <button
                    aria-expanded={isExpanded}
                    aria-label={`Parallel: ${step.title}`}
                    className={styles.stepHeader}
                    onClick={() =>
                      setExpandedStepId(isExpanded ? null : step.id)
                    }
                    type="button"
                  >
                    <div className={styles.stepHeaderLeft}>
                      <span className={styles.stepNumber}>
                        <span className={styles.parallelBadge}>⇌</span>
                      </span>
                      <span className={styles.kindBadge}>
                        {step.type === 'activate-scene' && (
                          <Sparkles size={12} />
                        )}
                        {step.type === 'deploy-encounter' && (
                          <Swords size={12} />
                        )}
                        {step.type === 'open-entry' && <BookOpen size={12} />}
                        {step.type === 'share-handout' && (
                          <FileText size={12} />
                        )}
                        {step.type === 'reminder' && <Clock size={12} />}
                        {step.type.replace('-', ' ')}
                      </span>
                      <span className={styles.stepTitle}>{step.title}</span>
                    </div>

                    <div className={styles.stepHeaderRight}>
                      {step.estimatedMinutes > 0 && (
                        <span className={styles.stepDuration}>
                          <Clock size={11} /> {step.estimatedMinutes}m
                        </span>
                      )}
                      <span
                        className={`${styles.stepStatePill} ${
                          isCompleted
                            ? styles.pillCompleted
                            : styles.pillParallel
                        }`}
                      >
                        {isCompleted ? 'Done' : 'Open'}
                      </span>
                      {isExpanded ? (
                        <ChevronDown size={14} />
                      ) : (
                        <ChevronRight size={14} />
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className={styles.stepBody}>
                      {step.type === 'reminder' && (
                        <p className={styles.stepText}>{step.text}</p>
                      )}

                      <div className={styles.actionRow}>
                        {step.type === 'activate-scene' && (
                          <button
                            className={styles.actionBtnPrimary}
                            disabled={actionInProgress[step.id]}
                            onClick={() => handleActivateScene(step)}
                            type="button"
                          >
                            <Sparkles size={14} /> Activate Scene
                          </button>
                        )}

                        {step.type === 'deploy-encounter' && (
                          <>
                            <button
                              className={styles.actionBtnPrimary}
                              disabled={actionInProgress[step.id]}
                              onClick={() => handleDeployEncounter(step)}
                              type="button"
                            >
                              <Swords size={14} /> Deploy Encounter
                            </button>
                            <button
                              className={styles.actionBtnSecondary}
                              disabled={actionInProgress[step.id]}
                              onClick={() => handleStartCombat(step)}
                              type="button"
                            >
                              <Play size={14} /> Start Combat
                            </button>
                          </>
                        )}

                        {step.type === 'open-entry' && (
                          <button
                            className={styles.actionBtnSecondary}
                            onClick={() => handleOpenEntry(step)}
                            type="button"
                          >
                            <ExternalLink size={14} /> View Campaign Entry
                          </button>
                        )}

                        {step.type === 'share-handout' &&
                          (step.publicText && step.visibility === 'players' ? (
                            <div>
                              <strong>Player preview · {step.title}</strong>
                              <p>{step.publicText}</p>
                              <button
                                className={styles.actionBtnPrimary}
                                disabled={actionInProgress[step.id]}
                                onClick={() => handleShareHandout(step)}
                                type="button"
                              >
                                <Share2 size={14} /> Reveal Handout
                              </button>
                            </div>
                          ) : (
                            <p>
                              Review and republish this handout in Studio before
                              revealing it.
                            </p>
                          ))}

                        {actionFeedback[step.id] && (
                          <span className={styles.actionFeedback}>
                            <Check size={13} /> {actionFeedback[step.id]}
                          </span>
                        )}
                      </div>

                      <div className={styles.progressControls}>
                        <button
                          className={styles.advanceBtn}
                          onClick={async () => {
                            const updatedStates = {
                              ...(activation.stepStates || {}),
                              [step.id]: {
                                completed: !isCompleted,
                                completedAt: !isCompleted
                                  ? new Date().toISOString()
                                  : undefined,
                                completedBy: user?.id,
                              },
                            };
                            try {
                              const updated =
                                await campaignPrepClient.updateActivationProgress(
                                  activation.campaignId,
                                  activation.id,
                                  {
                                    expectedRevision: activation.revision,
                                    stepStates: updatedStates,
                                  },
                                );
                              setActivation(updated);
                            } catch (err) {
                              reloadOnConflict(err);
                              setProgressError(
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to update the parallel thread.',
                              );
                            }
                          }}
                          type="button"
                        >
                          <Check size={13} />
                          {isCompleted ? 'Reopen Thread' : 'Mark Done'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};
