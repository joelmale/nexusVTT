import type {
  CampaignSession,
  PlanDependency,
  SessionPlan,
  SessionPlanStep,
} from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID, sndaSessionId } from './campaign';
import { MAP_SNDA_NORTH_POLE_ID } from './maps';

const ACT_1 = `${SNDA_CAMPAIGN_ID}-act-1`;
const ACT_2 = `${SNDA_CAMPAIGN_ID}-act-2`;
const ACT_3 = `${SNDA_CAMPAIGN_ID}-act-3`;

interface PlanInput {
  lastEdited: string;
  readiness: Array<{ label: string; complete: boolean }>;
  dependencies: PlanDependency[];
  steps: Omit<SessionPlanStep, 'id' | 'order'>[];
  notes: string[];
  playerFacingSummary: string;
  attachments: string[];
}

function buildPlan(sessionNumber: number, input: PlanInput): SessionPlan {
  const prefix = `${SNDA_CAMPAIGN_ID}-session-${sessionNumber}`;
  return {
    revision: 1,
    lastEdited: input.lastEdited,
    estimatedMinutes: input.steps.reduce(
      (total, step) => total + step.durationMinutes,
      0,
    ),
    readiness: input.readiness.map((item, index) => ({
      ...item,
      id: `${prefix}-ready-${index + 1}`,
    })),
    dependencies: input.dependencies,
    steps: input.steps.map((step, index) => ({
      ...step,
      id: `${prefix}-step-${index + 1}`,
      order: index + 1,
    })),
    notes: input.notes,
    playerFacingSummary: input.playerFacingSummary,
    attachments: input.attachments,
  };
}

