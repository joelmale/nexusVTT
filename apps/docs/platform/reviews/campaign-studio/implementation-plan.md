---
title: Campaign Studio implementation plan
---

# Campaign Studio implementation plan

Proposed 13 December 2026. The assessment baseline is commit `7f1bded6`.
Updated 14 December 2026. The delivery criteria below describe the intended
scope. The following local evidence records what has been exercised so far.
All DM sign-offs remain open.

**Goal.** A DM can capture a thought in seconds, connect it to the campaign,
find it under table pressure, prepare a session and run it in Nexus VTT
without retyping the story or exposing private notes.

Start with player visibility. A DM could see an unrevealed secret in preview
search. A generator probe also put a private answer into a shared draft.
An ordinary authored handout passed live testing. No live disclosure of a
generated secret was observed. Keep those cases separate in the regression suite.

## Implementation and validation record

These results come from automated local runs on Windows with Node 26.15.0,
npm 11, Chromium and a disposable Docker stack. The assessment and suggested
timing goals are expert judgments. No DM feedback or production results are
included. The [CI test catalog](../../ci-test-catalog.md) describes the gates.

| Phase | Local evidence | Remaining validation |
| --- | --- | --- |
| 1 | Browser checks cover preview restrictions and mobile receipt of the selected shared note. Publication checks require public text. | Review all player surfaces with representative private markers. |
| 2 | Quick Capture created an NPC and a note in signed-in Chromium. Reload preserved the NPC motivation. Unit tests cover conversion and retry paths. | Time all four conversions with DMs. |
| 3 | Back restored the clue search and selection. Reload focused the exact clue. All four synthetic sizes found the intended last record. | Measure browser rendering, memory, navigation and live retrieval on representative hardware. |
| 4 | Component tests cover generation, undo, per-field decisions, failed saves and same-tab draft recovery. | Exercise two co-DMs, interrupted connections and longer editing sessions manually. |
| 5 | PostgreSQL and managed tests cover revision history, restored links, pins and retrying a signed export. Component tests cover malformed JSON, denied access and a stale archive revision. | Rehearse large restores and independently verify external files. |
| 6 | The owner captured a private note, shared it explicitly, published the session, recorded an outcome in VTT and added it to a new private recap in the browser test. The mobile player received the handout. | Run the two-session pilot and validate reuse with DMs. |

### Search measurements

One focused Vitest run searched five times for a unique NPC motivation in
each copy of Ashes of Veyra. The synthetic NPCs shared links, stressing
backlink construction. The first query includes building the in-memory
indexes. The median includes the first query. Times exclude browser painting
and network requests. Other checks were running on the machine.

| Synthetic NPCs | First query (ms) | Median of five (ms) |
| ---: | ---: | ---: |
| 50 | 8.6 | 0.6 |
| 500 | 14.9 | 0.5 |
| 5,000 | 99.9 | 1.8 |
| 20,000 | 344.0 | 5.4 |

The original 20,000-NPC case exceeded the 15-second test timeout. Building
backlinks now deduplicates canonical references with sets. Search reuses
normalized text until the bundle changes. The first query can still cause a
noticeable pause on large campaigns.

### Recovery and operating limits

The owner can open **Campaign settings → Backup and recovery** and restore
one archived item or download signed JSON. Keep exports private. For a
restore drill, select the unchanged file from an owned campaign, review its
asset references, restore as a separate copy and inspect the copy before
inviting collaborators. Retrying the same file targets the same copy.
The version 1 file is unencrypted, limited to 9 MiB and tied to the original
owner and installation signing key. Rotating the key invalidates existing
exports. Membership, uploaded binaries and live state require independent
recovery. Asset lookup checks library IDs only. Maintain database and asset
backups independently. A failed editor save can be downloaded for manual
reference. In-memory drafts are cleared by a full reload or tab close.

### Release evidence still required

Record remote CI results, candidate SHA and image digests, deployment health
and rollback evidence on the release issue. Optional screenshot baselines
remain opt-in. Run the checklists below with real DMs before deciding whether
the usability goals have been met.

## Delivery order

