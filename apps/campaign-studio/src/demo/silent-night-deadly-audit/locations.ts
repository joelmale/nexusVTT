import type { CampaignLocation } from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID } from './campaign';

const MAP = 'map-snda-north-pole';

export const sndaLocations: CampaignLocation[] = [
  {
    id: 'location-snda-north-pole-campus',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'North Pole Campus',
    type: 'region',
    shortDescription:
      'A snow-blanketed company town, clockwork toy foundry, and glacial observatory humming with holiday magic and labor tension.',
    description: [
      'Tucked beneath a perpetually shimmering aurora, the headquarters of Claus Logistics & Benevolence, LLC looks like a fairy-tale snow globe come to life—right up until you notice the union picket signs and the velvet-roped compliance checkpoints.',
      'Warm pine smoke, roasting chestnuts, and peppermint steam drift over cobbled lanes divided by a frozen turquoise creek and crowned by the soaring crystal spire of the Starlight Rotunda.',
    ],
    tags: ['North Pole', 'Festive fantasy', 'Company town'],
    mapId: MAP,
    npcIds: [
      'npc-snda-clara-claus',
      'npc-snda-nicholas-claus',
      'npc-snda-bartholomew-kramp',
    ],
    factionIds: [
      'faction-snda-claus-llc',
      'faction-snda-local-1225',
      'faction-snda-naughty-ledger',
      'faction-snda-reindeer-guild',
      'faction-snda-polar-docks',
    ],
    encounterIds: [],
    questIds: ['quest-snda-find-big-guy', 'quest-snda-stop-liquidation'],
    handoutIds: ['lore-snda-scaling-pacing', 'lore-snda-corporate-structure'],
    notes:
      'Top-level campaign region. Use the nine pinned campus landmarks for individual scenes across Nights I–III.',
  },
  {
    id: 'location-snda-tinsel-town',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Tinsel Town Square',
    type: 'district',
    shortDescription:
      'Snowy market plaza centered on a 30-foot glowing evergreen tree—currently uprooting itself in a festive rage.',
    overview:
      'Lantern-lit timber stalls line a circular cobblestone square smelling of clove, pine sap, and singed tinsel.',
    description: [
      'Normally the cheeriest plaza in the Arctic Circle, Tinsel Town Square is currently in mild pandemonium: enchanted fairy lights crackle like downed power lines, carolers brandish picket pamphlets, and the centerpiece Yule evergreens have developed aggressive opinions about foot traffic.',
      'A brass kiosk near the fountain displays Kramp’s newly nailed "Notice of Pending Holiday Restructuring."',
    ],
    tags: ['Plaza', 'Session 1', 'Festive chaos'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-tinsel-town',
    npcIds: [
      'npc-snda-clara-claus',
      'npc-snda-barnaby-jingle',
      'npc-snda-trixie-flurry',
    ],
    factionIds: ['faction-snda-claus-llc', 'faction-snda-naughty-ledger'],
    encounterIds: ['encounter-snda-tannen-brawl'],
    questIds: ['quest-snda-find-big-guy'],
    handoutIds: ['lore-snda-random-shenanigans'],
    sceneTemplateId: 'scene-snda-tinsel-town-arrival',
    notes:
      'Session 1 opens right here with O Tannen-Brawl. Let Trixie Flurry escape or surrender for easy comedic exposition.',
  },
  {
    id: 'location-snda-cocoa-crumpet',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'The Cocoa & Crumpet Inn',
    type: 'tavern',
    shortDescription:
      'A roaring-hearth tavern serving bottomless peppermint cocoa, tactical ginger snaps, and emergency temp contracts.',
    description: [
      'Heavy oak beams hang with dried orange slices and copper kettles. A fireplace big enough to roast a winter wolf keeps the snowmelt sizzling off adventurers’ boots.',
      'Mrs. Clara Claus has commandeered the corner booth as her war room, pinning yarn between employee headshots and sleigh manifests while glaring at anyone who suggests cancelling Christmas.',
    ],
    tags: ['Tavern', 'Safe house', 'Short rest'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-cocoa-crumpet',
    npcIds: ['npc-snda-clara-claus'],
    factionIds: ['faction-snda-claus-llc'],
    encounterIds: [],
    questIds: ['quest-snda-find-big-guy'],
    handoutIds: ['handout-snda-temp-contract'],
    sceneTemplateId: 'scene-snda-cocoa-briefing',
    notes:
      'The party’s safe base between Nights I, II, and III. Short and long rests here always include warm blankets and spiced biscuits.',
  },
  {
    id: 'location-snda-sleigh-barn',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Sleigh Barn & Flight Deck',
    type: 'landmark',
    shortDescription:
      'An arched cedar hangar and plowed icy runway where the Starlight Sleigh sits stripped and Rudolph fumes.',
    description: [
      'Smells of hay, leather polish, ozone, and leftover eggnog. Nine plush reindeer stalls flank a polished red sleigh whose hood stands propped open—missing its glowing Starlight Carburetor.',
      'In the back mailroom, towering stacks of wish lists surround two suspiciously tidy gold-bowed parcels that breathe softly when nobody is looking.',
    ],
    tags: ['Investigation', 'Sleigh', 'Session 1'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-sleigh-barn',
    npcIds: [
      'npc-snda-rudolph',
      'npc-snda-pippin-sugarplum',
      'npc-snda-nicholas-claus',
    ],
    factionIds: ['faction-snda-reindeer-guild', 'faction-snda-claus-llc'],
    encounterIds: ['encounter-snda-gift-wrapped-ambush'],
    questIds: ['quest-snda-find-big-guy', 'quest-snda-spiked-eggnog'],
    handoutIds: ['handout-snda-brimstone-po'],
    sceneTemplateId: 'scene-snda-sleigh-barn-crime',
    notes:
      'Key clues here: Santa’s spiked cocoa mug, the missing Starlight Carburetor, and the Mimic-guarded Brimstone Purchase Order.',
  },
  {
    id: 'location-snda-candy-cane-bridge',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Candy-Cane Bridge',
    type: 'landmark',
    shortDescription:
      'A red-and-white striped stone arch spanning the frozen Peppermint Creek between village and factory.',
    description: [
      'Carved marble swirled with crimson quartz arcs gracefully above the icy creek. Frosted brass lampposts hum with faint starlight—and someone has clamped a high-pitched compliance whistle to the keystone.',
    ],
    tags: ['Bridge', 'Hazard', 'Crossing'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-candy-cane-bridge',
    npcIds: ['npc-snda-rudolph'],
    factionIds: ['faction-snda-reindeer-guild'],
    encounterIds: ['encounter-snda-reindeer-stampede'],
    questIds: [],
    handoutIds: [],
    notes:
      'Site of the optional Reindeer Stampede crossing encounter. Great pace-changer if Session 1 or 2 needs extra kinetic energy.',
  },
  {
    id: 'location-snda-workshop-assembly',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Workshop Assembly Floor',
    type: 'dungeon',
    shortDescription:
      'A sprawling Victorian clockwork toy factory barricaded by striking elves and rigged with runaway gift-wrap belts.',
    description: [
      'Soaring brick arches, ticking brass gear-walls, and candy-striped smokestacks tower over three tiers of wooden workbenches and conveyor lines.',
      'Outside the iron doors, Local 1225 elves warm their hands over marshmallow braziers while an agonizingly upbeat harpsichord loop of "Jingle Bells" blares from a locked ceiling speaker.',
    ],
    tags: ['Factory', 'Union strike', 'Session 2'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-workshop-assembly',
    npcIds: [
      'npc-snda-pippin-sugarplum',
      'npc-snda-barnaby-jingle',
      'npc-snda-major-nutcracker',
      'npc-snda-frostbite-gus',
    ],
    factionIds: ['faction-snda-local-1225', 'faction-snda-naughty-ledger'],
    encounterIds: [
      'encounter-snda-picket-parley',
      'encounter-snda-conveyor-trap',
    ],
    questIds: ['quest-snda-break-deadlock'],
    handoutIds: ['handout-snda-union-demands', 'lore-snda-random-shenanigans'],
    sceneTemplateId: 'scene-snda-workshop-picket',
    notes:
      'Hosts the Session 2 Picket Line Parley and the Gift-Wrap Conveyors of Doom trap.',
  },
  {
    id: 'location-snda-frostbite-bakery',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'The Frost-Bite Bakery',
    type: 'landmark',
    shortDescription:
      'A frosted gingerbread-and-brick pastry laboratory hiding Barnaby’s secret locker, molten caramel floors, and a tunnel to Vault Zero.',
    description: [
      'Giant brick hearths glow amber beneath eaves piped with real enchanted icing. Copper vats of eggnog and cranberry aspic bubble alongside racks of experimental holiday treats.',
      'Behind Oven #3, a cold draft leaks through a disguised peppermint-brick hatch leading straight beneath Glacier Spire.',
    ],
    tags: ['Bakery', 'Boss arena', 'Session 2'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-frostbite-bakery',
    npcIds: ['npc-snda-greta-ginger', 'npc-snda-barnaby-jingle'],
    factionIds: ['faction-snda-claus-llc', 'faction-snda-local-1225'],
    encounterIds: ['encounter-snda-gingerbread-juggernaut'],
    questIds: ['quest-snda-spiked-eggnog', 'quest-snda-magna-claus'],
    handoutIds: [
      'handout-snda-barnaby-ledger',
      'handout-snda-greta-contraptions',
    ],
    sceneTemplateId: 'scene-snda-bakery-showdown',
    notes:
      'Session 2 climax. Recover Barnaby’s ledger, the Starlight Carburetor, Greta’s gadgets, and the cooling tunnel entrance here.',
  },
  {
    id: 'location-snda-polar-docks',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Polar Loading Docks',
    type: 'district',
    shortDescription:
      'Icy timber piers worked by awakened polar bears in knit vests, hiding a heavy freight lift into Vault Zero.',
    description: [
      'Pack ice clinks gently against stout wooden pilings stacked with crates of raw peppermint ore, cocoa beans, and imported cedar. Awakened polar bears toss thousand-pound pallets with practiced ease and sip steaming mugs of salted salmon broth.',
    ],
    tags: ['Docks', 'Polar bears', 'Shortcut'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-polar-docks',
    npcIds: ['npc-snda-frostbite-gus'],
    factionIds: ['faction-snda-polar-docks'],
    encounterIds: ['encounter-snda-picket-parley'],
    questIds: ['quest-snda-break-deadlock'],
    handoutIds: [],
    notes:
      'Optional Session 2/3 infiltration route. Winning Gus’s backing unlocks the quiet freight elevator straight to Vault Zero.',
  },
  {
    id: 'location-snda-vault-zero',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Vault Zero (The Naughty-List Archive)',
    type: 'dungeon',
    shortDescription:
      'Glacial iron doors housing corporate Nutcracker security, centuries of Naughty/Nice ledgers, and Santa’s snow-globe prison.',
    description: [
      'Carved straight into the blue heart of the glacier, Vault Zero combines sterile corporate marble reception desks with towering shelves of brass-bound holiday ledgers.',
      'In the inner containment chamber, a six-foot crystalline snow-globe sits on a wind-up pedestal, playing a tinny harpsichord loop of "Jingle Bells" while an exasperated Nicholas Claus taps on the glass.',
    ],
    tags: ['Vault', 'Rescue', 'Session 3'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-vault-zero',
    npcIds: [
      'npc-snda-nicholas-claus',
      'npc-snda-major-nutcracker',
      'npc-snda-bartholomew-kramp',
      'npc-snda-trixie-flurry',
    ],
    factionIds: ['faction-snda-naughty-ledger'],
    encounterIds: ['encounter-snda-nutcracker-checkpoint'],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-magna-claus',
      'quest-snda-stop-liquidation',
    ],
    handoutIds: ['handout-snda-magna-claus', 'lore-snda-midnight-clock'],
    sceneTemplateId: 'scene-snda-vault-zero-rescue',
    notes:
      'Session 3 infiltration and rescue. Both Santa and the Magna Claus Charter (Clause 12-B) are held here.',
  },
  {
    id: 'location-snda-starlight-rotunda',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'The Starlight Rotunda',
    type: 'landmark',
    shortDescription:
      'A golden glass-domed observatory crowning Glacier Spire, where the Yule Star burns above a roaring blizzard.',
    description: [
      'A winding stone stair climbs the snowy crag to a circular brass-and-glass dome open to the emerald aurora. At its center hovers the Yule Star—a warm miniature sun currently shackled in obsidian audit-chains and crackling with frost.',
      'Around the perimeter, giant brass clock gears count down the final minutes to midnight while twin coal chutes gape over the snowfields below.',
    ],
    tags: ['Observatory', 'Finale arena', 'Session 3'],
    parentLocationId: 'location-snda-north-pole-campus',
    mapId: MAP,
    pinId: 'pin-snda-starlight-rotunda',
    npcIds: [
      'npc-snda-bartholomew-kramp',
      'npc-snda-clara-claus',
      'npc-snda-nicholas-claus',
      'npc-snda-pippin-sugarplum',
      'npc-snda-rudolph',
    ],
    factionIds: ['faction-snda-naughty-ledger', 'faction-snda-claus-llc'],
    encounterIds: ['encounter-snda-midnight-liquidation'],
    questIds: ['quest-snda-magna-claus', 'quest-snda-stop-liquidation'],
    handoutIds: [
      'handout-snda-epilogue-rewards',
      'lore-snda-kramp-pitch-deck',
      'lore-snda-midnight-clock',
    ],
    sceneTemplateId: 'scene-snda-rotunda-climax',
    notes:
      'Session 3 final boss battle and epilogue launch point. Track the 5-charge Yule Star Siphon visibly.',
  },
];