export const sndaSession1Plan = buildPlan(1, {
  lastEdited: '20 minutes ago',
  readiness: [
    { label: 'North Pole Campus map & pins verified', complete: true },
    { label: 'Seasonal Temp Contractor Agreement ready to share', complete: true },
    { label: 'O Tannen-Brawl & Mimic stat blocks checked for 3–4 PCs', complete: true },
    { label: 'Brimstone Purchase Order handout queued', complete: false },
  ],
  dependencies: [
    { objectId: 'scene-snda-tinsel-town-arrival', status: 'ready' },
    { objectId: 'encounter-snda-tannen-brawl', status: 'ready' },
    { objectId: 'encounter-snda-gift-wrapped-ambush', status: 'ready' },
    { objectId: 'handout-snda-temp-contract', status: 'ready' },
    { objectId: 'handout-snda-brimstone-po', status: 'needs-review' },
  ],
  steps: [
    {
      kind: 'scene',
      track: 'main',
      title: 'Cold Open: Snow-Globe Summons to Tinsel Town',
      durationMinutes: 15,
      visibility: 'shared',
      objectId: 'scene-snda-tinsel-town-arrival',
      mapId: MAP_SNDA_NORTH_POLE_ID,
      body: 'Read aloud: The enchanted snow-globe in your pocket shatters in a burst of peppermint-scented frost, dropping you knee-deep onto snowy cobblestones beneath a blazing emerald aurora. Welcome to Tinsel Town Square—where elves are sprinting for cover, carolers are yelling about dental coverage, and the thirty-foot decorated spruce in the middle of the plaza just uprooted itself with a furious jingle.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'O Tannen-Brawl in the Plaza',
      durationMinutes: 40,
      visibility: 'dm-only',
      objectId: 'encounter-snda-tannen-brawl',
      mapId: MAP_SNDA_NORTH_POLE_ID,
      body: 'Two Awakened Trees draped in live fairy lights and two Ice Mephits (including Trixie Flurry) tear up the square. Fire ignites the tinsel for comedic chaos. If both trees drop, Trixie surrenders and squeals that "tall horns in a pinstripe suit" locked down the Sleigh Barn.',
    },
    {
      kind: 'scene',
      track: 'main',
      title: 'Briefing at the Cocoa & Crumpet Inn',
      durationMinutes: 25,
      visibility: 'shared',
      objectId: 'scene-snda-cocoa-briefing',
      body: 'Mrs. Clara Claus pulls the heroes into her yarn-covered war booth, serves bottomless spiced cocoa, and slides over the Seasonal Temp Contractor Agreement. She explains Nicholas vanished after the Eggnog Gala, VP Barnaby Jingle is suspiciously cheerful, and Local 1225 has barricaded the Workshop.',
    },
    {
      kind: 'handout',
      track: 'main',
      title: 'Share: Seasonal Temp Contractor Agreement',
      durationMinutes: 5,
      visibility: 'shared',
      objectId: 'handout-snda-temp-contract',
      body: 'Share Form HO-HO-9 with all players so they officially become Independent Holiday Troubleshooters (with Naughty-List immunity!).',
    },
    {
      kind: 'scene',
      track: 'main',
      title: 'Crime Scene at the Sleigh Barn & Flight Deck',
      durationMinutes: 35,
      visibility: 'shared',
      objectId: 'scene-snda-sleigh-barn-crime',
      body: 'Interview Rudolph (noir-detective voice via his brass collar) and Pippin Sugarplum. Clues: Santa’s "#1 Boss" cocoa mug reeks of Hibernation Nog (Medicine/Nature DC 13), the Starlight Carburetor was removed cleanly with a gnome wrench (Investigation DC 13), and Rudolph saw Barnaby sneaking near the cocoa urn.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'Gift-Wrapped Ambush in the Mailroom',
      durationMinutes: 40,
      visibility: 'dm-only',
      objectId: 'encounter-snda-gift-wrapped-ambush',
      body: 'Two Mimics disguised as immaculate gold-bowed presents and a sentient roll of gift-wrap (Rug of Smothering) ambush the party when they inspect the mailroom audit stack. Defeating the larger Mimic spills out Brimstone Purchase Order #1225-B.',
    },
    {
      kind: 'closing',
      track: 'main',
      title: 'Cliffhanger: Santa Is Officially "Naughty"',
      durationMinutes: 15,
      visibility: 'shared',
      objectId: 'handout-snda-brimstone-po',
      body: 'Share Brimstone Purchase Order #1225-B! Reveal that an internal VP ("B.J.") co-signed Nicholas Claus’s reclassification as Naughty (Tier IV), placing him in Vault Zero—and Bartholomew Kramp begins liquidating Christmas into Coal-as-a-Service at midnight on Dec 24.',
    },
    {
      kind: 'encounter',
      track: 'parallel',
      title: 'Optional: Stampede on Candy-Cane Bridge',
      durationMinutes: 15,
      visibility: 'dm-only',
      objectId: 'encounter-snda-reindeer-stampede',
      body: 'Drop this non-lethal bridge hazard between the Inn and the Sleigh Barn if the party wants extra action or loves Animal Handling puzzles.',
    },
    {
      kind: 'note',
      track: 'parallel',
      title: 'Roll on North Pole Random Shenanigans (d6)',
      durationMinutes: 0,
      visibility: 'dm-only',
      objectId: 'lore-snda-random-shenanigans',
      body: 'Roll whenever the party crosses Tinsel Town Square to keep the tongue-in-cheek atmosphere lively.',
    },
  ],
  notes: [
    'Lean into warm fairy-tale sensory details undercut by absurd corporate HR jargon.',
    'Let every character introduce themselves during the snow-globe landing or while signing Clara’s Temp Contractor Agreement.',
    'If running for 3 level 5 players, drop 1 Ice Mephit from O Tannen-Brawl and omit the Rug of Smothering in the mailroom.',
  ],
  playerFacingSummary:
    'Summoned to the North Pole via exploding snow-globe, you fought off a rogue Christmas tree, got hired as Mrs. Claus’s temp troubleshooters, and uncovered a hostile buyout declaring Santa officially Naughty.',
  attachments: [
    'handout-snda-temp-contract',
    'handout-snda-brimstone-po',
    'lore-snda-scaling-pacing',
  ],
});

