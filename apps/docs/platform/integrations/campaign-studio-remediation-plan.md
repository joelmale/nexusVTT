# Campaign Studio Unified Remediation & Integration Plan

**Date**: 2026-12-16
**Baseline**: Deployed `da420950` / Local `HEAD` `e0129772` (`main`)
**Sources Merged**:
1. **Completeness Audit (Live Production + Static Sweep)**: [campaign-studio-completeness-audit.md](campaign-studio-completeness-audit.md) — 68 findings (`CSA-01`–`CSA-68`: 9 P0, 26 P1, 27 P2, 6 P3).
2. **Cross-View Integration Review (Local Multi-Account / Multi-Tab / VTT Runtime)**: `campaign-studio-integration-review.md` — 14 cross-app findings (`CS-INT-01`–`CS-INT-14`: 1 release blocker, 7 P1, 4 P2, 2 P4).

**Merged Scope**: **75 deduplicated work items** (100% coverage of `CSA-01`–`CSA-68` and `CS-INT-01`–`CS-INT-14`), ordered strictly by risk and dependency into **6 core execution phases** plus **1 optional P4 phase**.

> [!IMPORTANT]
> **North-Star Test (End-to-End Acceptance)**: A DM with two same-named campaigns and 15 minutes before play can pick the right campaign from Home or Classic (`Prepare`), collaborate with a co-DM without losing edits on `409` conflict retry, author and publish an encounter + map + public clue without silent data loss or step downgrades, open or resume the exact live run sheet in VTT without restarting an active run, see the pinned revision (`r1`) at the table, record a private outcome cleanly on completion, and return to Studio to plan the next session.

> [!CAUTION]
> **Realtime & Durability Invariant Gate (`[DURABILITY GATE]`)**: Phases marked `[DURABILITY GATE]` touch canonical publication, session-plan activation, run completion, `EncounterMaterializer`, `SessionPlanPanel`, or `DomainCommandService`. Per [AGENTS.md](../../../../AGENTS.md), every change to these paths must preserve PostgreSQL compare-and-swap semantics (`sessions.gameState` + `syncToken` + `stateVersion` committed atomically), pass `npm run test:integration --workspace nexus-vtt`, pass managed two-replica Playwright smoke tests including post-ACK `SIGKILL` recovery (`npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment`), and pass the conflict-enabled soak (`npm run test:soak:managed`) whenever realtime/command execution changes.

---

## 1. Execution Sequence Overview

```mermaid
flowchart TD
  P0["Phase 0: CI Safety Net & Two-Writer Red Test (CSA-67, CS-INT-09 red)"]
  P1["Phase 1: Conflicting Saves, Publication Integrity & Pinned Reads (CS-INT-09, CS-INT-01/CSA-14, CSA-15, CSA-16, CS-INT-04) [DURABILITY GATE]"]
  P2["Phase 2: Stop Silent Persistence Loss & First-Frame Fog (CSA-26, CSA-27, CSA-34, CSA-35, CSA-36/CS-INT-03, CSA-41..43, CSA-49, CSA-21, CSA-50, CSA-05, CSA-51, CSA-53)"]
  P3["Phase 3: Co-DM Identity, Edition Parity & Encounter Deployment (CSA-59/CS-INT-10, CS-INT-08, CSA-28, CSA-29, CSA-24/CSA-25/CS-INT-02) [DURABILITY GATE]"]
  P4["Phase 4: Connected Live Journey — Open, Resume, Restart, Nav & Close-Out (CS-INT-05, CS-INT-06, CS-INT-07, CS-INT-12, CSA-01, CSA-17, CSA-18, CSA-20, CSA-22) [DURABILITY GATE]"]
  P5["Phase 5: Player View Security, Audience Honesty, Contrast & Toolkit Fixes (CSA-44, CSA-52, CS-INT-11, CSA-04, CSA-09..12, CSA-23, CSA-30..33, CSA-37, CSA-40, CSA-45..48, CSA-54, CSA-02, CSA-06..08, CSA-56)"]
  P6["Phase 6: Backend Hardening, Responsive Polish, Legacy Cleanup & Full E2E Gate (CSA-60..63, CSA-68, CSA-38..39, CSA-55, CSA-57..58, CSA-03, CSA-13, CSA-19, CSA-65..66)"]
  P7["Phase 7 (Optional P4): Party Roster Linking & Codex B4 Citations (CS-INT-13, CSA-64/CS-INT-14)"]

  P0 --> P1 --> P2 --> P3 --> P4 --> P5 --> P6 -.-> P7
```

| Phase | Priority Focus | Merged Findings | Est. Effort | Durability Gate? |
| :--- | :--- | :--- | :---: | :---: |
| **Phase 0** | CI test gate + failing two-writer regression harness | `CSA-67` | 0.5 day | No |
| **Phase 1** | Conflicting saves (`409` retry), Session Plan publication integrity & VTT pinned reads | `CS-INT-09`, `CS-INT-01`/`CSA-14`, `CSA-15`, `CSA-16`, `CS-INT-04` | 2.5 days | **Yes** |
| **Phase 2** | Stop all silent Studio data loss (maps, encounters, NPCs, revisions) & VTT first-frame fog | `CSA-34`, `CSA-35`, `CSA-36`/`CS-INT-03`, `CSA-41`, `CSA-26`, `CSA-27`, `CSA-42`, `CSA-43`, `CSA-49`, `CSA-21`, `CSA-50`, `CSA-05`, `CSA-51`, `CSA-53` | 3 days | Partial (VTT scene fog) |
| **Phase 3** | Co-DM cross-account identity, 2014/2024 edition parity & Encounter deployment | `CSA-59`/`CS-INT-10`, `CS-INT-08`, `CSA-28`, `CSA-29`, `CSA-24`/`CSA-25`/`CS-INT-02` | 3 days | **Yes** |
| **Phase 4** | Connected VTT ↔ Studio journey (Open/Resume/Restart, scoped `Prepare`, shared "Next", safe run completion) | `CS-INT-05`, `CS-INT-06`, `CS-INT-07`, `CS-INT-12`, `CSA-01`, `CSA-17`, `CSA-18`, `CSA-20`, `CSA-22` | 3 days | **Yes** |
| **Phase 5** | Player View security & exit trap, honest audience labels, Parchment contrast & entity toolkit | `CSA-44`, `CSA-52`, `CS-INT-11`, `CSA-04`, `CSA-09`–`CSA-12`, `CSA-23`, `CSA-30`–`CSA-33`, `CSA-37`, `CSA-40`, `CSA-45`–`CSA-48`, `CSA-54`, `CSA-02`, `CSA-06`–`CSA-08`, `CSA-56` | 3 days | No |
| **Phase 6** | Backend UUID/resolver hardening, iPad/map/notes/assets polish, legacy Dexie cleanup & E2E sign-off | `CSA-60`–`CSA-63`, `CSA-68`, `CSA-38`, `CSA-39`, `CSA-55`, `CSA-57`, `CSA-58`, `CSA-03`, `CSA-13`, `CSA-19`, `CSA-65`, `CSA-66` | 2.5 days | No |
| **Phase 7** | Optional P4 extensions (roster link & Codex page citations) | `CS-INT-13`, `CSA-64`/`CS-INT-14` | Deferred | No |

---

## 2. Detailed Phase-by-Phase Implementation Plan

### Phase 0: Wire CI Gate Before Touching Product Code

**Goal**: Prevent `@nexus/campaign-studio` regressions and unrun server prep tests from entering `main` while Phases 1–6 land.

- **Findings**: `CSA-67`
- **Files**:
  - `.github/workflows/ci.yml`
