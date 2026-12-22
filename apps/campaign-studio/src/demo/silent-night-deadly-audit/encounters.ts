import type { CampaignEncounter } from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID, sndaSessionId } from './campaign';

export const sndaEncounters: CampaignEncounter[] = [
  // Session 1: The Night the Cocoa Went Cold
  {
    id: 'encounter-snda-tannen-brawl',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'O Tannen-Brawl',
    kind: 'combat-hazard',
    difficulty: 'moderate',
    composition: [
      {
        name: 'Awakened Tree',
        count: 2,
        ruleset: '2014-srd',
        role: 'Over-decorated Yule evergreens draped in cursed fairy lights that slam anyone humming out of tune.',
      },
      {
        name: 'Ice Mephit',
        count: 2,
        ruleset: '2014-srd',
        role: 'Snow-globe gremlins (including Trixie Flurry) pelting carolers with frosted baubles from the branches.',
      },
      {
        name: 'Live tinsel garlands',
        count: 1,
        ruleset: 'custom',
        role: 'Sparking festoon cords stretch across the square: moving through them triggers a DC 13 Dexterity save or 2d6 lightning damage and speed halved until the end of the turn.',
        nonCreature: true,
      },
    ],
    trigger:
      'As the party steps into Tinsel Town Square, the plaza’s prize 30-foot evergreen uproots itself with a thunderous jingle and hurls a wreath at a fleeing elf.',
    intendedUse:
      'Session 1 cold-open action scene. Sets the tongue-in-cheek tone immediately and lets players capture or spare Trixie Flurry for early gossip about Kramp.',
    sessionIds: [sndaSessionId(1)],
    locationIds: ['location-snda-tinsel-town'],
    factionIds: ['faction-snda-naughty-ledger'],
    tactics:
      'The Awakened Trees march toward the loudest or most armored hero, shaking loose glass ornaments (difficult terrain in a 10-foot radius). The Ice Mephits stay aloft using Fog Cloud and Frost Breath; if both trees fall, Trixie Flurry surrenders and offers to trade gossip for a shiny bauble.',
    rulesetNotes:
      'Balanced Moderate for four level 5 characters (2,200 adjusted XP). For three players, drop one Ice Mephit. Remember Awakened Trees have vulnerability to fire—let clever players ignite the dry tinsel for dramatic effect!',
  },
  {
    id: 'encounter-snda-reindeer-stampede',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Stampede on Candy-Cane Bridge',
    kind: 'combat-exploration',
    difficulty: 'low',
    composition: [
      {
        name: 'Giant Elk',
        count: 2,
        ruleset: '2014-srd',
        role: 'Blitzen and Donner, spooked by a high-pitched corporate compliance whistle and charging blindly across the icy span.',
      },
      {
        name: 'Black ice & peppermint rails',
        count: 1,
        ruleset: 'custom',
        role: 'Bridge surface requires DC 12 Acrobatics when dashing; slipping slides a creature 10 feet toward the frozen creek.',
        nonCreature: true,
      },
    ],
    trigger:
      'Optional crossing hazard between Tinsel Town Square and the Sleigh Barn (or on the way to the Workshop in Session 2).',
    intendedUse:
      'Optional non-lethal set piece that rewards creative problem-solving, Animal Handling, or Speak with Animals instead of brute force.',
    sessionIds: [sndaSessionId(1)],
    locationIds: ['location-snda-candy-cane-bridge'],
    factionIds: ['faction-snda-reindeer-guild'],
    tactics:
      'The reindeer charge in straight lines down the bridge, trying to knock obstacles aside rather than kill. Three successes (Animal Handling DC 13, offering spiced carrots, or destroying the whistling snow-globe beacon attached to the bridge arch with AC 12, 10 HP) calms both reindeer immediately.',
    rulesetNotes:
      'Keep damage non-lethal if the reindeer down someone—Rudolph will be furious if the party actually slays his coworkers. Calming them earns +1 favor with the Reindeer Flight Guild.',
  },
  {
    id: 'encounter-snda-gift-wrapped-ambush',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Gift-Wrapped Ambush',
    kind: 'combat',
    difficulty: 'moderate',
    composition: [
      {
        name: 'Mimic',
        count: 2,
        ruleset: '2014-srd',
        role: 'Two suspiciously immaculate velvet-and-gold-foil present boxes tagged "DO NOT OPEN UNTIL AUDIT" hiding the Brimstone Purchase Order.',
      },
      {
        name: 'Rug of Smothering',
        count: 1,
        ruleset: '2014-srd',
        role: 'A 30-foot roll of sentient gold-foil gift wrap that unspools from the mailroom rack to bow-tie intruders.',
      },
    ],
    trigger:
      'The party inspects the Sleigh Barn mailroom to pull the tampered shipping manifest and touches the glowing gold-bowed parcels.',
    intendedUse:
      'Session 1 investigation climax. Rewards Perception/Investigation DC 14 (noticing the ribbon breathing) with avoiding surprise and yields the Brimstone Purchase Order.',
    sessionIds: [sndaSessionId(1)],
    locationIds: ['location-snda-sleigh-barn'],
    factionIds: ['faction-snda-naughty-ledger'],
    tactics:
      'The Mimics wait until a hero unties a ribbon, then adhere and bite. The Rug of Smothering drops from the ceiling rafters onto the backline caster, attempting to wrap them like a festive ham. All three fight to the death; slashing the larger Mimic spills out the unburned Brimstone Purchase Order.',
    rulesetNotes:
      'Punchy Moderate for four level 5 characters (2,700 adjusted XP). For three players, omit the Rug of Smothering or reduce each Mimic to 45 HP. Remember Damage Transfer on the Rug of Smothering!',
  },

  // Session 2: Picket Lines & Peppermint Sabotage
  {
    id: 'encounter-snda-picket-parley',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Picket Line Parley',
    kind: 'social',
    difficulty: 'moderate',
    composition: [
      {
        name: 'Scout',
        count: 2,
        ruleset: '2014-srd',
        role: 'Pippin Sugarplum and a Local 1225 picket captain perched atop a barricade of oversized candy canes.',
      },
      {
        name: 'Polar Bear',
        count: 1,
        ruleset: '2014-srd',
        role: 'Frostbite Gus, Dockworkers Foreman, leaning on a clipboard and wearing a tiny knit vest.',
      },
      {
        name: 'Noble',
        count: 1,
        ruleset: '2014-srd',
        role: 'Barnaby Jingle, smiling too wide behind a clipboard while secretly trying to provoke the party into breaking the picket.',
      },
    ],
    trigger:
      'The party reaches the barricaded double doors of the Workshop Assembly Floor on December 23.',
    intendedUse:
      'Session 2 social centerpiece. Players decide whether to broker a genuine labor accord, expose Barnaby’s double-dealing, or slip past via the Polar Docks freight lift.',
    sessionIds: [sndaSessionId(2)],
    locationIds: [
      'location-snda-workshop-assembly',
      'location-snda-polar-docks',
    ],
    factionIds: [
      'faction-snda-local-1225',
      'faction-snda-polar-docks',
      'faction-snda-claus-llc',
    ],
    tactics:
      'Run a three-success social challenge (Persuasion, Insight, Performance, or Intimidation, DC 14). Showing the Brimstone Purchase Order grants automatic advantage. Three successes before two failures wins Local 1225 and Polar Bear support for Session 3, plus the key to the Assembly Floor. Failing means the elves refuse to open the main doors and the party must sneak through the boiler vents or cut a deal with Frostbite Gus.',
    rulesetNotes:
      'Barnaby flees toward the Frost-Bite Bakery the moment anyone scores an Insight DC 14 on his forged budget cuts. Avoid turning this into a brawl with the elves unless the party attacks first.',
  },
  {
    id: 'encounter-snda-conveyor-trap',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Gift-Wrap Conveyors of Doom',
    kind: 'trap',
    difficulty: 'moderate',
    composition: [
      {
        name: 'Runaway assembly belt',
        count: 1,
        ruleset: 'custom',
        role: 'Sabotaged sorting line with ribbon snares, wax-seal stampers, and a malfunctioning Naughty/Nice Scanner.',
        nonCreature: true,
      },
    ],
    trigger:
      'Barnaby flips the "Holiday Rush Overdrive" switch as he retreats across the Assembly Floor toward the Frost-Bite Bakery.',
    intendedUse:
      'Session 2 dynamic skill-and-trap challenge. Pure slapstick action where the party races moving belts, dodges giant bow-staplers, and answers the Naughty/Nice Scanner’s absurd moral pop-quizzes.',
    sessionIds: [sndaSessionId(2)],
    locationIds: ['location-snda-workshop-assembly'],
    factionIds: ['faction-snda-naughty-ledger'],
    tactics:
      'Run in initiative order over a 90-foot conveyor floor. Each round at initiative 20, belts push everyone 20 feet backward; at initiative 10, the Naughty/Nice Scanner fires a stun beam unless the target confesses one minor embarrassing fib aloud (roleplay bypass!). Disabling three control relays (or reaching the Emergency Marshmallow Breaker at the far end) shuts the floor down.',
    rulesetNotes:
      'Complex trap tailored for level 5 PCs. Award Inspiration to any player who gives a hilariously honest confession to the Naughty/Nice Scanner.',
    trapDetails: {
      complexity: 'complex',
      detectionDc: 14,
      disarmDc: 15,
      trigger:
        'Stepping onto the Assembly Floor while the Holiday Rush Overdrive lever is locked down.',
      initiativeOrTimer:
        'Initiative 20 (belt surge + ribbon snares) and Initiative 10 (Naughty/Nice Scanner beam).',
      saveOrAttack: 'DC 14 Dexterity save (ribbons) or DC 14 Wisdom save (scanner)',
      effect:
        'Ribbon snares deal 3d6 slashing damage and restrain (escape DC 14); the Naughty/Nice Scanner deals 3d8 psychic damage and stamps a glowing red "NAUGHTY" sticker on the victim’s forehead.',
      countermeasures:
        'Thieves’ Tools or Arcana DC 15 disables one of three control relays (or Athletics DC 15 jams the drive gears with a candy-cane beam). Confessing a petty truth aloud grants automatic success against the Scanner for 1 round.',
      reset: 'Continuous until all 3 relays are disabled or the far-end breaker is pulled.',
    },
  },
  {
    id: 'encounter-snda-gingerbread-juggernaut',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Gingerbread Juggernaut & Cranberry Ooze',
    kind: 'combat-hazard',
    difficulty: 'high',
    composition: [
      {
        name: 'Flesh Golem',
        count: 1,
        ruleset: '2014-srd',
        role: 'Greta’s prize 11-foot Gingerbread Prototype, overbaked to concrete hardness and animated by Barnaby with rogue frosting runes.',
      },
      {
        name: 'Gelatinous Cube',
        count: 1,
        ruleset: '2014-srd',
        role: 'A jiggly, translucent 10-foot cube of Sentient Cranberry Aspic spilled from the broken gala catering vat, filled with suspended candied pecans.',
      },
      {
        name: 'Boiling caramel spills',
        count: 1,
        ruleset: 'custom',
        role: 'Three 10-foot puddles of molten caramel: difficult terrain; starting a turn inside deals 2d6 fire damage and reduces speed by 10 feet.',
        nonCreature: true,
      },
    ],
    trigger:
      'Cornered in the Frost-Bite Bakery, Barnaby slams open the Grand Hearth doors, unleashing the Gingerbread Juggernaut and knocking over the cranberry vat before bolting down the cooling tunnel.',
    intendedUse:
      'Session 2 climax fight. A memorable, hilarious boss battle with rich tactical terrain—and Greta shouts tips about the golem’s "Aversion to Fire" (it hates being burnt any further!).',
    sessionIds: [sndaSessionId(2)],
    locationIds: ['location-snda-frostbite-bakery'],
    factionIds: ['faction-snda-naughty-ledger'],
    tactics:
      'The Gingerbread Juggernaut (Flesh Golem) charges straight through the caramel puddles—wait, it has Aversion to Fire, so fire damage gives it disadvantage on attacks and ability checks! The Cranberry Ooze (Gelatinous Cube) oozes down the narrow pastry aisle trying to engulf anyone flanking the golem. Remember: Flesh Golems are immune to nonmagical bludgeoning/piercing/slashing unless adamantine, so Greta tosses the party her +1 Fruitcake Brick and Magic Piping Bag if anyone lacks a magic weapon.',
    rulesetNotes:
      'High difficulty for four level 5 characters (3,375 adjusted XP). For three players, start the Gelatinous Cube at 55 HP or have it enter on Round 2. Note lightning damage heals the Flesh Golem ("static sugar charge!"), so telegraph sparks jumping off its gumdrop buttons.',
  },

  // Session 3: Hostile Takeover at Midnight
  {
    id: 'encounter-snda-nutcracker-checkpoint',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Nutcracker Checkpoint',
    kind: 'combat-exploration',
    difficulty: 'moderate',
    composition: [
      {
        name: 'Animated Armor',
        count: 2,
        ruleset: '2014-srd',
        role: 'Major Nutcracker VII and his wooden deputy, patrolling Vault Zero’s obsidian reception desk with painted grins and halberds.',
      },
      {
        name: 'Flying Sword',
        count: 2,
        ruleset: '2014-srd',
        role: 'A pair of enchanted razor-edged figure skates hovering beside the security turnstile.',
      },
      {
        name: 'Winter Wolf',
        count: 1,
        ruleset: '2014-srd',
        role: 'Chilly, Bartholomew Kramp’s impeccably groomed corporate guard hound wearing a tiny red tie.',
      },
    ],
    trigger:
      'The party emerges from the bakery cooling tunnel (or Polar Bear freight lift) into the lobby of Vault Zero on Christmas Eve at 10:30 PM.',
    intendedUse:
      'Session 3 opener. Can be fought straight-up, bypassed with Barnaby’s stolen keycard + a forged Form 1225-C (Deception/Persuasion DC 15 against Major Nutcracker VII’s literal programming), or distracted if Polar Bear Dockworkers cause a delivery jam.',
    sessionIds: [sndaSessionId(3)],
    locationIds: ['location-snda-vault-zero'],
    factionIds: ['faction-snda-naughty-ledger'],
    tactics:
      'Major Nutcracker VII demands to see visitor badges first. If combat starts, the Animated Armors lock down the vault doorway while Chilly uses Cold Breath on clustered intruders and the Flying Skates harass backline casters. Defeating or bypassing them grants access to Santa’s Snow-Globe and the Magna Claus Archive.',
    rulesetNotes:
      'Moderate for four level 5 characters (2,400 adjusted XP). For three players, omit the two Flying Swords. If the party recruited Frostbite Gus, his bears lock the lobby turnstile and remove one Animated Armor.',
  },
  {
    id: 'encounter-snda-midnight-liquidation',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Midnight Liquidation of Bartholomew Kramp',
    kind: 'combat-hazard',
    difficulty: 'high',
    composition: [
      {
        name: 'Oni',
        count: 1,
        ruleset: '2014-srd',
        role: 'Bartholomew Kramp in his full eight-foot horned pinstripe glory, wielding a candy-cane glaive and siphoning the Yule Star.',
      },
      {
        name: 'Animated Armor',
        count: 2,
        ruleset: '2014-srd',
        role: 'Elite Nutcracker Bodyguards defending the Yule Star siphon pylons.',
      },
      {
        name: 'Ice Mephit',
        count: 2,
        ruleset: '2014-srd',
        role: 'Snarky Audit Gremlins fluttering around the glass dome, chucking glowing lumps of subscription coal.',
      },
      {
        name: 'Yule Star Siphon',
        count: 1,
        ruleset: 'custom',
        role: 'Lair action on initiative 20: Kramp channels a 15-foot cold burst (DC 14 Con save, 3d6 cold damage) OR siphons 1 charge from the Yule Star (5 charges completes the liquidation!). Smashing either crystal pylon (AC 14, 25 HP) breaks the siphon.',
        nonCreature: true,
      },
      {
        name: 'Midnight Clock Chimes',
        count: 1,
        ruleset: 'custom',
        role: 'Lair action on initiative 10: A massive brass bell tolls beneath the dome—every creature within 15 feet of the center must pass a DC 13 Strength save or be knocked prone as coal chutes open around the rim.',
        nonCreature: true,
      },
    ],
    trigger:
      'At 11:45 PM, the party bursts onto the glass-domed Starlight Rotunda atop Glacier Spire as Kramp begins the final buyout chant.',
    intendedUse:
      'Grand Session 3 finale! Combines tactical combat, a dramatic 5-round midnight countdown, faction ally payoffs, and a hilarious legal-loophole mechanic.',
    sessionIds: [sndaSessionId(3)],
    locationIds: ['location-snda-starlight-rotunda'],
    factionIds: ['faction-snda-naughty-ledger', 'faction-snda-claus-llc'],
    tactics:
      'Kramp monologues in corporate jargon while flying between the siphon pylons. Telegraph his Cone of Cold (1/day) one round early with swirling frost around his briefcase so level 5 PCs can scatter! If a player recites Clause 12-B of the Magna Claus Charter as an action, Kramp suffers psychic backlash (3d6 psychic damage), loses his Regeneration until the end of his next turn, and must succeed on a DC 15 Wisdom save or drop concentration/invisibility as magical red tape binds his horns. Below 25 HP, Kramp attempts to negotiate an "amicable merger" or escape via Gaseous Form.',
    rulesetNotes:
      'High/Deadly finale for four level 5 characters. Ally payoffs balance the fight: Local 1225 elves dismantle one Animated Armor; Rudolph’s herd airlifts the party past the outer stairwell and removes the second Animated Armor; freed Santa grants every PC 15 temporary HP ("Ho-Ho-Heroism!") on Round 1. For three players without allies, omit both Animated Armors and cap Kramp’s Cone of Cold at 6d8.',
  },
];