export const sndaSession2Plan = buildPlan(2, {
  lastEdited: 'Yesterday',
  readiness: [
    { label: 'Local 1225 Picket-Line Demands printed', complete: true },
    { label: 'Conveyor Trap initiative triggers reviewed', complete: true },
    { label: 'Greta’s Festive Contraptions handout ready', complete: false },
    { label: 'Gingerbread Juggernaut & Cranberry Ooze tokens staged', complete: false },
  ],
  dependencies: [
    { objectId: 'scene-snda-workshop-picket', status: 'ready' },
    { objectId: 'encounter-snda-picket-parley', status: 'ready' },
    { objectId: 'encounter-snda-conveyor-trap', status: 'ready' },
    { objectId: 'encounter-snda-gingerbread-juggernaut', status: 'needs-review' },
    { objectId: 'handout-snda-barnaby-ledger', status: 'ready' },
  ],
  steps: [
    {
      kind: 'recap',
      track: 'main',
      title: 'Recap: December 23 — 36 Hours Until Midnight',
      durationMinutes: 10,
      visibility: 'shared',
      body: 'Review the Brimstone Purchase Order ("B.J."), Santa’s spiked cocoa, and the missing Starlight Carburetor. Outside the Cocoa & Crumpet, blaring harpsichord "Jingle Bells" drifts across Candy-Cane Bridge from the barricaded Workshop.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'The Picket Line Parley',
      durationMinutes: 35,
      visibility: 'shared',
      objectId: 'encounter-snda-picket-parley',
      mapId: MAP_SNDA_NORTH_POLE_ID,
      body: 'At the Workshop gates, Pippin Sugarplum (Local 1225), Frostbite Gus (Polar Bear Dockworkers), and a sweating Barnaby Jingle face off. Showing the Brimstone Purchase Order or scoring 3 social successes (DC 14) unites the unions against Kramp and sends Barnaby fleeing inside!',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'Run the Gift-Wrap Conveyors of Doom',
      durationMinutes: 40,
      visibility: 'dm-only',
      objectId: 'encounter-snda-conveyor-trap',
      body: 'Barnaby slams the "Holiday Rush Overdrive" switch! Run the 90-foot assembly floor in initiative: belt pushes on 20, Naughty/Nice Scanner psychic beams on 10 (bypassed for a round by confessing a petty truth aloud!). Disable 3 relays or flip the Marshmallow Breaker.',
    },
    {
      kind: 'scene',
      track: 'main',
      title: 'The Frost-Bite Bakery & Barnaby’s Secret Locker',
      durationMinutes: 25,
      visibility: 'shared',
      objectId: 'scene-snda-bakery-showdown',
      body: 'Greta Ginger is tied to a dough-mixer shouting culinary curses. Freeing her yields Barnaby’s Secret Ledger (proving he brewed the Hibernation Nog), the Starlight Carburetor stashed inside a stale fruitcake tin, Greta’s Festive Contraptions, and the rumor of the Magna Claus Charter.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'Boss Fight: The Gingerbread Juggernaut & Cranberry Ooze',
      durationMinutes: 55,
      visibility: 'dm-only',
      objectId: 'encounter-snda-gingerbread-juggernaut',
      body: 'Barnaby throws open the Grand Hearth, unleashing an overbaked 11-foot Gingerbread Flesh Golem and a jiggly Cranberry Aspic Gelatinous Cube amidst boiling caramel puddles before bolting down the cooling tunnel (or getting tackled by an opportunistic rogue!).',
    },
    {
      kind: 'choice',
      track: 'main',
      title: 'Choose Your Route into Vault Zero',
      durationMinutes: 15,
      visibility: 'shared',
      body: 'With the bakery secured, the party can take the peppermint cooling tunnel straight beneath Glacier Spire, ride Frostbite Gus’s quiet Polar Docks freight lift (if they won Gus over), or return the Starlight Carburetor to Rudolph first for an aerial drop in Session 3.',
    },
    {
      kind: 'closing',
      track: 'main',
      title: 'Cliffhanger: Kramp’s PA Announcement',
      durationMinutes: 10,
      visibility: 'shared',
      body: 'Read aloud: As snow lashes the bakery windows, a silky, booming voice crackles across every loudspeaker on campus: "Attention seasonal personnel. The Yule Star liquidation begins tomorrow at midnight. Please clear your workbenches and prepare for Coal-as-a-Service."',
    },
    {
      kind: 'handout',
      track: 'parallel',
      title: 'Share: Local 1225 Demands & Barnaby’s Ledger',
      durationMinutes: 5,
      visibility: 'shared',
      objectId: 'handout-snda-barnaby-ledger',
      body: 'Hand out Local 1225’s Demands at the picket line and Barnaby’s Expense Ledger once his bakery locker is cracked open.',
    },
    {
      kind: 'handout',
      track: 'parallel',
      title: 'Share: Greta’s Festive Contraptions',
      durationMinutes: 5,
      visibility: 'shared',
      objectId: 'handout-snda-greta-contraptions',
      body: 'Make sure the party gets the +1 Eternal Fruitcake Brick before the Flesh Golem fight if anyone lacks magical damage!',
    },
  ],
  notes: [
    'If the party captures Barnaby alive, he immediately folds and hands over his Vault Zero Security Keycard in exchange for witness protection from Mrs. Claus.',
    'Award Inspiration freely during the Naughty/Nice Scanner confessions—players love this beat.',
    'Remind the party they get a full Long Rest back at the Cocoa & Crumpet before Night III begins.',
  ],
  playerFacingSummary:
    'You crossed the elf picket lines, survived weaponized gift-wrap conveyors, exposed VP Barnaby Jingle’s peppermint sabotage, and battered an eleven-foot Gingerbread Juggernaut.',
  attachments: [
    'handout-snda-union-demands',
    'handout-snda-barnaby-ledger',
    'handout-snda-greta-contraptions',
  ],
});