- **Changes**:
  1. Add a required `studio-unit` job in `.github/workflows/ci.yml` running:
     - `npm run build:workspace-deps -- --workspace @nexus/campaign-studio`
     - `npm run lint --workspace @nexus/campaign-studio`
     - `npm test --workspace @nexus/campaign-studio`
     - `npm run build --workspace @nexus/campaign-studio`
  2. Add `apps/vtt/tests/integration/campaignStudioEncounters.test.ts` and `apps/vtt/tests/integration/campaignMembers.test.ts` to the `studio-journeys` integration test run in `.github/workflows/ci.yml`.
- **Phase 0 Verification**:
  - Run `npm run ci:preflight`
  - Run `npm run lint --workspace @nexus/campaign-studio`, `npm test --workspace @nexus/campaign-studio`, `npm run build --workspace @nexus/campaign-studio`
  - Verify `apps/vtt/tests/integration/campaignStudioEncounters.test.ts` and `campaignMembers.test.ts` pass against local Docker Postgres.

---

### Phase 1: Conflicting Saves, Publication Integrity & Pinned Table Reads `[DURABILITY GATE]`

**Goal**: Eliminate the release-blocking collaborator overwrite (`CS-INT-09`), stop Session Plan publication from downgrading edited steps or failing on missing library/encounter data (`CS-INT-01`/`CSA-14`, `CSA-15`, `CSA-16`), and ensure the VTT run sheet always reads the pinned revision (`CS-INT-04`).

#### 1A. Release Blocker — Session Plan Conflicting-Save Reconciliation (`CS-INT-09`)
- **Files**:
  - `apps/campaign-studio/src/features/section-shell/useBundleStore.ts`
  - `apps/campaign-studio/src/routes/SessionPlanRoute.tsx`
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.tsx`
  - `apps/campaign-studio/src/features/session-plan/sessionPlanMerge.ts` (new pure helper)
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
- **Changes**:
  1. **Capture base snapshot & revisions with the draft**: Store `{ baseSessionRevision, basePlanRevision, baseDraft }` in `SessionPlan` / `SessionPlanRoute` when the plan loads or commits. Do **not** let a 15-second focus refresh (`useBundleStore.ts:92-109`) or `409` reload silently advance the expected revisions submitted with an unmerged whole-plan draft (`campaign-bundle-api.ts:1831-1868,1945-1959`).
  2. **3-way field & beat reconciliation**: On `409` conflict (or focus refresh while dirty), fetch the latest server session + plan snapshot and run `mergeSessionPlanDraft(baseDraft, localDraft, remoteDraft)`:
     - Auto-merge disjoint fields (e.g., remote changed `sessionNotes` / private notes, local changed `playerFacing` teaser or different beat by stable `step.id`) and update base revisions to the merged remote revisions before retry.
     - Surface an explicit field/beat conflict resolution dialog whenever both editors modified the same field or the same beat ID, requiring a per-field/per-beat decision before retrying `Save`.
     - Replace `temporary-step-${steps.length + 1}` with `crypto.randomUUID()` so beats have stable IDs across concurrent inserts/deletes (partial of `CSA-22`).
  3. **Preserve dirty edits across focus refresh**: When focus refresh completes cleanly with no conflict, rebase untouched fields from server while preserving local dirty fields.
- **Regression Tests (write failing test first!)**:
  - Unit (`apps/campaign-studio/src/features/session-plan/sessionPlanMerge.test.ts` — ≥80% branch coverage): disjoint note vs player-facing merge, disjoint beat edits, concurrent inserts, same-beat conflict requiring explicit decision, intentional delete vs edit conflict.
  - Component (`apps/campaign-studio/src/routes/SessionPlanRoute.test.tsx`): simulate remote r1→r2 note save, local player-facing edit, focus refresh + `409` + Retry Save — assert retry payload preserves the remote private note AND the local player-facing teaser.
  - Real-Postgres E2E (`apps/vtt/tests/e2e/studio-authoring.smoke.spec.ts`): two-context (owner + co-DM or two tabs) test where remote saves private note (`r2`), local edits player teaser, triggers `409`, retries Save, reloads — assert **both** edits survive.

#### 1B. Populate Server `bundle.libraryObjects` & Fix Compendium Encounter Targets (`CSA-15`, `CSA-16`)
- **Files**:
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
  - `apps/campaign-studio/src/features/session-plan/buildSessionPlanModel.ts`
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.tsx`
- **Changes**:
  1. **`CSA-15`**: In `buildBundle` (`campaign-bundle-api.ts:1469-1551`), populate `bundle.libraryObjects` from all campaign objects: scenes (`scene-template`), maps, encounters, handouts, notes, NPCs, locations, quests, factions, and items with accurate `id`, `type`, `title`, and metadata. Remove the `.slice(0, 5)` truncation on `recentObjects` (`buildSessionPlanModel.ts:265`) and replace with scroll/search pagination.
  2. **`CSA-16`**: Stop tagging single SRD/homebrew monsters (`homebrew-*`, `srd-*`) as `type: 'encounter'` in `buildSessionPlanModel.ts:51-76`. Restrict `deploy-encounter` step targets to real `CampaignEncounter` UUIDs from `bundle.libraryObjects` (with a clear `"Create encounter from monster"` or link to Encounters for single monsters).
  3. **`CSA-16` (in-memory monster composition)**: When inserting or relinking an encounter in `SessionPlan.tsx:480-519,1736-1745` (and during publish compilation), resolve `encounterMonsters` directly from `bundle.encounters` by encounter UUID so newly linked encounters never publish with `monsters: []` before reload.

