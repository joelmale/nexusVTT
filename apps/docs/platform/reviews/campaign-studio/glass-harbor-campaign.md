---
title: Glass Harbor campaign proposal
---

# Glass Harbor campaign proposal

**Start with a standalone six-session mystery for a level-five party.**
Let a DM start at the harbor gates with a one-page primer, or arrive there
after playing the first seven sessions of *Ashes of Veyra*. Both paths use
the same people, places and session plans. Give the harbor mystery a real
ending even if the group never continues into *The Hollow Crown*.

## What exists

At revision `02159282`, the read-only Ashes of Veyra demo in
`apps/campaign-studio/src/demo/ashes-of-veyra/` covers three acts. Its 13
session records include 11 retrospective summaries and two run sheets.
Act II spans sessions 8–13. Act III outlines sessions 14–20.

Across the whole demo there are 14 NPCs, seven factions, nine quests with 27
objectives, 14 locations, 12 encounters, 12 clues and 17 handouts. The district
map has six pins. Three scene references still need verification as playable
scenes. The fixture integrity check reports zero broken links. It does not
exercise publication, movement on maps or play at the table.

## Proposed adventure

The *Dawn Petrel* lists kiln glass on its manifest. The weight is wrong, the
names have been cut out, and someone has underlined the crew count twice.
When the third bell sounds underwater, who will the party trust with the ledger?

| Night | Playable decision | Consequence to carry forward |
| --- | --- | --- |
| 1 · City of Glass and Salt | Show Kael’s forged dismissal to Captain Serin or keep it hidden at the checkpoint. | The Watch offers an escort or quietly puts a tail on the party. |
| 2 · The Salty Mast | Trade a favor to Selka Marr or investigate the flooded cellar. | Gain a smuggler’s route with a debt attached, or a tide chart and a witness. |
| 3 · Customs and Contraband | Confront Prelate Voss with the false manifest or copy the seal in secret. | The Synod moves its cargo early or leaves the archive accessible. |
| 4 · Smoke over Fishmongers’ Row | Choose between rescuing tenants and pursuing the arsonist. | Survivors identify the ship or the arsonist leads to pier six. Either route preserves the investigation. |
| 5 · The Glass Harbor | Give the burned ledger to the Watch, bargain with the Wake or make it public. | Change who helps at the gate, who tries to seize the key and what the city learns. |
| 6 · Under the Customs House | Race the rising tide to secure the Ember Key, rescue the trapped agents or attempt both at a cost. | Resolve the missing cargo, name who controls the harbor and account for the survivors. Offer the drowned royal vault as an optional sequel. |

Give each critical discovery three independent routes. For example, pier six
can come from the ledger, a rescued dockworker or a customs duplicate. A bad
roll should cost time, trust or a favor while leaving another route open.
Prepare a short table for the DM tracking the tide, the ledger holder, the
party’s allies and the status of the trapped agents. Record the actual outcome
privately after each session and review what players should hear next time.

## Delivery plan

These are planning estimates in person-days for one experienced contributor
using existing mechanics, reusable tokens and available map art. Original
illustration, localization and recruiting playtest groups would add time.
The story decisions and effort estimates are proposals pending DM playtests.

| Work | Effort | Acceptance test |
| --- | ---: | --- |
| Pilot nights 5–6 | 3–5 | Finish the ledger review, player summary and endings. Run the docks and flooded vault with a player client. A choice at the docks changes the next opening. |
| Write nights 1–4 and the DM guide | 5–8 | Convert summaries into scenes, objectives, NPC motives, timing, alternate clues, encounter scaling, rewards and exits. A new DM starts without reading Act I. Include hooks for original PCs alongside the existing party. |
| Prepare assets | 4–7 | Keep the district map for navigation. Prepare gridded docks, cellar, market, customs house and undercroft scenes with scale, entry points, tokens and player-safe art. Verify each on desktop and phone. |
| Create an editable copy | 5–9 | From a signed-in start action create a new owner campaign with fresh IDs and remapped links, mentions, pins and asset references. Retry safely after interruption. Keep the public demo read-only. |
| Test and revise | 3–6 | Run two independent tables through different endings. Test publication, reveal, reconnect, outcomes, next-session recap and backup restoration. Fix blockers and repeat affected branches. |

**Total estimate of 20–35 person-days** for the standalone campaign, including
the pilot. Use the existing authoring flow to try the pilot privately before
building the copy feature. For a single home table, the reusable installer can
wait. For the full 20-session campaign, add seven opening run sheets and seven
finale sessions, new locations and maps, advancement and a continuity pass.
Budget another 30–50 person-days and re-estimate after the pilot.

## Product and release checks

- **Capture and connect.** Save an improvised witness in the Inbox. Link the
  witness to the ledger, pier six and the current quest. Reload the links.
- **Retrieve.** A second DM can find the ship, its crew and the next tide
  from the run sheet without a walkthrough. Time the lookup during play.
- **Prepare.** Target 15 minutes to prepare a night from the supplied material.
  Check dependencies, preview every reveal and publish the selected route.
- **Execute.** Activate the pinned plan as owner, reveal only the public ledger,
  deploy the encounter once and resume after reconnect. Record the survivors
  privately and confirm that the next plan preserves their fate.
- **Automate.** Validate each campaign version against the shared contracts.
  Create two isolated copies in disposable PostgreSQL, verify reference
  isolation and asset availability, and publish every run sheet. Keep a
  two-session owner/co-DM/player smoke test and a restore drill in CI.

Use a versioned starter package validated by the VTT backend. Reuse the
existing copy logic where it fits, with separate handling for starter assets.
Signed recovery backups are installation-specific. Keep live rooms, accounts,
membership, past player decisions and activation history out of fresh copies.
