import type {
  CampaignAct,
  CampaignFixture,
  FixtureId,
} from '../ashes-of-veyra/types';

export const SNDA_CAMPAIGN_ID = 'campaign-silent-night-deadly-audit';

/** Session ids match the catalog entry: `<campaignId>-session-<n>`. */
export const sndaSessionId = (number: number): FixtureId =>
  `${SNDA_CAMPAIGN_ID}-session-${number}`;

export const SNDA_SESSION_COUNT = 3;

export const sndaActs: CampaignAct[] = [
  {
    id: `${SNDA_CAMPAIGN_ID}-act-1`,
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Night I: The Night the Cocoa Went Cold',
    order: 1,
    status: 'active',
    firstSessionNumber: 1,
    lastSessionNumber: 1,
    summary:
      'December 22. Father Nicholas Claus vanishes after an eggnog gala toast, animated decorations riot in Tinsel Town Square, and Mrs. Clara Claus hires the party as Seasonal Temp Contractors. Following clues through the Sleigh Barn reveals an inside job and a hostile corporate buyout by Naughty Ledger Capital.',
  },
  {
    id: `${SNDA_CAMPAIGN_ID}-act-2`,
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Night II: Picket Lines & Peppermint Sabotage',
    order: 2,
    status: 'planned',
    firstSessionNumber: 2,
    lastSessionNumber: 2,
    summary:
      'December 23. Tinsel & Toymakers Local 1225 has barricaded the Workshop Assembly Floor over mandatory overtime and dental cuts. The party negotiates or sneaks past the strike, survives the Gift-Wrap Conveyors of Doom, exposes VP Barnaby Jingle’s sabotage in the Frost-Bite Bakery, and fights an overbaked Gingerbread Juggernaut guarding the tunnel to Vault Zero.',
  },
  {
    id: `${SNDA_CAMPAIGN_ID}-act-3`,
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Night III: Hostile Takeover at Midnight',
    order: 3,
    status: 'planned',
    firstSessionNumber: 3,
    lastSessionNumber: 3,
    summary:
      'December 24, 10:00 PM. With two hours until Midwinter Eve, the party breaches Vault Zero to free Santa from a looping musical snow-globe, recovers the Magna Claus legal loophole, and storms the Starlight Rotunda to stop Bartholomew Kramp from liquidating Christmas into Coal-as-a-Service.',
  },
];