#### 1C. Typed Command Compilation, Deliberate Reminders & Unresolved Target Blocking (`CS-INT-01` / `CSA-14`)
- **Files**:
  - `apps/campaign-studio/src/features/session-plan/stepCommand.ts`
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.tsx`
  - `apps/campaign-studio/src/routes/SessionPlanRoute.tsx`
  - `apps/campaign-studio/src/services/campaign-prep-api.ts`
  - `apps/campaign-studio/src/features/session-plan/authoringAdapter.ts`
- **Changes**:
  1. Compile contract steps in `buildContractSteps` (`campaign-prep-api.ts:555-689`) from **typed command intent** via `toCommandSelectValue(step.command)` (`'open-scene'`, `'deploy-encounter'`, `'share-handout'`, `'reveal-entry'`, `'reminder'`), never switching on display label strings. Keep labels display-only.
  2. **Preserve deliberate reminders**: Keep explicit `'reminder'` steps distinct through save → reload → publish so draft mapping (`authoringAdapter.ts`) does not silently convert intentional reminders into `'open-entry'` notes or vice versa.
  3. **Block unresolved executable targets at publish**: Allow placeholder targets in drafts, but reject publication before sending `POST .../publish` if any executable step (`open-scene`, `deploy-encounter`, `share-handout`, `reveal-entry`) lacks a valid target UUID, returning a validation error with a direct focus/scroll link back to the offending step row.
- **Regression Tests**:
  - Unit (`apps/campaign-studio/src/services/campaign-prep-api.test.ts`, `stepCommand.test.ts`, `authoringAdapter.test.ts`, `buildSessionPlanModel.test.ts`): test insert, relink, command change (`open-scene`, `deploy-encounter`, `reveal-entry`, `share-handout`), deliberate `reminder`, unresolved target rejection, populated server `libraryObjects`, and newly linked encounter `encounterMonsters` through both immediate publish and save→reopen→publish.
  - E2E (`apps/vtt/tests/e2e/studio-deployment.smoke.spec.ts`): insert a new `Reveal entry` row and a new `Deploy encounter` row in the UI, publish **without reloading first**, and verify exact contract step kinds, dependency revisions, and live VTT action buttons.

#### 1D. VTT Pinned Entry Revision Parity (`CS-INT-04`)
- **Files**:
  - `apps/vtt/src/components/Panels/SessionPlanPanel.tsx`
  - `apps/vtt/src/components/Panels/CampaignEntryPanel.tsx`
  - `apps/vtt/src/services/campaignPrepClient.ts`
- **Changes**:
  1. Forward `revision` from `SessionPlanPanel.tsx:541-549` through `CampaignEntryPanel.tsx:22-51` and `campaignPrepClient.ts:203-213` to `GET /api/campaigns/:id/prep/objects/:objectId?revision=<n>`, matching `preparedScene.ts:10-26`.
  2. Include `revision` in `CampaignEntryPanel`'s React `useEffect` dependency array so switching between `r1` and `r2` of the same object ID refetches cleanly.
  3. Display a **`Pinned r{n}`** badge alongside a separate **`View latest in Studio`** link. If the requested pinned revision is missing (`404`), render a recoverable error instead of falling back to latest (`r2`).
- **Regression Tests**:
  - Unit (`apps/vtt/tests/unit/components/Panels/CampaignEntryPanel.test.tsx`, `campaignPrepClient.test.ts`): verify query string carries `?revision=1`, switching `r1 ↔ r2` refetches, and `404` renders error without substituting latest.
  - Integration / E2E (`studio-deployment.smoke.spec.ts`): publish `r1`, edit entry to `r2` in Studio, open `r1` step in VTT, verify `r1` text renders with `Pinned r1` badge.

#### Phase 1 Verification Gate
- `npm run build:workspace-deps -- --workspace @nexus/campaign-studio`
- `npm run lint --workspace @nexus/campaign-studio` && `npm test --workspace @nexus/campaign-studio` && `npm run build --workspace @nexus/campaign-studio`
- `npm test --workspace nexus-vtt -- tests/unit/components/Panels/CampaignEntryPanel.test.tsx tests/unit/services/campaignPrepClient.test.ts`
- `npm run test:integration --workspace nexus-vtt -- campaignStudioPublish campaignPrep.routes`
- `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment`

---

### Phase 2: Stop Silent Persistence Loss, Revision Corruption & First-Frame Fog

**Goal**: Eliminate every remaining silent data-loss bug confirmed live on production (`CSA-26`, `CSA-34`, `CSA-35`, `CSA-49` + P1s `CSA-21`, `CSA-36`/`CS-INT-03`, `CSA-42`, `CSA-43`, `CSA-51`) so what a DM saves in Studio persists across reload and reaches the first live VTT frame intact.

#### 2A. Map Pins, Linked Objects, Grid/Lighting/Fog Persistence & VTT First-Frame Fog (`CSA-34`, `CSA-35`, `CSA-36`, `CS-INT-03`, `CSA-41`)
- **Files**:
  - `packages/game-contracts/src/prep.ts`
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
  - `apps/campaign-studio/src/features/map-preparation/buildMapPreparationModel.ts`
  - `apps/campaign-studio/src/features/map-preparation/MapPreparation.tsx`
  - `apps/campaign-studio/src/routes/MapPreparationRoute.tsx`
  - `apps/campaign-studio/src/services/campaign-prep-api.ts`
  - `apps/vtt/src/components/Panels/SessionPlanPanel.tsx`
  - `apps/vtt/src/types/game.ts`
- **Changes**:
  1. **`CSA-34` & `CSA-41`**: Add optional `notes`, `locationId`, and `order` to `mapPinSchema` (`prep.ts:242-253`). Update `buildMapPreparationModel.ts:260-265` and `campaign-bundle-api.ts:1449-1530` to read/write `pin.linkedObjectRefs` (as well as `linkedObjectIds`) and derive `location.pinId` from pins so World's `"Has map pin"` filter works on server campaigns. Remove unused `mapChipFor` (`worldModels.ts:248`).
  2. **`CSA-35`**: Add optional `grid`, `lighting`, and `fogPreset` fields to `campaignMapSchema` (`prep.ts:261-288`) and round-trip them in `campaign-bundle-api.ts:837-854,1103-1134`. Render a lightweight visual grid/fog preview overlay on the Studio map canvas.
  3. **`CSA-36` & `CS-INT-03`**: Forward `mapModel.grid`, `lighting`, and `fogPreset` from `MapPreparationRoute.tsx:75-93` into `createSceneTemplateFromMap` (`campaign-prep-api.ts:462-532`), ensuring bundled library/generated images are uploaded via `ensureMapAsset` before creating the template. In VTT `SessionPlanPanel.tsx:386-448`, apply `fogPreset` (`full` / `unexplored` / `clear`) to VTT fog state **before** the first player-visible frame when creating a new scene or populating an empty first scene, while preserving existing live fog reveals when reusing an already-played scene.
- **Regression Tests**:
  - Contract unit (`packages/game-contracts`): schema parse tests for `mapPinSchema` (`notes`, `locationId`, `order`) and `campaignMapSchema` (`grid`, `lighting`, `fogPreset`).
  - Studio unit (`campaign-bundle-api.test.ts`, `buildMapPreparationModel.test.ts`, `MapPreparationRoute.test.tsx`, `worldModels.test.ts`): reload round-trip + `"Has map pin"` filter + `Create Scene` forwarding hex grid/lighting/fog.
  - VTT unit & Playwright (`SessionPlanPanel.test.tsx`, `studio-deployment.smoke.spec.ts`): offset hex grid, non-default lighting, and concealed (`full` fog) map verified with a **second player client** on first rendered frame, scene return, and reconnect (plus reuse preserving prior reveals).

#### 2B. Encounter Policy & NPC Persistence (`CSA-26`, `CSA-27`, `CSA-42`, `CSA-43`)
- **Files**:
  - `apps/campaign-studio/src/demo/ashes-of-veyra/types.ts`
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
  - `apps/campaign-studio/src/features/encounters/EncounterEditor.tsx`
  - `apps/campaign-studio/src/features/encounters/EncountersSection.tsx`
  - `packages/character-creator/src/generators/npcGenerator.ts`
  - `apps/campaign-studio/src/features/npcs/QuickNpcModal.tsx`
  - `apps/campaign-studio/src/features/npcs/NpcsSection.tsx`
- **Changes**:
  1. **`CSA-26` & `CSA-27`**: Declare `hpPolicy`, `initiativePolicy`, `customName`, `faction`, and `fixedHp` on `CampaignEncounter` / `EncounterComponent` and preserve all 5 in `normalize('encounter')` (`campaign-bundle-api.ts:668-747`). In `EncounterEditor.tsx:408-412`, store raw `event.target.value` on `onChange` and trim only on blur/save.
  2. **`CSA-42` & `CSA-43`**: Declare optional `portraitUrl` on `CampaignNpc` and preserve validated `portraitUrl` in `normalize('npc')` (`campaign-bundle-api.ts:486-501`). Fix `npcGenerator.ts:187-188` to read `alignments.map((a) => a.name)` instead of `Object.keys(alignments)`, persist `alignment` (and personality traits) in `QuickNpcModal.tsx:113-125`, and add a `CR` input to `NpcsSection.tsx:326-346`.
- **Regression Tests**:
  - Unit: `campaign-bundle-api.test.ts`, `EncounterEditor.test.tsx`, `npcGenerator.test.ts`, `QuickNpcModal.test.tsx`, `NpcsSection.test.tsx`.
  - Real-Postgres E2E (`studio-authoring.smoke.spec.ts`): save & reload encounter with `Roll on Deploy` / `Group` / `Neutral` / `"Goblin Boss"`, and NPC with `portraitUrl`, `CR`, and Quick-Rolled string alignment.

#### 2C. Revision History Normalization & Session Plan Restore (`CSA-49`, `CSA-21`, `CSA-50`)
- **Files**:
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
  - `apps/campaign-studio/src/features/revisions/RevisionHistoryModal.tsx`
  - `apps/campaign-studio/src/features/revisions/revisionModel.ts`
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.tsx`
- **Changes**:
  1. **`CSA-49`**: In `fetchObjectRevisions` (`campaign-bundle-api.ts:2882-2904`), transform every server revision row's `data` through `entityFromData` / field normalization into `snapshot` matching `currentDraft` (so historical revisions never fall back to `{ ...currentDraft }`).
  2. **`CSA-21`**: Pass the real `model.planId` / `sessionId` and a real `onRestore` callback from `SessionPlan.tsx:1278-1298` that updates local plan state and commits via `saveDraft` / `PUT .../authoring`.
  3. **`CSA-50`**: Label demo revisions clearly as sample preview (or show empty demo notice), reset `selectedIndex` when `objectId`/`isOpen` changes, and fix `restoreRevisionPatch` (`revisionModel.ts:107-112`) to restore type-safe defaults (`undefined`/`[]`/`false`) instead of coercing every missing key to `''`.