| Phase | Outcome | Assessment IDs | Lead and dependencies |
| --- | --- | --- | --- |
| 1 | Safe previews and reveals | CS-REV-001, CS-REV-002 • P1 | Studio and VTT, with contracts and CI support. Start now. |
| 2 | Quick capture and a working first visit | CS-REV-003, CS-REV-008 • P2 | Studio authoring. Can start alongside phase 1. |
| 3 | Find and follow the exact record | CS-REV-004 • P2 | Studio navigation. Reuse phase 1 audience rules and phase 2 fixtures. |
| 4 | Prepare and revise without losing work | CS-REV-005, CS-REV-006 • P2 | Planner and editor owners. Editor recovery can start during phase 3. |
| 5 | Demonstrate campaign recovery | CS-REV-007 • P2 | VTT persistence and asset service. Document limits now. Finalize after phase 4. |
| 6 | Carry live consequences into next session | CS-REV-009 • P4 | VTT and Studio. Pilot after phases 1–5 pass. |

Ship the preview restriction as an independent patch if the full handout
change takes longer. Do not delay it for the rest of the plan. Phase 6 is an
optional expansion. Validate demand with DMs before expanding the live UI.
Keep theme customization secondary. Preserve the existing overview, keyboard
shortcuts, backlinks and ordinary authored handout workflow.

Follow the [sidecar plan](../../integrations/campaign-studio-sidecar-plan.md)
and ADR 0006 in `apps/docs/vtt/adr/`. VTT owns permissions, persistence,
publication and activation. Use campaign UUIDs, validate external data with
`@nexus/game-contracts` and preserve revision checks. Owners and co-DMs can
prepare and publish. Only owners drive live commands. Published revisions
stay immutable. Keep demo data separate. Retain in-memory search and Lexical
mention tokens. This plan does not require real-time co-DM editing.

## How every phase earns a release

### Existing checks and proposed additions

At the assessment baseline, 1,129 Studio unit tests and three managed
Chromium scenarios passed locally. The scenarios checked authoring and
activation, toolkit persistence, and live deployment with a mobile player
and restart. These counts describe the baseline. Assert the named behaviors
even when test counts change.

| When | Required automation for this plan |
| --- | --- |
| Every affected pull request and main push | Keep the existing `codex-dm-ui` lint, unit and build policy. Add a Studio check in `.github/workflows/ci.yml` for demo Playwright and the targeted managed suite below. Reuse existing jobs where they already run the same check. |
| Shared or backend change | Run affected workspace type checks, VTT unit and PostgreSQL integration tests for the changed contracts, routes, role rules and transactions. Apply migrations to both a clean database and a prior-version fixture. |
| Each release candidate | Require the cumulative phase tests, including previous regressions, on the candidate commit. Use `delivery.yml` exact-source CI and security validation before image publication or promotion. Add a disposable smoke run against the candidate image digests before promotion. Record source SHA and digests. |
| Weekly and on demand | Keep the full managed suite in `nightly.yml`. Add the larger search fixtures, restore drills and failure injection. Promote any confirmed defect to a small required regression test. |
| After deployment | Probe gateway `/health`, VTT `/api/system/health` and the read-only demo overview. Check database and coordinator readiness. Run write and restart scenarios only on disposable infrastructure. |

**CI wiring for phase 1.** Update `.github/ci/affected-targets.json` and
the change detector tests for Studio, VTT prep and live-plan code, shared
contracts, gateway routing, both Playwright directories and their runners.
Include dependency, lockfile and workflow changes that affect those builds.
Feed the new result into the existing `required` aggregate. Test a Studio-only
diff, a contracts-only diff, a VTT-only handoff diff and an unrelated docs diff.
The first three must select the gate. A failing or skipped required scenario,
an empty test selection or a missing report must block promotion. Optional
screenshot baselines remain opt-in. Prove this with CI contract fixtures,
including a failing run and a mismatched candidate SHA. Update the
[CI test catalog](../../ci-test-catalog.md) when the checks land.

**Run from the repository root** with the Node version in `.nvmrc`, npm 11
and Docker for the managed stack. These commands exist today. Add future
managed cases to matching specs or extend the filter and expected test list
together. Install Chromium in the browser job.

