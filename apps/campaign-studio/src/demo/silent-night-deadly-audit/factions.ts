import type { CampaignFaction } from '../ashes-of-veyra/types';
import { SNDA_CAMPAIGN_ID } from './campaign';

export const sndaFactions: CampaignFaction[] = [
  {
    id: 'faction-snda-claus-llc',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Claus Logistics & Benevolence, LLC',
    publicFace:
      'The centuries-old magical gift-delivery enterprise led by Nicholas and Clara Claus, running on starlight, joy, and questionable OSHA compliance.',
    hiddenAgenda:
      'Santa never read the fine print of Barnaby’s "modernization" memos; Mrs. Claus is quietly preparing a counter-audit to save both the company and the union.',
    leaderNpcId: 'npc-snda-clara-claus',
    alliedFactionIds: ['faction-snda-reindeer-guild'],
    rivalFactionIds: ['faction-snda-naughty-ledger'],
    locationIds: [
      'location-snda-north-pole-campus',
      'location-snda-cocoa-crumpet',
      'location-snda-sleigh-barn',
      'location-snda-starlight-rotunda',
    ],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-stop-liquidation',
      'quest-snda-magna-claus',
    ],
    status: 'ally',
  },
  {
    id: 'faction-snda-local-1225',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Tinsel & Toymakers Local 1225',
    publicFace:
      'The union of North Pole artisan elves currently barricaded inside the Workshop Assembly Floor behind candy-cane pickets.',
    hiddenAgenda:
      'They love making toys and hate Kramp even more than mandatory overtime; if shown proof that Barnaby engineered their benefit cuts, they will gladly sabotage Kramp’s Nutcrackers.',
    leaderNpcId: 'npc-snda-pippin-sugarplum',
    alliedFactionIds: ['faction-snda-polar-docks'],
    rivalFactionIds: ['faction-snda-naughty-ledger'],
    locationIds: [
      'location-snda-workshop-assembly',
      'location-snda-frostbite-bakery',
    ],
    questIds: ['quest-snda-break-deadlock', 'quest-snda-stop-liquidation'],
    status: 'neutral',
  },
  {
    id: 'faction-snda-naughty-ledger',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Naughty Ledger Capital',
    publicFace:
      'A sleek, hyper-litigious winter private-equity firm specializing in "naughty-behavior monetization" and distressed holiday assets.',
    hiddenAgenda:
      'Bartholomew Kramp used Barnaby Jingle to fraudulently reclassify Santa as Naughty (Tier IV), triggering a hostile takeover clause that lets Kramp drain the Yule Star at midnight.',
    leaderNpcId: 'npc-snda-bartholomew-kramp',
    alliedFactionIds: [],
    rivalFactionIds: [
      'faction-snda-claus-llc',
      'faction-snda-local-1225',
      'faction-snda-reindeer-guild',
    ],
    locationIds: ['location-snda-vault-zero', 'location-snda-starlight-rotunda'],
    questIds: [
      'quest-snda-find-big-guy',
      'quest-snda-spiked-eggnog',
      'quest-snda-stop-liquidation',
    ],
    status: 'opposition',
  },
  {
    id: 'faction-snda-reindeer-guild',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'The Reindeer Flight Guild',
    publicFace:
      'The nine elite awakened aerial navigators of the Sleigh Barn, currently grounded over missing parts and unpaid carrot arrears.',
    hiddenAgenda:
      'Rudolph suspects the sleigh sabotage was timed to trap Santa on the ground; if the party recovers the Starlight Carburetor, the herd can airlift them straight to Glacier Spire.',
    leaderNpcId: 'npc-snda-rudolph',
    alliedFactionIds: ['faction-snda-claus-llc'],
    rivalFactionIds: ['faction-snda-naughty-ledger'],
    locationIds: ['location-snda-sleigh-barn', 'location-snda-candy-cane-bridge'],
    questIds: ['quest-snda-spiked-eggnog', 'quest-snda-stop-liquidation'],
    status: 'ally',
  },
  {
    id: 'faction-snda-polar-docks',
    campaignId: SNDA_CAMPAIGN_ID,
    name: 'Polar Bear Dockworkers (Local 00-Brrr)',
    publicFace:
      'Awakened polar bears in knit vests who haul timber, cocoa beans, and heavy freight from the arctic piers into the Workshop sub-levels.',
    hiddenAgenda:
      'They operate the secret heavy-freight lift straight into Vault Zero’s loading bay—and they will lend the party the keys if Local 1225 gets a fair shake.',
    leaderNpcId: 'npc-snda-frostbite-gus',
    alliedFactionIds: ['faction-snda-local-1225'],
    rivalFactionIds: [],
    locationIds: ['location-snda-polar-docks', 'location-snda-workshop-assembly'],
    questIds: ['quest-snda-break-deadlock'],
    status: 'neutral',
  },
];