- **Regression Tests**:
  - Unit: `campaign-bundle-api.test.ts`, `RevisionHistoryModal.test.tsx`, `revisionModel.test.ts`, `SessionPlan.test.tsx`.
  - Real-Postgres E2E (`studio-authoring.smoke.spec.ts`): edit a location through v1→v2, open History, assert Rev #1 diff shows v1 values, click Restore, reload, and confirm v1 persisted.

#### 2D. Remaining Single-Field Persistence Fixes (`CSA-05`, `CSA-51`, `CSA-53`)
- **Files**:
  - `apps/campaign-studio/src/features/campaigns/CampaignSettingsModal.tsx`
  - `apps/campaign-studio/src/features/notes/NotesSection.tsx`
  - `apps/campaign-studio/src/features/mentions/MentionTextarea.tsx`
- **Changes**:
  1. **`CSA-05`**: Send `description: description.trim()` (empty string, not `undefined`) in `CampaignSettingsModal.tsx:104-110`.
  2. **`CSA-51`**: Read `bundle.campaign.playerCharacters ?? bundle.catalog.playerCharacters ?? []` in `NotesSection.tsx:60` and keep both synced in `buildBundle`.
  3. **`CSA-53`**: Pass `itemType: 'adventuring_gear'` in `MentionTextarea.tsx:141`.
- **Regression Tests**: Unit tests in `CampaignSettingsModal.test.tsx`, `NotesSection.test.tsx`, `MentionTextarea.test.tsx`.

#### Phase 2 Verification Gate
- `npm run build:workspace-deps -- --workspace @nexus/campaign-studio`
- `npm run lint --workspace @nexus/campaign-studio` && `npm test --workspace @nexus/campaign-studio` && `npm run build --workspace @nexus/campaign-studio`
- `npm test --workspace @nexus/character-creator` (for `npcGenerator.ts`)
- `npm run test:integration --workspace nexus-vtt -- campaignPrep.routes`
- `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment`

---

### Phase 3: Co-DM Cross-Account Identity, Edition Parity & Encounter Deployment `[DURABILITY GATE]`

**Goal**: Make co-DM collaboration and owner execution work cleanly across two distinct accounts (`CSA-59`/`CS-INT-10`), align 2014 vs 2024 rules across every Studio and VTT surface (`CS-INT-08`, `CSA-28`), and make Encounter deployment and `"Add to draft…"` reliable and policy-accurate (`CSA-24`/`CSA-25`/`CS-INT-02`, `CSA-29`).

#### 3A. Co-DM Publication vs Owner Execution & Campaign-Authorized Assets (`CSA-59` / `CS-INT-10`)
- **Files**:
  - `apps/campaign-studio/src/routes/SessionPlanRoute.tsx`
  - `apps/campaign-studio/src/services/campaign-prep-api.ts`
  - `apps/vtt/server/campaign-prep/EncounterMaterializer.ts`
  - `apps/vtt/server/routes/campaignActors.ts`
  - `apps/vtt/server/routes/handoutAssetUrl.ts`
  - `apps/vtt/server/routes/documents.ts`
  - `apps/vtt/server/repositories/DashboardRepository.ts`
  - `apps/vtt/src/services/preparedScene.ts`
- **Changes**:
  1. **Split publish vs activate UI controls**: Wire `Play` / `Open table and run sheet` / `Restart` to owner-only `canActivate` (not `canPublish`) in `SessionPlanRoute.tsx:360-364,410-413`. For co-DMs (`canPublish && !canActivate`), render **`Copy published plan link`** so they can hand off to the owner without hitting `403`.
  2. **Campaign-scoped EncounterMaterializer ownership**: Replace `existing.ownerId !== request.principalId` in `EncounterMaterializer.ts:538-555` (`assertOwned`) with campaign-scoped authorization (verify `existing.campaignId === request.campaignId` and caller has DM/co-DM prep access to `request.campaignId`), allowing owner and co-DM to alternate materializing/republishing the same encounter cleanly.
  3. **Campaign-authorized pinned assets for cross-account handouts & scenes**: In `campaignActors.ts:57-74`, `handoutAssetUrl.ts:28-43`, and `preparedScene.ts:41-81`, resolve pinned assets authorized via the campaign's published prep dependency/asset grants (keeping private user libraries isolated); for pure text reveals, send server-validated public text directly without failing on owner asset lookup. Preflight referenced assets as the intended consumer before publish.
  4. **Co-DM access parity**: Include co-DM campaigns in `documents.ts:145-148` (`getUserAllowedCampaigns`), `campaignActors.ts:153-156` (`GET .../encounters/:runId`), and `DashboardRepository.ts:80-88`.
- **Regression Tests**:
  - Integration (`apps/vtt/tests/integration/campaignStudioEncounters.test.ts`, `campaignMembers.test.ts`, `campaignStudioPublish.test.ts`): owner materializes → co-DM republishes/materializes same encounter → owner republishes (both creator orders); co-DM uploads handout/map & publishes → owner activates & reveals → player receives actual asset/text; missing asset fails preflight clearly.
  - Unit (`SessionPlanRoute.test.tsx`): co-DM sees `Copy published plan link` and no enabled activation button.

#### 3B. Edition Parity (2014 vs 2024) & Server Monster Catalog (`CS-INT-08`, `CSA-28`)
- **Files**:
  - `apps/campaign-studio/src/services/campaign-bundle-api.ts`
  - `apps/campaign-studio/src/features/encounters/monsterCatalog.ts`
  - `apps/campaign-studio/src/features/encounters/EncountersSection.tsx`
  - `apps/campaign-studio/src/features/encounters/EncounterEditor.tsx`
  - `apps/campaign-studio/src/features/encounters/encounterDraft.ts`
  - `apps/vtt/server/campaign-prep/EncounterMaterializer.ts`
  - `apps/vtt/src/components/campaign-home.tsx`
- **Changes**:
  1. **`CS-INT-08`**: Initialize `bundle.catalog.edition` (and display ruleset) from the server campaign's actual `edition` (`2014` | `2024`) inside `buildBundle` (`campaign-bundle-api.ts:1469-1483`) instead of inheriting `2024` from `createEmptyBundle`. Disclose edition/format defaults in Home's short creation form (`campaign-home.tsx`).
  2. **`CSA-28`**: Wire `useMonsterCatalog(bundle)` into `EncounterEditor` and `EncountersSection` so server rules catalog monsters load for the campaign's actual edition (`2024` or `2014`) with static `SRD_MONSTERS` as offline fallback.
  3. **`EncounterMaterializer.ts:195-210`**: Read campaign edition from the campaign record rather than defaulting missing edition silently to `2014`.
- **Regression Tests**:
  - Unit (`campaign-bundle-api.test.ts`, `monsterCatalog.test.ts`, `EncounterEditor.test.tsx`, `EncounterMaterializer.test.ts`): verify a `2014` campaign and a `2024` campaign with identical party & encounter composition report consistent edition across Overview, Balance, Encounter Rating, monster catalog query (`?ruleset=2014|2024`), and pinned definition.

