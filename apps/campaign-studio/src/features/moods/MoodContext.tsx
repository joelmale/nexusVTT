import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { CampaignContext } from '@/features/campaigns/CampaignContext';
import { SectionContext } from '@/features/section-shell/SectionContext';
import { updateCampaign } from '@/services/campaign-api';

import {
  applyMoodToDocument,
  getMoodOption,
  loadLocalMood,
  resolveCampaignMood,
  saveLocalMood,
  type CampaignMood,
} from './moodModel';
import {
  MoodContext,
  type CampaignMoodConfig,
  type MoodContextValue,
  type SetMoodPersistenceOption,
} from './moodState';

export interface MoodProviderProps {
  children: ReactNode;
  campaignId?: string;
  campaignMood?: string | null;
  isEditable?: boolean;
}

export function MoodProvider({
  children,
  campaignId,
  campaignMood,
  isEditable = false,
}: MoodProviderProps) {
  const campaignContext = useContext(CampaignContext);
  const sectionContext = useContext(SectionContext);
  const [syncedConfig, setSyncedConfig] = useState<CampaignMoodConfig | null>(
    null,
  );

  const effectiveCampaignId = syncedConfig
    ? syncedConfig.campaignId
    : (campaignId ??
      sectionContext?.bundle.catalog.campaign.id ??
      campaignContext?.activeCampaign?.id);
  const propCampaignMood =
    syncedConfig && syncedConfig.campaignMood !== undefined
      ? syncedConfig.campaignMood
      : campaignMood !== undefined
        ? campaignMood
        : (sectionContext?.bundle.catalog.campaign.mood ??
          campaignContext?.activeCampaign?.mood);
  const effectiveIsEditable = syncedConfig?.isEditable ?? isEditable;
  const onCampaignMoodSaved =
    syncedConfig?.onCampaignMoodSaved ?? sectionContext?.store?.reload;

  const [localMoodState, setLocalMoodState] = useState<{
    campaignId: string | undefined;
    mood: CampaignMood | null;
  }>(() => ({
    campaignId: effectiveCampaignId,
    mood: loadLocalMood(effectiveCampaignId),
  }));
  const [defaultMoodOverride, setDefaultMoodOverride] = useState<{
    campaignId: string | undefined;
    baseMood: string | null | undefined;
    mood: CampaignMood;
  } | null>(null);

  const localMood =
    localMoodState.campaignId === effectiveCampaignId
      ? localMoodState.mood
      : loadLocalMood(effectiveCampaignId);

  const effectiveCampaignMood =
    defaultMoodOverride &&
    defaultMoodOverride.campaignId === effectiveCampaignId &&
    defaultMoodOverride.baseMood === propCampaignMood
      ? defaultMoodOverride.mood
      : propCampaignMood;

  const currentMood = useMemo(
    () => resolveCampaignMood(effectiveCampaignMood, localMood),
    [effectiveCampaignMood, localMood],
  );

  const activeOption = useMemo(() => getMoodOption(currentMood), [currentMood]);

  // Synchronize data-mood and color-scheme on documentElement whenever currentMood changes
  useEffect(() => {
    applyMoodToDocument(currentMood);
  }, [currentMood]);

  const setMood = useCallback(
    async (
      nextMood: CampaignMood,
      persistOrOptions: SetMoodPersistenceOption = false,
    ) => {
      const shouldPersist =
        typeof persistOrOptions === 'boolean'
          ? persistOrOptions
          : Boolean(
              persistOrOptions?.saveAsCampaignDefault ??
                persistOrOptions?.persistToCampaign,
            );

      setLocalMoodState({ campaignId: effectiveCampaignId, mood: nextMood });
      saveLocalMood(nextMood, effectiveCampaignId);
      applyMoodToDocument(nextMood);

      if (shouldPersist && effectiveIsEditable && effectiveCampaignId) {
        await updateCampaign(effectiveCampaignId, { mood: nextMood });
        setDefaultMoodOverride({
          campaignId: effectiveCampaignId,
          baseMood: propCampaignMood,
          mood: nextMood,
        });
        saveLocalMood(null, effectiveCampaignId);
        setLocalMoodState({ campaignId: effectiveCampaignId, mood: null });
        await campaignContext?.reload?.();
        await onCampaignMoodSaved?.();
      }
    },
    [
      campaignContext,
      effectiveCampaignId,
      effectiveIsEditable,
      onCampaignMoodSaved,
      propCampaignMood,
    ],
  );

  const value = useMemo<MoodContextValue>(
    () => ({
      currentMood,
      activeOption,
      setMood,
      setCampaignMoodConfig: setSyncedConfig,
    }),
    [currentMood, activeOption, setMood],
  );

  return <MoodContext.Provider value={value}>{children}</MoodContext.Provider>;
}