export const sndaCampaign: CampaignFixture = {
  id: SNDA_CAMPAIGN_ID,
  title: 'Silent Night, Deadly Audit',
  subtitle:
    'Santa is missing, the elves are on strike, and Krampus just bought the Workshop in a hostile takeover.',
  premise:
    'Three nights before Midwinter Eve, Claus Logistics & Benevolence, LLC grinds to a frosty halt. Father Nicholas Claus has vanished after a spiked cocoa toast, the Tinsel & Toymakers Local 1225 have barricaded the Assembly Floor, and Bartholomew Kramp—an immaculate horned Oni venture capitalist—has arrived with wind-up Nutcracker Enforcers to convert Christmas into a subscription-only "Coal-as-a-Service" model. Built as a tongue-in-cheek three-session holiday one-shot for 3–4 level 5 adventurers.',
  ruleset: 'D&D 5e',
  edition: '2014/2024 compatible',
  mode: 'campaign',
  mood: 'feywild',
  status: 'active',
  currentSessionId: sndaSessionId(1),
  actIds: sndaActs.map((act) => act.id),
  sessionIds: Array.from({ length: SNDA_SESSION_COUNT }, (_, index) =>
    sndaSessionId(index + 1),
  ),
  playerCharacters: [
    {
      id: `${SNDA_CAMPAIGN_ID}-pc-holly`,
      name: 'Holly Hearthguard',
      ancestry: 'Dwarf',
      className: 'Paladin (Devotion)',
      level: 5,
      hook: 'Former winter-festival mall knight sworn to defend the Sacred Spirit of Generosity and her aunt’s prized eggnog recipe.',
    },
    {
      id: `${SNDA_CAMPAIGN_ID}-pc-sparky`,
      name: 'Pipwick "Sparky" Tinseltongue',
      ancestry: 'Gnome',
      className: 'Wizard (Evocation)',
      level: 5,
      hook: 'Disgraced prototype toymaker fired after his self-wrapping drone enthusiastically gift-wrapped a visiting archmage.',
    },
    {
      id: `${SNDA_CAMPAIGN_ID}-pc-bramble`,
      name: 'Bramble Frostwhisker',
      ancestry: 'Halfling',
      className: 'Rogue (Thief)',
      level: 5,
      hook: 'Master chimney-sweep and rooftop burglar who knows every flue, skylight, and cookie plate north of the 60th parallel.',
    },
    {
      id: `${SNDA_CAMPAIGN_ID}-pc-carol`,
      name: 'Sister Carol Bellwether',
      ancestry: 'Tiefling',
      className: 'Bard (Lore)',
      level: 5,
      hook: 'Aggressive holiday caroler whose Vicious Mockery takes the form of dangerously passive-aggressive seasonal jingles.',
    },
  ],
  // Prep totals: scenes count locations, then encounters, NPCs, lore,
  // handouts, quests, factions and clues (the fixture test checks the sum).
  objectCounts: {
    all: 58,
    scenes: 10,
    encounters: 8,
    npcs: 10,
    lore: 5,
    handouts: 7,
  },
  nextSession: {
    sessionId: sndaSessionId(1),
    plannedDate: 'Tue, Dec 22, 2026',
    time: '7-10 PM',
    relativeDate: 'in 6 days',
    encounterId: 'encounter-snda-tannen-brawl',
    npcId: 'npc-snda-clara-claus',
    locationId: 'location-snda-tinsel-town',
    questId: 'quest-snda-find-big-guy',
  },
  activity: {
    backlinks: [
      {
        id: 'backlink-snda-kramp',
        label: 'Bartholomew Kramp',
        objectType: 'npc',
        targetId: 'npc-snda-bartholomew-kramp',
        detail: 'Main villain, linked to 3 clues and Finale boss fight',
      },
      {
        id: 'backlink-snda-clara',
        label: 'Mrs. Clara Claus',
        objectType: 'npc',
        targetId: 'npc-snda-clara-claus',
        detail: 'Patron, appears in all 3 sessions',
      },
      {
        id: 'backlink-snda-tinsel-town',
        label: 'Tinsel Town Square',
        objectType: 'location',
        targetId: 'location-snda-tinsel-town',
        detail: 'Session 1 opener, O Tannen-Brawl arena',
      },
      {
        id: 'backlink-snda-midnight-liquidation',
        label: 'The Midnight Liquidation',
        objectType: 'encounter',
        targetId: 'encounter-snda-midnight-liquidation',
        detail: 'Session 3 climax boss battle',
      },
      {
        id: 'backlink-snda-find-big-guy',
        label: 'Find the Big Guy',
        objectType: 'quest',
        targetId: 'quest-snda-find-big-guy',
        detail: 'High priority, spans all 3 nights',
      },
      {
        id: 'backlink-snda-local-1225',
        label: 'Tinsel & Toymakers Local 1225',
        objectType: 'faction',
        targetId: 'faction-snda-local-1225',
        detail: 'Striking workshop union, key Session 2 ally',
      },
      {
        id: 'backlink-snda-campus-map',
        label: 'Map: North Pole Campus',
        objectType: 'map',
        targetId: 'map-snda-north-pole',
        detail: '9 pinned holiday landmarks',
      },
    ],
    recentEdits: [
      {
        id: 'edit-snda-tannen-brawl',
        label: 'O Tannen-Brawl',
        objectType: 'encounter',
        targetId: 'encounter-snda-tannen-brawl',
        detail: 'Encounter · 15 minutes ago',
      },
      {
        id: 'edit-snda-kramp',
        label: 'Bartholomew Kramp',
        objectType: 'npc',
        targetId: 'npc-snda-bartholomew-kramp',
        detail: 'NPC · 1 hour ago',
      },
      {
        id: 'edit-snda-workshop',
        label: 'Workshop Assembly Floor',
        objectType: 'location',
        targetId: 'location-snda-workshop-assembly',
        detail: 'Location · 2 hours ago',
      },
      {
        id: 'edit-snda-find-big-guy',
        label: 'Find the Big Guy',
        objectType: 'quest',
        targetId: 'quest-snda-find-big-guy',
        detail: 'Quest · Yesterday',
      },
      {
        id: 'edit-snda-conveyor-trap',
        label: 'The Gift-Wrap Conveyors of Doom',
        objectType: 'encounter',
        targetId: 'encounter-snda-conveyor-trap',
        detail: 'Trap · Yesterday',
      },
      {
        id: 'edit-snda-naughty-ledger',
        label: 'Naughty Ledger Capital',
        objectType: 'faction',
        targetId: 'faction-snda-naughty-ledger',
        detail: 'Faction · 2 days ago',
      },
    ],
  },
};
