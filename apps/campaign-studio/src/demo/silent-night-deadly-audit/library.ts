import type {
  FixtureId,
  FolderRecord,
  LibraryObject,
} from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID } from './campaign';
import { sndaEncounters } from './encounters';
import { sndaFactions } from './factions';
import { sndaHandouts } from './handouts';
import { sndaNpcs } from './npcs';
import { sndaQuests } from './quests';
import { sndaSessions } from './sessions';

const ACT_1 = `${SNDA_CAMPAIGN_ID}-act-1`;
const ACT_2 = `${SNDA_CAMPAIGN_ID}-act-2`;
const ACT_3 = `${SNDA_CAMPAIGN_ID}-act-3`;

/** Files an object under the act of the first session that uses it. */
const actFor = (sessionIds: readonly FixtureId[]): FixtureId =>
  sndaSessions.find((session) => sessionIds.includes(session.id))?.actId ??
  ACT_1;

const sceneTemplates: LibraryObject[] = [
  {
    id: 'scene-snda-tinsel-town-arrival',
    title: 'Snow-Globe Arrival in Tinsel Town',
    kind: 'scene',
    folderActId: ACT_1,
    updatedLabel: '20 minutes ago',
  },
  {
    id: 'scene-snda-cocoa-briefing',
    title: 'Mrs. Claus’s Booth at the Cocoa & Crumpet',
    kind: 'scene',
    folderActId: ACT_1,
    updatedLabel: '1 hour ago',
  },
  {
    id: 'scene-snda-sleigh-barn-crime',
    title: 'Crime Scene at the Sleigh Barn',
    kind: 'scene',
    folderActId: ACT_1,
    updatedLabel: '1 hour ago',
  },
  {
    id: 'scene-snda-workshop-picket',
    title: 'Barricades at the Workshop Assembly Floor',
    kind: 'scene',
    folderActId: ACT_2,
    updatedLabel: 'Yesterday',
  },
  {
    id: 'scene-snda-bakery-showdown',
    title: 'Hearth Room of the Frost-Bite Bakery',
    kind: 'scene',
    folderActId: ACT_2,
    updatedLabel: 'Yesterday',
  },
  {
    id: 'scene-snda-vault-zero-rescue',
    title: 'Vault Zero & Santa’s Musical Snow-Globe',
    kind: 'scene',
    folderActId: ACT_3,
    updatedLabel: '2 days ago',
  },
  {
    id: 'scene-snda-rotunda-climax',
    title: 'The Starlight Rotunda at Midnight',
    kind: 'scene',
    folderActId: ACT_3,
    updatedLabel: '2 days ago',
  },
];

export const sndaLibraryObjects: LibraryObject[] = [
  ...sceneTemplates,
  ...sndaNpcs.map((npc) => ({
    id: npc.id,
    title: npc.name,
    kind: 'npc' as const,
    folderActId: actFor(npc.sessionIds),
    updatedLabel: 'This week',
  })),
  ...sndaEncounters.map((encounter) => ({
    id: encounter.id,
    title: encounter.title,
    kind: 'encounter' as const,
    folderActId: actFor(encounter.sessionIds),
    updatedLabel: 'This week',
  })),
  ...sndaHandouts.map((handout) => ({
    id: handout.id,
    title: handout.title,
    kind: handout.kind,
    folderActId: actFor(handout.sessionIds),
    updatedLabel: 'This week',
  })),
  ...sndaFactions.map((faction) => ({
    id: faction.id,
    title: faction.name,
    kind: 'faction' as const,
    folderActId: actFor(
      sndaQuests
        .filter((quest) => faction.questIds.includes(quest.id))
        .flatMap((quest) => quest.sessionIds),
    ),
    updatedLabel: 'This week',
  })),
  ...sndaQuests.map((quest) => ({
    id: quest.id,
    title: quest.title,
    kind: 'quest' as const,
    folderActId: actFor(quest.sessionIds),
    updatedLabel: 'This week',
  })),
];

const objectIdsForAct = (actId: string): string[] =>
  sndaLibraryObjects
    .filter((object) => object.folderActId === actId)
    .map((object) => object.id);

const childCounts = (actId: string): FolderRecord['children'] => {
  const objects = sndaLibraryObjects.filter(
    (object) => object.folderActId === actId,
  );
  const count = (kinds: LibraryObject['kind'][]): number =>
    objects.filter((object) => kinds.includes(object.kind)).length;
  return [
    { kind: 'scene', count: count(['scene']) },
    { kind: 'npc', count: count(['npc']) },
    { kind: 'encounter', count: count(['encounter']) },
    { kind: 'handout', count: count(['handout', 'lore']) },
  ];
};

export const sndaFolders: FolderRecord[] = [
  {
    id: 'folder-snda-night-one',
    title: 'Night I - The Night the Cocoa Went Cold',
    actId: ACT_1,
    objectIds: objectIdsForAct(ACT_1),
    children: childCounts(ACT_1),
  },
  {
    id: 'folder-snda-night-two',
    title: 'Night II - Picket Lines & Peppermint Sabotage',
    actId: ACT_2,
    objectIds: objectIdsForAct(ACT_2),
    children: childCounts(ACT_2),
  },
  {
    id: 'folder-snda-night-three',
    title: 'Night III - Hostile Takeover at Midnight',
    actId: ACT_3,
    objectIds: objectIdsForAct(ACT_3),
    children: childCounts(ACT_3),
  },
];
