import type {
  CampaignFixture,
  CampaignSession,
  MapPin,
} from '../ashes-of-veyra/types';
import { inspectBundleIntegrity } from '../fixture-registry/integrity';
import { sndaActs, sndaCampaign } from './campaign';
import { sndaClues } from './clues';
import { sndaEncounters } from './encounters';
import { sndaFactions } from './factions';
import { sndaHandouts } from './handouts';
import { sndaFolders, sndaLibraryObjects } from './library';
import { sndaLocations } from './locations';
import { sndaMapPins, sndaMaps } from './maps';
import { sndaNpcs } from './npcs';
import { sndaObjectives, sndaQuests } from './quests';
import { sndaSessions } from './sessions';

export * from './campaign';
export * from './clues';
export * from './encounters';
export * from './factions';
export * from './handouts';
export * from './library';
export * from './locations';
export * from './maps';
export * from './npcs';
export * from './quests';
export * from './sessions';

export interface SilentNightDeadlyAuditFixtures {
  campaign: CampaignFixture;
  acts: typeof sndaActs;
  sessions: CampaignSession[];
  npcs: typeof sndaNpcs;
  factions: typeof sndaFactions;
  quests: typeof sndaQuests;
  objectives: typeof sndaObjectives;
  encounters: typeof sndaEncounters;
  clues: typeof sndaClues;
  handouts: typeof sndaHandouts;
  locations: typeof sndaLocations;
  maps: typeof sndaMaps;
  pins: MapPin[];
  libraryObjects: typeof sndaLibraryObjects;
  folders: typeof sndaFolders;
}

export const silentNightDeadlyAudit: SilentNightDeadlyAuditFixtures = {
  campaign: sndaCampaign,
  acts: sndaActs,
  sessions: sndaSessions,
  npcs: sndaNpcs,
  factions: sndaFactions,
  quests: sndaQuests,
  objectives: sndaObjectives,
  encounters: sndaEncounters,
  clues: sndaClues,
  handouts: sndaHandouts,
  locations: sndaLocations,
  maps: sndaMaps,
  pins: sndaMapPins,
  libraryObjects: sndaLibraryObjects,
  folders: sndaFolders,
};

/** Cross-reference check using the shared registry rules. */
export function inspectSndaFixtureIntegrity() {
  return inspectBundleIntegrity({
    ...silentNightDeadlyAudit,
    sceneTemplates: sndaLibraryObjects
      .filter((item) => item.kind === 'scene')
      .map((item) => ({ id: item.id, title: item.title })),
  });
}
