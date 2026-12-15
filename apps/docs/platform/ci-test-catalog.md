---
title: CI Test Catalog
description: Every automated test job in the Nexus pipelines, what it verifies, where it runs, and how to debug it.
---

# CI test catalog

One entry per automated test job. Fully documented entries show the level of
detail to aim for; the rest are stubs to fill in as each job is next touched.
Pipeline mechanics (lanes, catalog, delivery) live in
[CI/CD pipeline architecture](./ci-cd-pipelines.md).

For each job, record: **Purpose**, **Trigger and gating**, **Workflow and job
id**, **What it runs**, **Environment**, **Artifacts on failure**, **Known
flakes or failure modes**, and **How to reproduce locally**.

## Index

| Job                                    | Workflow                               | Lane            | Gating | Documented |
| -------------------------------------- | -------------------------------------- | --------------- | ------ | ---------- |
| VTT: managed E2E smoke                 | `nightly.yml` (`vtt-e2e`)              | Weekly          | No     | Yes        |
| Repository CI contracts                | `ci.yml` (`repository-contracts`)      | PR              | Yes    | Stub       |
| VTT: lint, type-check, and build       | `ci.yml` (`vtt-static`)                | PR              | Yes    | Stub       |
| VTT: unit tests (shards 1-3)           | `ci.yml` (`vtt-unit`)                  | PR              | Yes    | Stub       |
| VTT: UI layout tests                   | `ci.yml` (`vtt-ui`)                    | PR              | Yes    | Stub       |
| VTT: asset-service tests               | `ci.yml` (`asset-service`)             | PR              | Yes    | Stub       |
| VTT: database integration suite        | `nightly.yml` (`vtt-integration`)      | Weekly          | No     | Stub       |
| VTT: gateway route matrix              | `ci.yml` (`gateway-contracts`)         | PR              | Yes    | Stub       |
| VTT: aggregate coverage                | `ci.yml` (`vtt-coverage`)              | PR              | Yes    | Stub       |
| Control API: validation                | `ci.yml` (`control-api`)               | PR              | Yes    | Stub       |
| Forge                                  | `ci.yml` (`forge`)                     | PR              | Yes    | Stub       |
| Codex                                  | `ci.yml` (`codex`)                     | PR              | Yes    | Stub       |
| Codex extraction evaluation tests      | `codex-ci.yml` (`test-inventory`)      | PR and weekly   | PR only | Yes       |
| Documentation checks                   | `ci.yml` (`docs`)                      | PR              | Yes    | Stub       |
| Security validation                    | `ci.yml` (`security`)                  | PR              | Yes    | Stub       |
| Multiplayer soak and chaos             | `nightly.yml` / `multiplayer-soak.yml` | Weekly          | No     | Stub       |
| Codex full validation                  | `nightly.yml` (`codex-integration`)    | Weekly          | No     | Stub       |
| Codex OCR: download and execute models | `nightly.yml` (`ocr-model-warmup`)     | Weekly          | No     | Stub       |
| Codex OCR: RTX A2000 CUDA validation   | `nightly.yml` (`a2000-gpu`)            | Weekly (opt-in) | No     | Stub       |
| Full security validation               | `nightly.yml` (`security`)             | Weekly          | No     | Stub       |

The aggregate `All required checks` job in `ci.yml` is what branch protection
requires; it is not a test itself.

## The managed E2E smoke suite

The E2E job below runs the command `npm run test:e2e` from `apps/vtt`,
which executes `apps/vtt/scripts/run-e2e-smoke.js`. That script starts the
isolated stack in `apps/vtt/docker/docker-compose.smoke.yml` (PostgreSQL, Redis,
two backend replicas, the asset service, and the production frontend), runs the
Playwright `chromium` project against it with one worker and one CI retry, and
tears the stack down. The `ui` Playwright project is not part of this run.

Specs in `apps/vtt/tests/e2e/`:

| Spec                              | Covers                                                                                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `system.smoke.spec.ts`            | Service health and guest session round-trip, the complete dice runtime asset graph, bundled Character Forge rendering, offline reload of the warmed shell |
| `journey.smoke.spec.ts`           | A guest host rolls 3D dice and reconnects after backend downtime; the lobby stays usable while the asset service recovers                                 |
| `multiplayer.smoke.spec.ts`       | Two participants converge across replicas through reconnects, a restart, and a stale-base conflict; backend `SIGKILL` after a game-state ACK              |
| `multiplayer-chaos.smoke.spec.ts` | Four clients keep one total order through retries and a replay gap                                                                                        |
| `character-casting.smoke.spec.ts` | Two clients share spellcasting resources through command retry and reconnect |
| `creator-host-matrix.smoke.spec.ts` | Forge and VTT resume, save, and reload reference builds from both editions, with automated accessibility checks for the 2024 Fighter |
| `request-security.smoke.spec.ts` | Browser request protections and credential throttling |
| `simple-player.smoke.spec.ts` | Phone and tablet journeys for joining, character claims, HP, dice, movement, and reconnect |
| `studio-authoring.smoke.spec.ts` | Session authoring, publishing and activation, plus persisted items, holders, inbox notes, and pins |
| `studio-deployment.smoke.spec.ts` | Published maps, handouts, and encounters reach the live VTT |

These are the only CI tests that exercise the real production images, PostgreSQL,
two replicas, and delta-sync together, so they are the main guard for the
realtime invariants in `apps/vtt/CLAUDE.md` (ACK only after commit,
compare-and-swap writes, version-neutral reconnects, event order).

### Campaign Studio regression gates

The `studio-journeys` job in `ci.yml` is required by the aggregate check
when the gateway is affected. It builds shared dependencies and uses PostgreSQL
for the Studio publication, restore and outcome integration tests. It runs
the signed-out Chromium suite and the two managed spec files above with zero
retries. A required scenario must appear exactly once and pass on its first
attempt. Optional screenshot baselines are separate. The job uploads reports
for diagnosis. Run the following from the repository root with Chromium,
Docker and an isolated test database configured.

```sh
npm run build:contracts
npm run test:affected-targets
npm test --workspace @nexus/campaign-studio
npm run test:integration --workspace nexus-vtt -- campaignStudioPublish
npm run test:studio --workspace nexus-vtt -- --workers=2 --retries=0
npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment --retries=0
```

For a machine-readable report, set `PLAYWRIGHT_JSON_OUTPUT_FILE` to an
absolute file path, add `--reporter=list,json` to the browser command and run
`node scripts/ci/verify-studio-report.mjs <file> demo` or use `live` for
the managed tests. The affected-target suite tests report rejection for
missing, duplicated, interrupted, skipped, failed, timed-out and retried cases.
Before eligible promotion, `delivery.yml` reruns managed Studio journeys on
the candidate images and compares the tested digests before promotion.
The weekly job includes four synthetic search sizes. Search correctness gates
the run. Median timings are diagnostic and depend on runner load.

### VTT: managed E2E smoke (weekly)

- **Purpose:** prove the stack works as deployed across two replicas and databases.
- **Trigger and gating:** run weekly from `nightly.yml` against the current `main` SHA.
- **Workflow and job id:** `.github/workflows/nightly.yml`, `vtt-e2e`.
- **What it runs:** executes `npm run test:e2e` from `apps/vtt`.
- **Environment:** `ubuntu-latest`, 35-minute timeout.
- **Artifacts on failure:** `weekly-playwright-smoke-report` (14 days).
- **Reproduce locally:** `cd apps/vtt && npm run test:e2e` (see
  [Testing Nexus VTT](/vtt/developer/testing)).

## Codex extraction evaluation tests

The reusable Codex workflow checks service test inventory and runs
`npm run test:codex-eval` on the checked-out source. The affected-target
catalog routes changes to Codex scripts and labels into this workflow, which
also runs from weekly validation. Tests use a synthetic fixture and run without
model, database, or object-store services. CI logs report scorer and CLI
failures. Run the same command from the repo root.

## Stubs

Copy the template below under a new heading for each job in the index.

```md
### <job name>

- **Purpose:**
- **Trigger and gating:**
- **Workflow and job id:**
- **What it runs:**
- **Environment:**
- **Artifacts on failure:**
- **Known failure modes:**
- **Reproduce locally:**
```