```sh
npm ci
npm run build:workspace-deps -- --workspace @nexus/campaign-studio
npm run lint --workspace @nexus/campaign-studio
npm test --workspace @nexus/campaign-studio
npm run build --workspace @nexus/campaign-studio
npx playwright install chromium
npm run test:studio --workspace nexus-vtt
npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment
```

The demo suite lives in `apps/vtt/tests/studio/`. The signed-in tests live
in `apps/vtt/tests/e2e/`. Use the managed runner so persistence tests cannot
silently skip. For API and database work also run
`npm run test:integration --workspace nexus-vtt`. For cross-package changes
run `npm run ci:preflight` and `npm run type-check`. Preserve coverage
thresholds. Test each fixed failure against the old behavior before accepting
the fix. Keep synthetic traces, screenshots on failure, test reports and a
list of executed scenario IDs with the run. Exclude secrets and real campaign data.

**Completion rule for every phase.** QA records the commit, CI link, candidate
digest, tester, date, browser, checked items and any linked defects. Run the
manual checklist on the same candidate in a disposable campaign. Check each
item only after observing the expected result. Block sign-off on a failed
item, missing evidence or unexplained flaky result. Rerun failed checks and
the affected journey after fixes. Require product and engineering sign-off.
If a release fails, stop promotion, disable the affected feature or return
to a compatible known-good image, then repeat health and journey checks.
Never restore a version that reintroduces a known private reveal. Use
forward-compatible schema changes and a tested recovery procedure before
writing migrated data.

**Shared test story.** Use a test owner, co-DM and separate player browser.
Start with a blank campaign and a populated copy containing Glass Harbor,
a quest, Captain Serin, a dock map and a planned session. Use “Mira owes
Serin a favor” as the idea, “The mayor paid Mira” as the private answer and
“A crate arrived at dawn” as the public clue. Use the signed-out Ashes of
Veyra demo only for read-only checks. Repeat relevant navigation at desktop,
tablet and phone widths, and complete the main path using the keyboard.

## Phase 1 — Protect the surprise

**Work.** In `CampaignSearchDialog` and `searchCampaign`, derive results,
counts and snippets from permitted fields. Disable search while previewing
until that projection is safe. Apply the same rule to graph and related
links. In `sessionSpineGenerator`, make a clue without a handout a private
reminder. Require explicit public title and body for sharing. Remove the
fallback to private beat text in `campaign-prep-api.ts`. Validate at the VTT
publication boundary and preview the final player content before reveal.
Flag ambiguous older drafts for review. Block unsafe legacy reveals without
rewriting pinned history.

**Automated gate for phase 1.** Add Vitest fixtures for unrevealed secrets, derived
clues, Inbox text, hidden agendas and authorized public content. Search by
title and body. Verify zero private matches, snippets or keyboard targets.
Test clue-only generation, actual handouts and mixed selections. Reject a
share with missing public copy on the server. In managed Playwright, compare
owner, co-DM and player permissions, inspect the player-visible payload and
screen before and after reveal and reload. Ensure the private answer never
appears and the public clue arrives once. Preserve map activation, deployment
and restart coverage.

**DM checklist**

- [ ] Open Captain Serin in Player View. Search for the private answer. It is absent or search is disabled. Exit preview and find it as DM.
- [ ] Generate a plan with only a private clue. It appears as a DM reminder with no reveal action.
- [ ] Add the public handout. Verify the preview matches the player window after reveal, with no private answer.
- [ ] As co-DM, publish prep and verify that only the owner can run the reveal.

**Exit.** Zero private markers in any tested player surface. The authorized
public handout and existing live actions still work. Keep sharing disabled
for unreviewed legacy content if its audience cannot be established.

## Phase 2 — Capture once and keep the idea

**Work.** Redirect the documented bare demo slug to its overview. Keep unknown
examples distinct from API failures. Align `inboxModel.ts`, Quick Capture,
Inbox triage and `campaign-bundle-api.ts` on durable narrative fields. Preserve
line breaks, mention IDs and a link to the source. Retain the original until
filing succeeds. Reuse the destination on retry. Offer a reviewed repair
for older incomplete conversions without overwriting later writing.

