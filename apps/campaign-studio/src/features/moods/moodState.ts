import { createContext, useContext, useEffect } from 'react';

import {
  getMoodOption,
  loadLocalMood,
  resolveCampaignMood,
  type CampaignMood,
  type MoodOption,
} from './moodModel';

export type SetMoodPersistenceOption =
  | boolean
  | {
      saveAsCampaignDefault?: boolean;
      persistToCampaign?: boolean;
    };

export interface CampaignMoodConfig {
  campaignId?: string;
  campaignMood?: string | null;
  isEditable?: boolean;
  onCampaignMoodSaved?: () => Promise<void> | void;
}

export interface MoodContextValue {
  currentMood: CampaignMood;
  activeOption: MoodOption;
  setMood: (
    mood: CampaignMood,
    persistToCampaign?: SetMoodPersistenceOption,
  ) => Promise<void>;
  setCampaignMoodConfig: (config: CampaignMoodConfig | null) => void;
}

export const MoodContext = createContext<MoodContextValue | null>(null);

export function useCampaignMood(): MoodContextValue {
  const ctx = useContext(MoodContext);
  if (!ctx) {
    const fallbackMood = resolveCampaignMood(null, loadLocalMood());
    return {
      currentMood: fallbackMood,
      activeOption: getMoodOption(fallbackMood),
      setMood: () => Promise.resolve(),
      setCampaignMoodConfig: () => {},
    };
  }
  return ctx;
}

export function useSyncCampaignMood(config: CampaignMoodConfig | null): void {
  const { setCampaignMoodConfig } = useCampaignMood();
  const hasConfig = Boolean(config);
  const campaignId = config?.campaignId;
  const campaignMood = config?.campaignMood;
  const isEditable = config?.isEditable;
  const onCampaignMoodSaved = config?.onCampaignMoodSaved;

  useEffect(() => {
    if (!hasConfig) {
      setCampaignMoodConfig(null);
      return;
    }
    setCampaignMoodConfig({
      campaignId,
      campaignMood,
      isEditable,
      onCampaignMoodSaved,
    });
    return () => {
      setCampaignMoodConfig(null);
    };
  }, [
    hasConfig,
    campaignId,
    campaignMood,
    isEditable,
    onCampaignMoodSaved,
    setCampaignMoodConfig,
  ]);
}