#### 3C. Encounter Deployment, `"Add to draft…"` & Runtime HP/Initiative Policies (`CSA-24`, `CSA-25`, `CS-INT-02`, `CSA-29`)
- **Files**:
  - `apps/campaign-studio/src/services/studioApi.ts`
  - `apps/campaign-studio/src/features/encounters/EncountersSection.tsx`
  - `apps/campaign-studio/src/features/encounters/EncounterEditor.tsx`
  - `apps/vtt/server/commands/DomainCommandService.ts`
  - `apps/vtt/server/campaign-prep/EncounterMaterializer.ts`
- **Changes**:
  1. **`CSA-25` & `CS-INT-02` (`Add to draft…`)**: Replace the broken `addEncounterBeatToSessionPlan` shortcut with a named draft session picker (`Add to draft…`) that targets the selected session's `session-plan` object ID (never falling back to `session.id`), reads `planRecord.revision.data`, appends a valid `sessionPlanStepSchema` beat (`estimatedMinutes`, `visibility`, `encounterRef`) with `requestId: crypto.randomUUID()` and incremented `revision`, and uses the existing revision-checked planner write (preserving every existing beat).
  2. **`CSA-24` & `CS-INT-02` (`Deploy now`)**: Remove the guaranteed-404 `/prep/objects/:id/materialize-encounter` call (call `/prep/encounters/:id/materialize` directly), fetch authenticated user ID via `ensureSession()` instead of `'studio-dm'`, read `sceneTemplateRef.id` from active plan steps, and route owner **`Deploy now`** into the owner's connected VTT table with the exact encounter preselected for confirmation on the current scene (no manual scene UUID copy-paste; keep materialization, deployment, and combat start distinct). Remove unused `deployEncounterToSessionPlan` (`studioApi.ts:194-213`).
  3. **`CSA-29` (`DomainCommandService` policies)**: Honor `hpPolicy` (`average`, `roll-on-deploy`, `fixed` with `fixedHp`), `initiativePolicy` (`individual`, `group`, `manual`), `customName`, and `faction` inside `DomainCommandService.handleDeployEncounter` (`:834,882`), preserving deterministic retry idempotency (`requestId`). Stop fabricating `ac:10, hp:10` for unlinked monsters in `EncountersSection.tsx:311-319`; validate against catalog/homebrew before materialization. Mark waves/relative placements explicitly deferred to v2 (or hide unsupported controls).
- **Regression Tests**:
  - Unit (`apps/campaign-studio/src/services/studioApi.test.ts` — new file, ≥80% coverage; `EncountersSection.test.tsx`): test `Add to draft…` across 2 draft sessions preserving prior beats, valid `requestId` + `revision`, and no `404` or `'studio-dm'`.
  - Server integration (`apps/vtt/tests/integration/campaignStudioEncounters.test.ts`, `DomainCommandService` unit/integration): test group initiative, fixed HP, roll-on-deploy HP, custom name, faction, and exact-once deployment across `requestId` retries.
  - Managed soak & E2E: run `npm run test:e2e --workspace nexus-vtt -- studio-deployment` (including post-ACK `SIGKILL`) and `npm run test:soak:managed` because `DomainCommandService` changed.

#### Phase 3 Verification Gate
- `npm run build:workspace-deps -- --workspace @nexus/campaign-studio`
- `npm run lint --workspace @nexus/campaign-studio` && `npm test --workspace @nexus/campaign-studio` && `npm run build --workspace @nexus/campaign-studio`
- `npm run test:integration --workspace nexus-vtt -- campaignStudioEncounters campaignStudioPublish campaignMembers`
- `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment`
- `npm run test:soak:managed -- --rooms 4 --clients-per-room 2 --duration 3m` (verify `/api/metrics/multiplayer` clean)

---

### Phase 4: Connected Live Journey — Open, Resume, Restart, Navigation & Close-Out `[DURABILITY GATE]`

**Goal**: Make VTT Home, Classic Dashboard, Studio, and the live VTT Run Sheet agree on **which campaign, prepared session, published revision, and live run** the DM is looking at (`CS-INT-05`, `CS-INT-06`, `CS-INT-07`, `CS-INT-12`), and finish the Session Plan workspace ergonomics (`CSA-17`, `CSA-18`, `CSA-20`, `CSA-22`, `CSA-01`).

#### 4A. Shared Role-Filtered Read Model & Distinct Open / Resume / Restart (`CS-INT-05`, `CS-INT-07`, `CSA-22`)
- **Files**:
  - `apps/vtt/server/repositories/DashboardRepository.ts`
  - `apps/vtt/server/repositories/CampaignPrepRepository.ts`
  - `apps/vtt/server/routes/dashboard.routes.ts`
  - `apps/vtt/server/routes/campaignPrep.routes.ts`
  - `apps/vtt/src/components/Dashboard.tsx`
  - `apps/vtt/src/components/Dashboard/tableAction.ts`
  - `apps/vtt/src/components/campaign-home.tsx`
  - `apps/vtt/src/components/Panels/SessionPlanPanel.tsx`
  - `apps/campaign-studio/src/routes/SessionPlanRoute.tsx`
  - `apps/campaign-studio/src/services/campaign-prep-api.ts`