**Automated gate for phase 2.** Test bare slug, explicit overview, refresh and invalid
slug while signed out with the API unavailable. Exercise direct capture and
Inbox conversion for both NPC and quest using the real adapter. Compare
multi-line text and resolved mention IDs after a database reload. Fail the
second write, retry and assert one destination and one source link. Test
cancellation, keyboard submission and focus return to an unsaved scene.

**DM checklist**

- [ ] Signed out, open `/codex-dm/demo/ashes-of-veyra/` and refresh. The example overview loads both times.
- [ ] While editing a scene, open Quick Capture, save a short idea to Inbox and return to the unchanged scene.
- [ ] File “Mira” with the favor on a second line and a Serin mention as an NPC. Refresh and follow the mention.
- [ ] Repeat as a quest from Inbox. Both lines remain accessible and only one quest exists.

**Exit.** All four conversion paths round-trip without retyping or duplicates.
Proposed usability target for a practiced DM is a short supplied phrase
saved within 10 seconds in at least four of five timed attempts. Record the
time from opening capture to confirmation separately from CI timings.

## Phase 3 — Open the answer in one selection

**Work.** Give each object a canonical destination with the correct tab,
record ID and focused row. Use it in `entityIndex.ts`, search, mentions,
backlinks and the relationship web. Preserve the originating query, scroll
position and draft on return. Explain archived or missing targets without
revealing restricted labels.

**Automated gate for phase 3.** Add table-driven route tests for clues, secrets,
Inbox entries, creatures, notes, objectives and linked NPCs. Cover identical
names, renamed and archived records, broken links, direct reload and Back.
In demo Playwright search “Strange Symbol” and open both results separately.
Assert the matching content is visible and focused without a second search.
Repeat with keyboard and touch. Rerun phase 1 across all entry points. Benchmark
50, 500, 5,000 and 20,000 synthetic records weekly. Establish browser
baselines on a fixed runner before setting a CI latency threshold. Record
query-to-render times separately from DM task completion.

**DM checklist**

- [ ] Search for “Strange Symbol” in the demo. Select a result and see the matching clue immediately.
- [ ] In the editable campaign, rename Serin. Open the renamed person from Mira’s mention and return to the same draft.
- [ ] Follow a relationship to the same record, then archive the target. The link now explains what happened.
- [ ] On a phone, open search without a keyboard and find Mira’s favor in one result selection.

**Exit.** Every tested authorized link reaches the intended record or an
explicit unavailable state. No preview regressions. Proposed target is four
of five lookups within 10 seconds from receiving the prompt to seeing the
answer. Include a returning DM unfamiliar with the record location.

## Phase 4 — Revise the plan without losing work

**Work.** In `SessionPlannerModal`, generate a proposal showing additions,
replacements and unused selections. Default to adding missing beats. Require
explicit replacement and provide Undo. Preserve custom prose, order, parallel
threads, readiness and the player summary. In `EditableSection`, retain failed
drafts by campaign and object or block navigation until recovery is possible.
Expand long comparisons in `ConflictDialog` and choose each conflicting field
independently. Keep unrelated remote edits and retry against the latest revision.

**Automated gate for phase 4.** Exercise three encounters and two handouts, a custom
opening, edited summary, optional thread and completed readiness item. Assert
every selection is placed or explained. Compare the draft before and after
Cancel and Undo. Simulate timeout, failed save, navigation, refetch, two
overlapping edits beyond character 240 and a second HTTP 409 during resolution.
Use two signed-in contexts to confirm the chosen fields after reload. Check
that a broken reference blocks publication with a repair path. Publish the
repair and prove a later change cannot alter the active revision.

**DM checklist**

- [ ] Add three encounters and two handouts. Generate a proposal and locate all five selections or explanations.
- [ ] Edit the opening and public summary. Cancel regeneration, then replace and undo. Both edits and completed checks return.
- [ ] Go offline in the test browser, save an edit and try changing records. Recover the text and retry online.
- [ ] In two browsers edit the same two fields. Keep one value from each author and verify both after refresh.
- [ ] Publish and activate. Change the draft and confirm the running table still shows the published version.

**Exit.** No silent overwrites, unexplained omissions or lost test drafts.
A DM can prepare an opening, choice, scene, encounter, public clue and fallback
from the populated fixture in 15 minutes without re-entering stored content.
Record skipped tasks and assistance alongside elapsed time.