export const sndaSession3Plan = buildPlan(3, {
  lastEdited: '2 days ago',
  readiness: [
    { label: 'Ally payoff tracker (Local 1225, Rudolph, Gus) noted', complete: true },
    { label: 'Magna Claus Clause 12-B handout ready', complete: false },
    { label: 'Kramp pitch-deck banter & siphon tokens prepped', complete: false },
    { label: 'Honorary Sleigh Crew Keepsakes ready for epilogue', complete: false },
  ],
  dependencies: [
    { objectId: 'scene-snda-vault-zero-rescue', status: 'ready' },
    { objectId: 'encounter-snda-nutcracker-checkpoint', status: 'ready' },
    { objectId: 'encounter-snda-midnight-liquidation', status: 'needs-review' },
    { objectId: 'handout-snda-magna-claus', status: 'needs-review' },
    { objectId: 'handout-snda-epilogue-rewards', status: 'needs-review' },
  ],
  steps: [
    {
      kind: 'recap',
      track: 'main',
      title: 'Christmas Eve, 10:00 PM: Final Briefing',
      durationMinutes: 10,
      visibility: 'shared',
      body: 'Review allies earned (Local 1225 elves, Polar Bear dockworkers, Rudolph’s refurbished sleigh), distribute Mrs. Claus’s Mulled Cider flasks (Cold Resistance!), and set the visible Midnight Countdown Clock.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'Breach the Nutcracker Checkpoint',
      durationMinutes: 35,
      visibility: 'dm-only',
      objectId: 'encounter-snda-nutcracker-checkpoint',
      mapId: MAP_SNDA_NORTH_POLE_ID,
      body: 'Major Nutcracker VII, his wooden deputy, two flying razor ice-skates, and Kramp’s tie-wearing Winter Wolf hold the Vault Zero lobby. Players can fight, trick the literal-minded Major with Barnaby’s keycard + forged Form 1225-C (DC 15), or ride Gus’s freight lift straight past half the squad.',
    },
    {
      kind: 'scene',
      track: 'main',
      title: 'The Naughty-List Archive & Santa’s Snow-Globe',
      durationMinutes: 25,
      visibility: 'shared',
      objectId: 'scene-snda-vault-zero-rescue',
      body: 'Inside the icy archive, Nicholas Claus is shrunk inside a giant wind-up snow-globe blasting tinny "Jingle Bells." Break the brass music box (AC 15, 20 HP) or pick the chime lock (Thieves’ Tools DC 14) to free him—and pull the Magna Claus scroll (Clause 12-B) from the obsidian cabinet.',
    },
    {
      kind: 'handout',
      track: 'main',
      title: 'Share: The Magna Claus Charter (Clause 12-B)',
      durationMinutes: 5,
      visibility: 'shared',
      objectId: 'handout-snda-magna-claus',
      body: 'Give the players the exact text and game effect of Clause 12-B so they can weaponize holiday legalese during the final boss fight.',
    },
    {
      kind: 'encounter',
      track: 'main',
      title: 'Climax: The Midnight Liquidation of Bartholomew Kramp',
      durationMinutes: 75,
      visibility: 'dm-only',
      objectId: 'encounter-snda-midnight-liquidation',
      mapId: MAP_SNDA_NORTH_POLE_ID,
      body: 'At 11:45 PM atop the glass-domed Starlight Rotunda, Bartholomew Kramp (Oni) channels the Yule Star into Coal-as-a-Service. Track the 5-charge Siphon visibly, trigger Midnight Clock Chimes on Initiative 10, let earned allies pull Nutcrackers off the board, and reward players who invoke Clause 12-B!',
    },
    {
      kind: 'choice',
      track: 'main',
      title: 'Audit the Auditor & Decide the Workshop’s Future',
      durationMinutes: 20,
      visibility: 'shared',
      body: 'With Kramp beaten or legally cornered, decide his sentence (banished to the Frost Wastes or sentenced to a 100-year unpaid community-service internship wrapping socks), ratify the Local 1225 Collective Bargaining Accord, and settle Barnaby Jingle’s reassignment.',
    },
    {
      kind: 'closing',
      track: 'main',
      title: 'Epilogue: Riding Shotgun on the Midnight Sleigh',
      durationMinutes: 20,
      visibility: 'shared',
      objectId: 'handout-snda-epilogue-rewards',
      body: 'The Yule Star blazes golden across the Arctic sky! Santa invites the party aboard the Starlight Sleigh for the first drop over the mortal realm, awarding each hero their Honorary Sleigh Crew Keepsake and asking what gift their character leaves under the first tree.',
    },
    {
      kind: 'note',
      track: 'parallel',
      title: 'Villain Banter: Kramp’s Coal-as-a-Service Pitch Deck',
      durationMinutes: 0,
      visibility: 'dm-only',
      objectId: 'lore-snda-kramp-pitch-deck',
      body: 'Keep Kramp’s corporate one-liners handy during combat—especially when he casts Cone of Cold or gets hit with Clause 12-B.',
    },
    {
      kind: 'note',
      track: 'parallel',
      title: 'Midnight Countdown Clock Reference',
      durationMinutes: 0,
      visibility: 'dm-only',
      objectId: 'lore-snda-midnight-clock',
      body: 'Use the 10:00 PM -> 12:00 AM milestones to keep urgency high without rushing the finale.',
    },
  ],
  notes: [
    'Telegraph Kramp’s Cone of Cold one turn early ("frost spirals around his leather briefcase!") so level 5 characters have a sporting chance to spread out or drink Mulled Cider.',
    'Freed Santa cheers from the archway and grants every PC 15 temporary HP ("Ho-Ho-Heroism!") at the start of Round 1.',
    'End on a celebratory note—ask each player what absurdly specific gift their character secretly asked Santa for as a kid.',
  ],
  playerFacingSummary:
    'Two hours until midnight on Christmas Eve. Break into Vault Zero, free Santa from a looping musical snow-globe, and stop Bartholomew Kramp from turning Christmas into Coal-as-a-Service.',
  attachments: [
    'handout-snda-magna-claus',
    'handout-snda-epilogue-rewards',
    'lore-snda-kramp-pitch-deck',
    'lore-snda-midnight-clock',
  ],
});

