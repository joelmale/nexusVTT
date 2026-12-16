import type { CampaignNpc } from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID, sndaSessionId } from './campaign';

export const sndaNpcs: CampaignNpc[] = [
  {
    id: 'npc-snda-clara-claus',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Mrs. Clara Claus',
    role: 'Workshop Quartermaster, retired barbarian, and the party’s patron',
    ancestry: 'Human',
    factionIds: ['faction-snda-claus-llc'],
    motivation:
      'Rescue her husband, keep the sleigh schedule intact, and avoid legally pulverizing Bartholomew Kramp until the audit paperwork is voided.',
    relationship:
      'Warm as fresh gingerbread until someone threatens her elves, at which point she hefts a cast-iron rolling pin with terrifying poise. Pays fairly in gold, hot cocoa, and overtime bonuses.',
    locationIds: [
      'location-snda-cocoa-crumpet',
      'location-snda-tinsel-town',
      'location-snda-starlight-rotunda',
    ],
    sessionIds: [sndaSessionId(1), sndaSessionId(2), sndaSessionId(3)],
    portraitFallback: 'CC',
    tags: ['Patron', 'Retired barbarian', 'Bakes tactical cookies'],
    statBlockRef: { slug: 'veteran', ruleset: '2014' },
    combatSummary: { hp: 58, maxHp: 58, ac: 17, cr: '3' },
  },
  {
    id: 'npc-snda-nicholas-claus',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Nicholas "Santa" Claus',
    role: 'Founder & Chief Gift Officer (currently missing in a snow-globe)',
    ancestry: 'Human (Fey-touched)',
    factionIds: ['faction-snda-claus-llc', 'faction-snda-reindeer-guild'],
    motivation:
      'Deliver every single gift on Midwinter Eve—and apologize profusely to Local 1225 once he learns what Barnaby Jingle cut from the budget behind his back.',
    relationship:
      'Jolly, booming, and mildly driven up the wall by forty-eight hours of looping harpsichord "Jingle Bells" inside Vault Zero’s containment snow-globe.',
    locationIds: [
      'location-snda-vault-zero',
      'location-snda-starlight-rotunda',
      'location-snda-sleigh-barn',
    ],
    sessionIds: [sndaSessionId(3)],
    portraitFallback: 'NC',
    tags: ['Missing VIP', 'Founder', 'Surprisingly good at chimneys'],
    statBlockRef: { slug: 'noble', ruleset: '2014' },
    combatSummary: { hp: 9, maxHp: 9, ac: 15, cr: '1/8' },
  },
  {
    id: 'npc-snda-bartholomew-kramp',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Bartholomew Kramp',
    role: 'Chief Compliance Officer of Naughty Ledger Capital; the villain',
    ancestry: 'Oni',
    factionIds: ['faction-snda-naughty-ledger'],
    motivation:
      'Liquidate Claus Logistics at midnight, drain the Yule Star, and launch "Coal-as-a-Service"—a recurring monthly subscription where good behavior costs extra.',
    relationship:
      'Eight feet tall in a tailored charcoal pinstripe suit with polished obsidian horns and a candy-cane-striped glaive. Speaks entirely in serene corporate buzzwords while freezing people solid.',
    locationIds: [
      'location-snda-vault-zero',
      'location-snda-starlight-rotunda',
      'location-snda-tinsel-town',
    ],
    sessionIds: [sndaSessionId(1), sndaSessionId(3)],
    portraitFallback: 'BK',
    tags: ['Villain', 'Oni venture capitalist', 'Hates overtime'],
    statBlockRef: { slug: 'oni', ruleset: '2014' },
    combatSummary: { hp: 110, maxHp: 110, ac: 16, cr: '7' },
  },
  {
    id: 'npc-snda-barnaby-jingle',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Barnaby Jingle',
    role: 'VP of Holiday Logistics & HR; the inside saboteur',
    ancestry: 'Deep Gnome (Svirfneblin)',
    factionIds: ['faction-snda-claus-llc', 'faction-snda-naughty-ledger'],
    motivation:
      'Secure his promised golden parachute (and a beachfront condo in the Elemental Plane of Fire) by stalling the Workshop until midnight.',
    relationship:
      'Aggressively chipper, wears a jingling lanyard, and insists everything is "just a seasonal synergy pivot." Spiked Santa’s cocoa with Hibernation Nog and stamped his Naughty-List reclassification.',
    locationIds: [
      'location-snda-tinsel-town',
      'location-snda-workshop-assembly',
      'location-snda-frostbite-bakery',
    ],
    sessionIds: [sndaSessionId(1), sndaSessionId(2)],
    portraitFallback: 'BJ',
    tags: ['Traitor', 'HR menace', 'Has the vault keycard'],
    statBlockRef: { slug: 'spy', ruleset: '2014' },
    combatSummary: { hp: 27, maxHp: 27, ac: 12, cr: '1' },
  },
  {
    id: 'npc-snda-pippin-sugarplum',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Pippin Sugarplum',
    role: 'Union Steward of Tinsel & Toymakers Local 1225',
    ancestry: 'Gnome',
    factionIds: ['faction-snda-local-1225'],
    motivation:
      'Win dental coverage, mandatory cocoa breaks, and a permanent ban on 24/7 festive Muzak—without actually ruining Christmas for the kids.',
    relationship:
      'Fierce, exhausted, and wearing a pointed hat pinned with union buttons. Suspicious of "Temp Contractors" at first, but becomes the party’s sharpest tactical ally once they prove they are not Kramp’s strikebreakers.',
    locationIds: [
      'location-snda-sleigh-barn',
      'location-snda-workshop-assembly',
      'location-snda-starlight-rotunda',
    ],
    sessionIds: [sndaSessionId(1), sndaSessionId(2), sndaSessionId(3)],
    portraitFallback: 'PS',
    tags: ['Union steward', 'Possible ally', 'Knows every vent'],
    statBlockRef: { slug: 'scout', ruleset: '2014' },
    combatSummary: { hp: 16, maxHp: 16, ac: 13, cr: '1/2' },
  },
  {
    id: 'npc-snda-rudolph',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Rudolph "Red" Antler',
    role: 'Senior Sleigh Navigator & Whistleblower',
    ancestry: 'Awakened Reindeer (Giant Elk)',
    factionIds: ['faction-snda-reindeer-guild', 'faction-snda-claus-llc'],
    motivation:
      'Protect the herd, expose who stole the Sleigh’s Starlight Carburetor, and get his glow-nose insurance reinstated.',
    relationship:
      'Speaks through an enchanted brass collar in a gravelly noir-detective cadence. His nose blinks Morse code when he is nervous, and he saw Barnaby near the cocoa urn on the night Santa vanished.',
    locationIds: [
      'location-snda-sleigh-barn',
      'location-snda-candy-cane-bridge',
      'location-snda-starlight-rotunda',
    ],
    sessionIds: [sndaSessionId(1), sndaSessionId(3)],
    portraitFallback: 'RA',
    tags: ['Whistleblower', 'Noir reindeer', 'Sleigh ace'],
    statBlockRef: { slug: 'giant-elk', ruleset: '2014' },
    combatSummary: { hp: 42, maxHp: 42, ac: 14, cr: '2' },
  },
  {
    id: 'npc-snda-frostbite-gus',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Frostbite Gus',
    role: 'Foreman of the Polar Bear Loading Dock Crew',
    ancestry: 'Awakened Polar Bear',
    factionIds: ['faction-snda-polar-docks'],
    motivation:
      'Keep the freight lifts moving, defend his crew’s salmon-and-peppermint rations, and stay out of elf office politics until someone threatens the docks.',
    relationship:
      'Nine hundred pounds of white fur wearing a tiny knit vest and holding a clipboard. Gruff, practical, and easily won over by honest dealing or a round of spiced herring.',
    locationIds: [
      'location-snda-polar-docks',
      'location-snda-workshop-assembly',
    ],
    sessionIds: [sndaSessionId(2), sndaSessionId(3)],
    portraitFallback: 'FG',
    tags: ['Dock foreman', 'Polar bear in a vest', 'Controls freight lift'],
    statBlockRef: { slug: 'polar-bear', ruleset: '2014' },
    combatSummary: { hp: 42, maxHp: 42, ac: 12, cr: '2' },
  },
  {
    id: 'npc-snda-greta-ginger',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Greta Ginger',
    role: 'Head Pastry Alchemist of the Frost-Bite Bakery',
    ancestry: 'Halfling',
    factionIds: ['faction-snda-claus-llc', 'faction-snda-local-1225'],
    motivation:
      'Stop Barnaby from weaponizing her experimental holiday doughs and pass the Magna Claus Charter rumor to people brave enough to use it.',
    relationship:
      'Flour-dusted, fiercely proud of her craft, and deeply offended that someone overbaked her prize Gingerbread Prototype into a rampaging golem. Supplies the party with festive contraptions.',
    locationIds: ['location-snda-frostbite-bakery'],
    sessionIds: [sndaSessionId(2)],
    portraitFallback: 'GG',
    tags: ['Pastry alchemist', 'Ally', 'Gadget supplier'],
    statBlockRef: { slug: 'druid', ruleset: '2014' },
    combatSummary: { hp: 27, maxHp: 27, ac: 11, cr: '2' },
  },
  {
    id: 'npc-snda-major-nutcracker',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Major Nutcracker VII',
    role: 'Captain of Corporate Security at Vault Zero',
    ancestry: 'Construct (Animated Armor)',
    factionIds: ['faction-snda-naughty-ledger'],
    motivation:
      'Enforce every clause of Employee Handbook Rev. 42 with rigid wooden posture and zero sense of humor.',
    relationship:
      'Clacks his jaw loudly when citing policy violations. Completely susceptible to pedantic bureaucratic loopholes, forged HR stamps, or properly formatted requisition forms.',
    locationIds: ['location-snda-vault-zero', 'location-snda-workshop-assembly'],
    sessionIds: [sndaSessionId(2), sndaSessionId(3)],
    portraitFallback: 'MN',
    tags: ['Construct', 'Literal-minded', 'Hackable via paperwork'],
    statBlockRef: { slug: 'animated-armor', ruleset: '2014' },
    combatSummary: { hp: 33, maxHp: 33, ac: 18, cr: '1' },
  },
  {
    id: 'npc-snda-trixie-flurry',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Trixie Flurry',
    role: 'Gossiping Snow-Globe Courier & Reluctant Informant',
    ancestry: 'Ice Mephit',
    factionIds: ['faction-snda-naughty-ledger'],
    motivation:
      'Stay warm-ish without melting, trade juicy North Pole gossip for shiny trinkets, and never get stuffed back into Kramp’s filing cabinet.',
    relationship:
      'Snarky, jittery, and delighted to spill Kramp’s security codes if spared during Session 1 or bribed with shiny baubles.',
    locationIds: ['location-snda-tinsel-town', 'location-snda-vault-zero'],
    sessionIds: [sndaSessionId(1), sndaSessionId(3)],
    portraitFallback: 'TF',
    tags: ['Informant', 'Comic relief', 'Can be bribed'],
    statBlockRef: { slug: 'ice-mephit', ruleset: '2014' },
    combatSummary: { hp: 21, maxHp: 21, ac: 11, cr: '1/2' },
  },
];