## Phase 5 — Prove recovery before promising backups

**Work.** Correct the README’s portability claim immediately. Define the
supported export inventory and versioned manifest before implementing the
VTT export and isolated restore. Include links, private fields, pins, archived
records and referenced revisions. Define binary inclusion and unavailable
asset behavior explicitly. Use owner-only full export and restore as a
proposed permission policy pending product approval. Exclude live credentials
and active runtime state. Validate the entire import, remap IDs into a new
campaign and leave the source untouched. Provide persistent archive recovery
after reload. Document migration and rollback for each supported version.

**Automated gate for phase 5.** Add contract tests for supported and unknown versions,
malformed records and missing assets. Exercise owner, co-DM and player access
against VTT. Restore a linked fixture into fresh PostgreSQL storage. Compare
semantic content, links, visibility, revisions and available asset checksums
after ID mapping. Interrupt restore, retry and verify no duplicate campaign
or partial visible data. Reject invalid imports without changing the source.
Run a small round trip on affected changes and a larger restore drill weekly.
Verify the restored plan can publish and run in a disposable VTT session.

**DM checklist**

- [ ] Archive Mira, refresh and restore her. The original quest link works.
- [ ] Export the test campaign and restore it as a separate copy. Confirm both campaigns remain available.
- [ ] Compare the private answer, map, pinned NPC and plan in the copy. Check the player view still hides the answer.
- [ ] Open the supplied missing-map example. A clear warning names the missing asset and offers a repair or cancellation.

**Exit.** All declared content survives the round trip, every omission is
reported and unauthorized operations are denied. Attach a restore report and
a tested recovery runbook. If recovery fails, withhold the portability claim
and disable restore until the fixture passes.

## Phase 6 — Bring the consequences back to Studio

**Work.** Pilot a private “Record outcome” action in the owner’s VTT run sheet.
Write a session-linked Studio Inbox entry through the existing preparation
boundary with a stable request ID. Surface pending or failed saves. Review
outcomes when preparing the next recap. Require an explicit choice to update
a quest or publish player-facing text. Never mutate the active plan.

**Automated gate for phase 6.** Test owner authorization, duplicate requests, lost
responses, reconnect, stale campaign context and isolation between campaigns.
Run the full managed journey from capture to linked object, search, plan,
publication, activation, scene, encounter, reveal, outcome and next recap.
Assert one private outcome and no unintended quest or published-plan changes.
For any realtime changes require managed Playwright and a conflict-enabled
managed soak. For canonical state changes also require repository transaction
tests and the managed SIGKILL-after-ACK recovery case. Inspect multiplayer
metrics for persistence or reconnect regressions.

**DM checklist**

- [ ] Run the prepared scene, deploy the encounter and reveal the public clue. Confirm the player receives only the intended content.
- [ ] Record “Mira fled with the ledger” mid-session. Reconnect and verify the note appears once in Studio and never on the player screen.
- [ ] Start the next recap. Accept the outcome and deliberately update the quest without retyping.
- [ ] Reopen the previous published plan. Its original content is unchanged.

**Exit.** Complete the two-session journey without duplicate entry or
unintended disclosure. If the pilot fails, hide the action while retaining
existing Inbox entries and the normal manual capture path.

## Final product validation

Run the phase checklists with a new DM, a returning planner, an improvising
DM and a co-DM pair. Use a blank campaign for onboarding and the same populated
fixture for timed prep. Record where they ask for help, repeat entry or
leave Studio. Ask what inspired an idea, what felt risky, what was difficult
to find and how prepared they feel before and after the session. At the next
session allow free tool choice and record whether they voluntarily return.
Report observations separately from expert interpretation. Timing targets
are proposed acceptance criteria, not established user performance.

Copy this record into each phase’s release issue. Leave untested items open.

| Evidence | Record at sign-off |
| --- | --- |
| Candidate | Phase, commit, image digests, environment, date |
| Automation | Required CI run, managed cases executed, artifacts, deployment health |
| Manual | Tester, browser, roles, checklist results, timings and assistance |
| Exceptions | Defect links, reproduction, retest result, rollback verification |
| Decision | Product owner and engineering owner, release or hold, reason |