- **Changes**:
  1. **Unified campaign summary (`CS-INT-07`)**: Extend the dashboard read model (`DashboardRepository.ts`) to return role-filtered prep status per campaign UUID (without fetching full prep bundles): `edition`, `mode`, `capabilities`, `nextPlannedSession` (using Studio's exact selection rule from `overviewModel.ts:474-503`), `recentlyEditedSession`, `latestPublishedRevision`, and `activeRuns[]` (`activationId`, `planId`, `pinnedRevision`, `roomCode`, `currentBeat`, `status`). Include **`Shared with me`** campaigns for prep-only co-DMs; relabel Classic's existing field to **`Recently edited`**, and show distinct **`Live now`**, **`Next planned`**, and **`Recently edited`** badges on Home and Classic.
  2. **Distinct Open / Resume / Restart & revision comparison (`CS-INT-05`)**:
     - Compare `activation.pinnedRevision` against `latestPublishedRevision` in Studio (`campaign-prep-api.ts:828-906`, `SessionPlanRoute.tsx:135-158,248-278`). When live differs from published, display **`Live r2 · Published r4`**.
     - **Resume** opens the connected VTT table via `V/components/Dashboard.tsx:272-293` carrying `campaignId` + `activationId` (never issuing a second activation, preserving beat progress). Keep safe fallback for exactly one rotated room code; prompt owner to choose when >1 active candidate exists.
     - **Restart run** is a separate confirmed owner action that starts a new run with a fresh `requestId` (retrying reuses the same `requestId`).
     - In `V/components/Panels/SessionPlanPanel.tsx:479-505`, clear step feedback and deployed encounter ID caches whenever `activation.id` changes so restarting cannot reuse an old combat run.
     - Show **`Open table and run sheet`** after activation (`CSA-22`) instead of leaving the DM stranded in Studio.

#### 4B. Scoped `Prepare` Launchers, Return Links, Auth Wall & Mobile Drawer A11y (`CS-INT-06`, `CSA-01`)
- **Files**:
  - `apps/vtt/src/utils/productUrls.ts`
  - `apps/vtt/src/components/campaign-home.tsx`
  - `apps/vtt/src/components/Dashboard.tsx`
  - `apps/campaign-studio/src/routes/CampaignRootRoute.tsx`
  - `apps/campaign-studio/src/routes/CampaignLandingRoute.tsx`
  - `apps/campaign-studio/src/features/studio-shell/StudioFrame.tsx`
  - `apps/campaign-studio/src/features/studio-shell/StudioCampaignRail.tsx`
  - `apps/campaign-studio/src/features/studio-shell/StudioTopBar.tsx`
- **Changes**:
  1. **`CS-INT-06`**: Add a UUID-aware Studio URL builder (`buildCampaignStudioUrl(campaignId, section?)`) in `productUrls.ts:28-35`. Add **`Prepare`** beside **`Open table`** on every owned/co-DM campaign card in both Home (`campaign-home.tsx`) and Classic (`Dashboard.tsx`), and offer **`Prepare first session`** immediately after creating a campaign (using the returned UUID, never relying on last-visited fallback). Keep the global Studio launcher explicitly labeled as browse/resume.
  2. **Labeled VTT return link in both Studio layouts**: Add a visible text link back to VTT Home in both expanded desktop rail (`1440×900`) and compact top bar (`820×900` / `390×900`).
  3. **Auth wall (`CSA-01` + `CS-INT-06`)**: On `CampaignLandingRoute.tsx:33-66`, render **`Sign in and continue`** (redirecting to `/lobby` with validated internal return path) alongside `Retry`, and keep **`Explore Ashes of Veyra`** visible when signed out.
  4. **390px Drawer Focus Trap (`CS-INT-06`)**: Move focus into the mobile navigation drawer on open, mark background content `inert` while open, and restore focus to the triggering menu button on `Escape` / close.

#### 4C. Safe VTT Run Completion & Outcome Retry (`CS-INT-12`)
- **Files**:
  - `apps/vtt/src/components/Panels/SessionPlanPanel.tsx`
  - `apps/vtt/server/repositories/CampaignPrepRepository.ts`
- **Changes**:
  1. In `CampaignPrepRepository.ts:1183-1205`, check idempotency replay lookup (`requestId`) **before** rejecting writes on completed runs so a dropped save response retried after completion succeeds cleanly.
  2. In `SessionPlanPanel.tsx:36-94,627-635,717-753`, when unsaved outcome text exists on finish, offer **`Save outcome and finish`** or **`Finish without outcome`**. Retain outcome text until save confirmation. After completion (and across reload), render a completed-run summary with a direct **`Review in Studio`** link to the campaign's Studio Inbox (never marking the authored session complete solely because a run ended).

#### 4D. Session Plan Workspace Ergonomics (`CSA-17`, `CSA-18`, `CSA-20`, `CSA-22`)
- **Files**:
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.tsx`
  - `apps/campaign-studio/src/features/session-plan/SessionPlan.module.css`
- **Changes**:
  1. **`CSA-17`**: Make Session Plan grid columns responsive at `1440×900` (with expanded rail) and add an explicit **Inspector drawer toggle** at `<=1180px` so Dependencies, Readiness, References, and History are always reachable.
  2. **`CSA-18`**: Wire `"More session actions"` (`...`) to an accessible menu (`Export Run Sheet`, `Edit in Planner`, `View History`, `Archive`) and replace the dead `"Draft ▾"` button with a non-button status badge (or revision popover).
  3. **`CSA-20`**: Replace the plain `<textarea>` in `StepRow` (`:1804-1820`) with `MentionTextarea` and wire `"@ Reference"` to trigger its autocomplete dropdown.
  4. **`CSA-22`**: Pass live draft state to `RunSheetExportModal` (`Preview`), refresh `dependencies` on edit, guard `checklist.length === 0` (`0%`, not `NaN%`), and fix the `<kbd>Ctrl K</kbd>` shortcut conflict inside the library search bar.

#### Phase 4 Verification Gate
- Unit tests (`DashboardRepository`, `CampaignPrepRepository`, `SessionPlanPanel`, `productUrls`, `StudioFrame`, `SessionPlan`, `CampaignLandingRoute`).
- Full browser journey E2E (`studio-deployment.smoke.spec.ts`): start at **Home** with two same-named campaigns (remembered A, create B), click **`Prepare`** on B (verify B opens, not A), publish, click **`Open table and run sheet`** (no manual URL jump), advance to beat 4, publish `r4` while `r2` is live (verify `Live r2 · Published r4`), **`Resume`** (verify no second activation and beat 4 preserved), record outcome with dropped-response retry + finish + reload (verify completed summary + Studio Inbox link + private recap with untouched player teaser), and test `390px` keyboard drawer focus + Escape.
- Run `npm run test:integration --workspace nexus-vtt` + `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment`.

---

### Phase 5: Player View Security, Audience Honesty, Contrast & Entity Toolkit Fixes

**Goal**: Eliminate every remaining Player View leak/trap, fix WCAG contrast failures in Parchment/light mode, make audience labels honest, and fix all broken P1/P2 Studio entity tools (Overview, One-Shot, Items, Factions, Quests, Relationship Web, World, Seeding, Search).

#### 5A. Player View Security, Exit Trap & Honest Audience Status (`CSA-44`, `CSA-52`, `CS-INT-11`)
- **Files**:
  - `apps/campaign-studio/src/features/section-shell/SectionRoute.tsx`
  - `apps/campaign-studio/src/features/section-shell/EditableSection.tsx`
  - `apps/campaign-studio/src/features/factions/FactionsSection.tsx`
  - `apps/campaign-studio/src/features/quests/QuestsSection.tsx`
  - `apps/campaign-studio/src/features/notes/NotesSection.tsx`
  - `apps/campaign-studio/src/features/notes/notesModels.ts`
- **Changes**:
  1. **`CSA-52`**: Hoist `PlayerViewBanner` (`"Exit player view preview"`) to `SectionRoute.tsx` so toggling Player View on a private note can never trap the DM.
  2. **`CSA-44`**: Check `usePlayerView().isPlayerView` in `FactionsSection.tsx:413-421` (hide `Hidden Agenda`) and `QuestsSection.tsx:316-364` (hide `Resolution` on incomplete quests and hide unrevealed `clueIds`).
  3. **`CS-INT-11`**: Relabel note audience states clearly in `NotesSection.tsx` / `notesModels.ts`: **`Private`**, **`Audience selected (table broadcast unavailable)`**, **`Ready for reveal`**, and **`Sent to this room`** (only after VTT reveal). Keep Player View clearly labeled as a DM preview aid.

#### 5B. Parchment / Light-Mode WCAG AA Contrast (`CSA-04`)
- **Files**:
  - `apps/campaign-studio/src/styles/design-tokens.css`
  - `apps/campaign-studio/src/features/items/ItemCard.module.css`
  - `apps/campaign-studio/src/features/campaign-overview/OneShotHub.module.css`
  - `apps/campaign-studio/src/features/assets/AssetsSection.module.css`
  - `apps/campaign-studio/src/features/campaign-overview/PartyMemberModal.module.css`
  - `apps/campaign-studio/src/features/revisions/RevisionHistoryModal.module.css`
- **Changes**:
  - Point `--studio-surface-sunken` to a light surface token (`--studio-surface-muted` / `--studio-canvas`) in light/Parchment themes instead of `var(--studio-chrome)`, and replace `var(--studio-chrome)` with `var(--studio-surface-muted)` on light content cards and `<select>` controls so every box/select meets ≥4.5:1 WCAG AA contrast.

#### 5C. Overview, One-Shot Hub, Items/Treasury & Sessions Read-Only Guards (`CSA-09`–`CSA-12`, `CSA-23`, `CSA-30`–`CSA-33`)
- **Files**:
  - `apps/campaign-studio/src/features/campaign-overview/{campaign-overview.tsx,OneShotHub.tsx,oneShotModel.ts,OverviewPanel.tsx,PartyMemberModal.tsx}`
  - `apps/campaign-studio/src/features/sessions/{sessionsModels.ts,SessionsSection.tsx}`
  - `apps/campaign-studio/src/features/items/{itemSearch.ts,ItemsSection.tsx,hoard/HoardBuilderModal.tsx,SrdItemPicker.tsx,useSrdCatalog.ts,srdFallbackCatalog.ts,wealthTracker.ts,itemTypeIcons.ts}`
  - `apps/campaign-studio/src/features/player-view/playerViewModel.ts`
- **Changes**:
  1. **`CSA-09`**: Resolve actual item kind (`'secret'` when ID exists in `bundle.secrets`) in `campaign-overview.tsx:164-170` before calling `store.removeItem` and surface `SaveResult` errors.
  2. **`CSA-10` & `CSA-11`**: Hydrate `OneShotHub` `targetBudgetMinutes` from `session?.durationHours * 60` (creating Session 1 if absent); fix `ONE_SHOT_TEMPLATE_STEPS` to use valid `sessionPlanAuthoringStepSchema` kinds (`'scene'`, `'encounter'`, `'closing'`) with `order`, `track`, and `visibility`.
  3. **`CSA-12` & `CSA-23`**: Gate Party CRUD, Overview row Pin/Archive, and Sessions planning actions on `store.editable` and display inline error alerts on failed `SaveResult`.
  4. **`CSA-30`–`CSA-33`**: Change `itemSearch.ts:276` `rarity:` from `.includes()` to exact normalized match; disable `HoardBuilderModal` `"Add All"` in read-only mode, check each `addItem` result, and add `encounter` holder option; retire/unify `SrdItemPicker` onto `useSrdCatalog` with 5xx/network fallback and align empty-party size (`4`); update Compendium tab header to reflect active `?ruleset=` and format `itemType`/`rarity` labels in `filterPlayerViewItem`.

#### 5D. Factions, Quests, Relationship Web, Map/World Stubs & Shell Polish (`CSA-37`, `CSA-40`, `CSA-45`–`CSA-48`, `CSA-54`, `CSA-02`, `CSA-06`–`CSA-08`, `CSA-56`)
- **Files**:
  - `apps/campaign-studio/src/features/factions/{FactionsSection.tsx,FactionRelationshipMap.tsx,FactionGeneratorModal.tsx,factionsModels.ts}`
  - `apps/campaign-studio/src/features/quests/QuestsSection.tsx`
  - `apps/campaign-studio/src/features/relationship-web/{RelationshipWebModal.tsx,relationshipGraphModel.ts}`
  - `apps/campaign-studio/src/features/map-preparation/MapPreparation.tsx`
  - `apps/campaign-studio/src/features/world/WorldSection.tsx`
  - `apps/campaign-studio/src/features/campaigns/{CampaignSettingsModal.tsx,CampaignRecovery.tsx}`
  - `apps/campaign-studio/src/services/{campaign-bundle-api.ts,fixtureClone.ts}`
  - `apps/campaign-studio/src/features/moods/{MoodContext.tsx,MoodPickerModal.tsx,moodModel.ts}`
  - `apps/campaign-studio/src/demo/fixture-registry/entityIndex.ts`
- **Changes**:
  1. **`CSA-45`, `CSA-46`, `CSA-47`**: Simplify faction relationship selector to persisted symmetric edges (`Ally`, `Rival`, `Neutral`) updating both endpoints symmetrically (see Section 4 decision #4); split `Primary Asset` and `Vulnerability` into separate inputs in `FactionGeneratorModal`, backfill `factionIds` on generated NPCs; make `"Relationship Web"` open a real modal/sub-view usable at `<1020px`.
  2. **`CSA-48` & `CSA-54`**: Add quest-level `factionIds` & `locationIds` pickers in `QuestForm`; implement `handleRemoveLink` for `'ally'`/`'rival'` in `RelationshipWebModal`, filter unsupported source/target pairs, check `SaveResult`, and reset modal zoom/pan/filters on reopen.
  3. **`CSA-37` & `CSA-40`**: Guard Map toolbar `onCapability` behind `!editable`; replace `"Open map options"` stub with real rename/duplicate/delete menu; wire `WorldSection` `"Create scene"` to `createSceneTemplateFromMap` / map prep route.
  4. **`CSA-02`, `CSA-06`, `CSA-07`, `CSA-08`, `CSA-56`**: Hide/disable rail Settings when `!activeCampaign`; reload `SectionContext` store after `CampaignSettingsModal` save; add `credentials: 'include'` & `<Link>` in `CampaignRecovery`; fix `seedFromFixture` (`imagePath`, `secrets[].revealed = false`, no duplicate clue notes, `revisionOf` links); consolidate single `MoodProvider` with immutable updates; index `party-member` in `entityIndex.ts` for `Ctrl+K` search.

#### Phase 5 Verification Gate
- Unit tests (≥80% coverage on every touched file) for `FactionsSection`, `QuestsSection`, `NotesSection`, `OneShotHub`, `itemSearch`, `HoardBuilderModal`, `FactionGeneratorModal`, `RelationshipWebModal`, `fixtureClone`, `entityIndex`.
- Run `npm run lint --workspace @nexus/campaign-studio` && `npm test --workspace @nexus/campaign-studio` && `npm run build --workspace @nexus/campaign-studio`.
- Playwright desktop + Parchment theme + Player View regression checks (`npm run test:e2e --workspace nexus-vtt -- studio-authoring`).

---

### Phase 6: Backend Hardening, Responsive Polish, Legacy Cleanup & Final E2E Sign-Off

**Goal**: Harden all prep API routes and dependency resolvers (`CSA-60`–`CSA-62`), resolve remaining secondary UX gaps (`CSA-38`, `CSA-39`, `CSA-55`, `CSA-57`, `CSA-58`, `CSA-03`, `CSA-13`, `CSA-19`), delete the orphaned v1 Dexie/Codex shell (`CSA-63`), reconcile docs/capabilities (`CSA-65`, `CSA-66`), and close remaining unit/E2E coverage gaps (`CSA-68`).

- **Backend Hardening (`CSA-60`, `CSA-61`, `CSA-62`)**:
  - Add shared `isUuid(objectId)` validation middleware returning `400` on all 8 `:objectId` routes in `apps/vtt/server/routes/campaignPrep.routes.ts`.
  - Derive `CAMPAIGN_ENTRY_KINDS` directly from `campaignEntryKindSchema.options` in `CampaignPrepDependencyResolver.ts:40-67`; align `campaignObjectStatusSchema` with `OBJECT_STATUSES`; validate encounter `nexusStudio.fields` on authoring.
  - Document `POST .../retire` (`CSA-61`) as lifecycle API-only (or wire into `"More session actions"` if desired).
- **Responsive Map, Notes, Undo & Assets Polish (`CSA-38`, `CSA-39`, `CSA-55`, `CSA-57`, `CSA-58`)**:
  - Map: drag-to-pan + minimap sync, pin layer assignment + safe layer deletion fallback, keyboard pin placement, `Escape` drawer close, z-index fix for `Close panel`, and fix `768px` iPad overflow; measure real library map dimensions & add demo transient notice (`CSA-39`).
  - Notes/Secrets/Inbox: add reorder UI (or remove unused `reorderNotes`), persist `handout.summary`, add `ConfirmDialog`/Undo to Secrets & Inbox delete, reset `SecretModal.selectedEntityId` on open (`CSA-55`).
  - Undo/Shell: preserve recent `removed` archive map across focus reloads (or look up archived status), surface pin/reload errors, handle orphan `planSessions` (`CSA-57`).
  - Assets: add Download + `"Create Handout Note"` actions and scan `assetId` across maps, scene templates, handouts, session plans, and NPC portraits in `assetUsage.ts` (`CSA-58`).
- **Legacy Cleanup & Doc Alignment (`CSA-63`, `CSA-03`, `CSA-13`, `CSA-19`, `CSA-65`, `CSA-66`)**:
  - Delete orphaned v1 Dexie/Codex `pages/*`, `components/{layout,campaign,editor,session,world}/*`, `db/schema.ts`, `stores/campaignStore.ts`, `hooks/*`, `services/{codex-api,export.service}.ts`, `serverStoreStub.ts`, and unused packages (`dexie`, `d3`, `react-arborist`, `react-big-calendar`, `fuse.js`, `file-saver`) from `apps/campaign-studio/package.json` & `vite.config.ts` (keeping live `components/ui/{ConfirmDialog,dialog,button}.tsx`).
  - Gate or remove experimental `"Chat Prep"` stub (`CSA-19`); remove dead props/aliases (`CSA-03`, `CSA-13`); prune obsolete `CapabilityNotice` registry entries and fix `'local-demo'`/`'disabled'` labels (`CSA-66`); update `campaign-studio-sidecar-plan.md` to match ADR 0006's in-memory privacy rule and deferred Phase 5 push (`CSA-65`).
- **Coverage Closure (`CSA-68`)**:
  - Add missing standalone unit tests (`ConflictDialog.tsx`, `undoToast.tsx`, `SectionRoute.tsx`, `useSectionQuery.ts`, `LocationTree.tsx`, `StudioTopBar.tsx`, `srd-items-api.ts`, `SessionPlanEncounterDeployer.ts`).
- **Phase 6 Final Sign-Off Verification**:
  - `npm run ci:preflight` && `npm run type-check`
  - `npm run lint --workspace @nexus/campaign-studio` && `npm test --workspace @nexus/campaign-studio` && `npm run build --workspace @nexus/campaign-studio`
  - `npm run test:ci` inside `apps/vtt`
  - `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment` (desktop + iPad `768×1024` + mobile `390×900` + `SIGKILL` recovery)
  - Post-deploy smoke verification against homelab `https://app.nexusvtt.com/codex-dm/` using `AUDIT Studio Bot` (creating & cleaning up `AUDIT-` test campaign).

---

### Phase 7 (Optional / Post-Signoff P4 Opportunities)

- **`CS-INT-13` (Optional VTT Character Link on Studio Party Slots)**: Add `"Link existing character"` to `PartyMemberModal.tsx` storing an authorized VTT character ID + reviewed level snapshot (preserving manual placeholders and story hooks; prompting before recalculating balance on level drift).
- **`CSA-64` / `CS-INT-14` (NexusCodex B4 Page Citations)**: Once Codex library access is enabled, allow attaching permitted B4 page citations (`docs/codex/dm-reference-library.md`) to Session Plan beats via `/api/documents` and `/api/search/quick`, opening in the DM panel without copying private text to player payloads.

---

## 3. Complete Traceability Matrix (All 68 `CSA-*` + All 14 `CS-INT-*`)

### Integration Review Findings (`CS-INT-01`–`CS-INT-14`)

| Integration ID | Priority | Merged Completeness Audit ID(s) | Assigned Phase |
| :--- | :---: | :--- | :---: |
| `CS-INT-09` | **Release Blocker (P0)** | Related to `CSA-22`, `CSA-57` | **Phase 1A** |
| `CS-INT-01` | P1 (P0 in audit) | `CSA-14` (plus `CSA-15`, `CSA-16`) | **Phase 1B–1C** |
| `CS-INT-04` | P1 | *Net-new VTT runtime gap* | **Phase 1D** |
| `CS-INT-03` | P1 (P0 in audit) | `CSA-35`, `CSA-36` (+ VTT fog gap) | **Phase 2A** |
| `CS-INT-10` | P1 | `CSA-59` (+ co-DM activate & asset gaps) | **Phase 3A** |
| `CS-INT-08` | P1 | `CSA-26`, `CSA-28`, `CSA-29` (+ 2014/2024 catalog bug) | **Phase 3B** |
| `CS-INT-02` | P1 (P0 in audit) | `CSA-24`, `CSA-25` | **Phase 3C** |
| `CS-INT-05` | P1 | `CSA-22` (+ live revision & cache gaps) | **Phase 4A** |
| `CS-INT-07` | P2 | `CSA-59` (+ Classic/Home "Next" summary) | **Phase 4A** |
| `CS-INT-06` | P2 | `CSA-01`, `CSA-03`, `CSA-38` (+ UUID `Prepare` & 390px focus) | **Phase 4B** |
| `CS-INT-12` | P2 | *Net-new VTT completion/retry gap* | **Phase 4C** |
| `CS-INT-11` | P2 | Complements `CSA-44`, `CSA-51`, `CSA-52` | **Phase 5A** |
| `CS-INT-13` | P4 | Complements `CSA-12` | **Phase 7** |
| `CS-INT-14` | P4 | `CSA-64` | **Phase 7** |

### Completeness Audit Findings (`CSA-01`–`CSA-68`)

| Phase | Completeness Audit IDs Covered | Count |
| :--- | :--- | :---: |
| **Phase 0** | `CSA-67` | 1 |
| **Phase 1** | `CSA-14`, `CSA-15`, `CSA-16` | 3 |
| **Phase 2** | `CSA-05`, `CSA-21`, `CSA-26`, `CSA-27`, `CSA-34`, `CSA-35`, `CSA-36`, `CSA-41`, `CSA-42`, `CSA-43`, `CSA-49`, `CSA-50`, `CSA-51`, `CSA-53` | 14 |
| **Phase 3** | `CSA-24`, `CSA-25`, `CSA-28`, `CSA-29`, `CSA-59` | 5 |
| **Phase 4** | `CSA-01`, `CSA-17`, `CSA-18`, `CSA-20`, `CSA-22` | 5 |
| **Phase 5** | `CSA-02`, `CSA-04`, `CSA-06`, `CSA-07`, `CSA-08`, `CSA-09`, `CSA-10`, `CSA-11`, `CSA-12`, `CSA-23`, `CSA-30`, `CSA-31`, `CSA-32`, `CSA-33`, `CSA-37`, `CSA-40`, `CSA-44`, `CSA-45`, `CSA-46`, `CSA-47`, `CSA-48`, `CSA-52`, `CSA-54`, `CSA-56` | 24 |
| **Phase 6** | `CSA-03`, `CSA-13`, `CSA-19`, `CSA-38`, `CSA-39`, `CSA-55`, `CSA-57`, `CSA-58`, `CSA-60`, `CSA-61`, `CSA-62`, `CSA-63`, `CSA-65`, `CSA-66`, `CSA-68` | 15 |
| **Phase 7** | `CSA-64` | 1 |
| **Total** | **`CSA-01`–`CSA-68` (100% covered, 0 duplicates)** | **68** |

---

## 4. Recommended Product Defaults (Resolving Audit Section 8)

To execute Phases 1–6 cleanly without stalling on open questions, this plan adopts the following defaults (aligned with `campaign-studio-integration-review.md`):

1. **Encounter Deployment (`CSA-24`, `CSA-25`, `CS-INT-02`)**: Replace manual Scene UUID entry with **`Add to draft…`** (named session picker writing via revision-checked planner API) and **`Deploy now`** (owner-only handoff to connected VTT with encounter preselected for confirmation on the active scene).
2. **Encounter Waves & Relative Placements (`CSA-29`)**: Honor `hpPolicy`, `initiativePolicy`, `customName`, and `faction` in `DomainCommandService` during Phase 3; formally defer multi-wave / relative-placement authoring to v2.
3. **NexusCodex Document Citations (`CSA-64`, `CS-INT-14`)**: Defer to Phase 7 behind Codex library access; delete unreachable legacy `CodexPage.tsx` and `codex-api.ts` in Phase 6.
4. **Faction Relationship Taxonomy (`CSA-45`, `CSA-46`)**: Simplify UI to persisted symmetric `Ally` / `Rival` / `Neutral` edges in Phase 5 rather than expanding the faction contract prematurely.
5. **Map Grid/Fog Overlay (`CSA-35`, `CS-INT-03`)**: Persist `grid`, `lighting`, and `fogPreset` on `campaign-map`, forward into `scene-template`, enforce first-frame fog in VTT, and render a lightweight non-blocking grid/fog preview overlay in Studio.
6. **Chat Prep & Legacy Dexie Code (`CSA-19`, `CSA-63`)**: Hide/remove the experimental `"Chat Prep"` stub and delete the orphaned v1 Dexie pages/stores/dependencies in Phase 6.
7. **`POST .../retire` (`CSA-61`)**: Keep `/retire` as a backend lifecycle endpoint; Studio uses `/archive` + `/restore` unless retirement UX is later requested.