export const sndaSessions: CampaignSession[] = [
  {
    id: sndaSessionId(1),
    campaignId: SNDA_CAMPAIGN_ID,
    actId: ACT_1,
    number: 1,
    title: 'The Night the Cocoa Went Cold',
    status: 'planned',
    summary:
      'December 22. Exploding snow-globes drop the party into a rioting Tinsel Town Square, Mrs. Claus hires them as Seasonal Temp Contractors, and a Mimic-guarded mailroom exposes a hostile buyout declaring Santa officially Naughty.',
    plannedDate: '2026-12-22',
    durationHours: 3,
    partyLevel: 5,
    tags: ['Holiday satire', 'Investigation', 'Festive combat'],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-spiked-eggnog',
      'quest-snda-break-deadlock',
    ],
    npcIds: [
      'npc-snda-clara-claus',
      'npc-snda-rudolph',
      'npc-snda-pippin-sugarplum',
      'npc-snda-barnaby-jingle',
      'npc-snda-trixie-flurry',
    ],
    factionIds: [
      'faction-snda-claus-llc',
      'faction-snda-reindeer-guild',
      'faction-snda-naughty-ledger',
    ],
    locationIds: [
      'location-snda-tinsel-town',
      'location-snda-cocoa-crumpet',
      'location-snda-sleigh-barn',
      'location-snda-candy-cane-bridge',
    ],
    encounterIds: [
      'encounter-snda-tannen-brawl',
      'encounter-snda-reindeer-stampede',
      'encounter-snda-gift-wrapped-ambush',
    ],
    clueIds: [
      'clue-snda-spiked-cocoa',
      'clue-snda-shredded-flight-plan',
      'clue-snda-brimstone-po',
      'clue-snda-naughty-stamp',
    ],
    handoutIds: [
      'handout-snda-temp-contract',
      'handout-snda-brimstone-po',
      'lore-snda-scaling-pacing',
      'lore-snda-random-shenanigans',
    ],
    plan: sndaSession1Plan,
  },
  {
    id: sndaSessionId(2),
    campaignId: SNDA_CAMPAIGN_ID,
    actId: ACT_2,
    number: 2,
    title: 'Picket Lines & Peppermint Sabotage',
    status: 'planned',
    summary:
      'December 23. Parley with striking Local 1225 elves and knit-vest polar bears, survive the weaponized Gift-Wrap Conveyors of Doom, expose VP Barnaby Jingle’s sabotage, and battle an overbaked Gingerbread Juggernaut.',
    plannedDate: '2026-12-23',
    durationHours: 3.5,
    partyLevel: 5,
    tags: ['Union parley', 'Complex trap', 'Pastry boss'],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-spiked-eggnog',
      'quest-snda-break-deadlock',
      'quest-snda-magna-claus',
    ],
    npcIds: [
      'npc-snda-pippin-sugarplum',
      'npc-snda-frostbite-gus',
      'npc-snda-barnaby-jingle',
      'npc-snda-greta-ginger',
      'npc-snda-major-nutcracker',
    ],
    factionIds: [
      'faction-snda-local-1225',
      'faction-snda-polar-docks',
      'faction-snda-naughty-ledger',
      'faction-snda-claus-llc',
    ],
    locationIds: [
      'location-snda-workshop-assembly',
      'location-snda-frostbite-bakery',
      'location-snda-polar-docks',
    ],
    encounterIds: [
      'encounter-snda-picket-parley',
      'encounter-snda-conveyor-trap',
      'encounter-snda-gingerbread-juggernaut',
    ],
    clueIds: [
      'clue-snda-barnaby-ledger',
      'clue-snda-hibernation-nog',
      'clue-snda-vault-blueprint',
      'clue-snda-magna-loophole',
    ],
    handoutIds: [
      'handout-snda-union-demands',
      'handout-snda-barnaby-ledger',
      'handout-snda-greta-contraptions',
      'lore-snda-corporate-structure',
    ],
    plan: sndaSession2Plan,
  },
  {
    id: sndaSessionId(3),
    campaignId: SNDA_CAMPAIGN_ID,
    actId: ACT_3,
    number: 3,
    title: 'Hostile Takeover at Midnight',
    status: 'draft',
    summary:
      'December 24, 10:00 PM. Breach Vault Zero’s Nutcracker security, crack Santa out of a looping musical snow-globe, wield Clause 12-B of the Magna Claus, and stop Bartholomew Kramp atop the Starlight Rotunda before midnight.',
    plannedDate: '2026-12-24',
    durationHours: 3.5,
    partyLevel: 5,
    tags: ['Finale', 'Boss battle', 'Holiday epilogue'],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-magna-claus',
      'quest-snda-stop-liquidation',
    ],
    npcIds: [
      'npc-snda-nicholas-claus',
      'npc-snda-bartholomew-kramp',
      'npc-snda-major-nutcracker',
      'npc-snda-clara-claus',
      'npc-snda-rudolph',
      'npc-snda-pippin-sugarplum',
      'npc-snda-frostbite-gus',
      'npc-snda-trixie-flurry',
    ],
    factionIds: [
      'faction-snda-naughty-ledger',
      'faction-snda-claus-llc',
      'faction-snda-local-1225',
      'faction-snda-reindeer-guild',
    ],
    locationIds: [
      'location-snda-vault-zero',
      'location-snda-starlight-rotunda',
    ],
    encounterIds: [
      'encounter-snda-nutcracker-checkpoint',
      'encounter-snda-midnight-liquidation',
    ],
    clueIds: ['clue-snda-naughty-stamp', 'clue-snda-magna-loophole'],
    handoutIds: [
      'handout-snda-magna-claus',
      'handout-snda-epilogue-rewards',
      'lore-snda-kramp-pitch-deck',
      'lore-snda-midnight-clock',
    ],
    plan: sndaSession3Plan,
  },
];
