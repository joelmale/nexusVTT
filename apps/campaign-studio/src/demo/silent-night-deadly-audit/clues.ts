import type { CampaignClue } from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID, sndaSessionId } from './campaign';

export const sndaClues: CampaignClue[] = [
  {
    id: 'clue-snda-spiked-cocoa',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Santa’s Spiked Cocoa Mug',
    priority: 'high',
    status: 'unresolved',
    meaning:
      'Medicine or Nature DC 13 at the Sleigh Barn: Santa’s oversized "#1 Boss" mug smells faintly of nutmeg, peppermint, and concentrated Hibernation Nog—an alchemical sedative brewed only in the Frost-Bite Bakery’s private pantry.',
    sourceHandoutIds: [],
    relatedQuestIds: ['quest-snda-find-big-guy', 'quest-snda-spiked-eggnog'],
    locationIds: ['location-snda-sleigh-barn', 'location-snda-frostbite-bakery'],
    sessionIds: [sndaSessionId(1)],
  },
  {
    id: 'clue-snda-shredded-flight-plan',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Missing Starlight Carburetor',
    priority: 'medium',
    status: 'unresolved',
    meaning:
      'Investigation DC 13 around the parked sleigh: the flight plan was fed through a paper shredder and the sleigh’s Starlight Carburetor was removed cleanly with a gnome-sized wrench—not smashed by monsters.',
    sourceHandoutIds: [],
    relatedQuestIds: ['quest-snda-find-big-guy', 'quest-snda-spiked-eggnog'],
    locationIds: ['location-snda-sleigh-barn'],
    sessionIds: [sndaSessionId(1)],
  },
  {
    id: 'clue-snda-brimstone-po',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Brimstone Purchase Order #1225-B',
    priority: 'high',
    status: 'unresolved',
    meaning:
      'Recovered from the Mimic present in the Sleigh Barn mailroom. Confirms Naughty Ledger Capital invoked a hostile buyout clause signed by an internal VP ("B.J.") and scheduled the Yule Star liquidation for midnight on December 24.',
    sourceHandoutIds: ['handout-snda-brimstone-po'],
    relatedQuestIds: [
      'quest-snda-spiked-eggnog',
      'quest-snda-stop-liquidation',
    ],
    locationIds: ['location-snda-sleigh-barn', 'location-snda-vault-zero'],
    sessionIds: [sndaSessionId(1), sndaSessionId(2)],
  },
  {
    id: 'clue-snda-naughty-stamp',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Fraudulent Naughty-List Reclassification',
    priority: 'high',
    status: 'unresolved',
    meaning:
      'Santa was legally detained because someone used the Master Naughty-List Stamp to classify Nicholas Claus as "Naughty (Tier IV: Unauthorized Global Charity Without ROI)." Reversing or voiding the stamp breaks Kramp’s corporate claim.',
    sourceHandoutIds: ['handout-snda-brimstone-po'],
    relatedQuestIds: ['quest-snda-find-big-guy', 'quest-snda-magna-claus'],
    locationIds: ['location-snda-sleigh-barn', 'location-snda-vault-zero'],
    sessionIds: [sndaSessionId(1), sndaSessionId(3)],
  },
  {
    id: 'clue-snda-barnaby-ledger',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Barnaby’s Offshore Sugarplum Account',
    priority: 'high',
    status: 'unresolved',
    meaning:
      'Barnaby Jingle—not Santa—cancelled the elves’ dental plan and piped 24/7 Jingle Bells Muzak into the workshop to provoke Local 1225 into striking right before Kramp’s audit.',
    sourceHandoutIds: [
      'handout-snda-barnaby-ledger',
      'handout-snda-union-demands',
    ],
    relatedQuestIds: [
      'quest-snda-spiked-eggnog',
      'quest-snda-break-deadlock',
    ],
    locationIds: [
      'location-snda-workshop-assembly',
      'location-snda-frostbite-bakery',
    ],
    sessionIds: [sndaSessionId(2)],
  },
  {
    id: 'clue-snda-hibernation-nog',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Expense Receipt: "Team-Building Nog"',
    priority: 'medium',
    status: 'unresolved',
    meaning:
      'Found in Barnaby’s bakery locker: an expense voucher for one vial of Distilled Hibernation Nog, plus the missing Starlight Carburetor stashed inside a hollowed-out fruitcake tin.',
    sourceHandoutIds: ['handout-snda-barnaby-ledger'],
    relatedQuestIds: ['quest-snda-spiked-eggnog'],
    locationIds: ['location-snda-frostbite-bakery'],
    sessionIds: [sndaSessionId(2)],
  },
  {
    id: 'clue-snda-vault-blueprint',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'The Cooling Tunnel & Freight Lift Shortcut',
    priority: 'medium',
    status: 'unresolved',
    meaning:
      'Two secret routes lead straight into Vault Zero beneath Glacier Spire: the peppermint cooling tunnel behind the Frost-Bite Bakery ovens, or Frostbite Gus’s heavy freight lift from the Polar Loading Docks.',
    sourceHandoutIds: [],
    relatedQuestIds: [
      'quest-snda-find-big-guy',
      'quest-snda-break-deadlock',
      'quest-snda-stop-liquidation',
    ],
    locationIds: [
      'location-snda-frostbite-bakery',
      'location-snda-polar-docks',
      'location-snda-vault-zero',
    ],
    sessionIds: [sndaSessionId(2), sndaSessionId(3)],
  },
  {
    id: 'clue-snda-magna-loophole',
    campaignId: SNDA_CAMPAIGN_ID,
    title: 'Clause 12-B of the Magna Claus Charter',
    priority: 'high',
    status: 'unresolved',
    meaning:
      'The original North Pole charter states that no auditor may liquidate the Workshop while even one honest gift remains freely given. Reciting Clause 12-B beneath the Yule Star disrupts Kramp’s Oni regeneration and magical wards.',
    sourceHandoutIds: ['handout-snda-magna-claus'],
    relatedQuestIds: ['quest-snda-magna-claus', 'quest-snda-stop-liquidation'],
    locationIds: [
      'location-snda-frostbite-bakery',
      'location-snda-vault-zero',
      'location-snda-starlight-rotunda',
    ],
    sessionIds: [sndaSessionId(2), sndaSessionId(3)],
  },
];
