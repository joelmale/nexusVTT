---
title: CI Test Catalog
description: Reference for every automated test and validation job in the Nexus pipelines, what it verifies, where it runs, and how to reproduce it locally.
---

# CI test catalog

One entry per automated test or validation job across the Nexus workflows.
Pipeline architecture (lanes, service catalog, delivery, Dependabot) lives in
[CI/CD pipeline architecture](./ci-cd-pipelines.md).

Each entry records: **Purpose**, **Trigger and gating**, **Workflow and job
id**, **What it runs**, **Environment**, **Artifacts on failure**, **Known
failure modes**, and **How to reproduce locally**.

## Index

| Job | Workflow | Lane | Gating | Documented |
| --- | --- | --- | --- | --- |
| Repository CI contracts | `ci.yml` (`repository-contracts`) | PR & push | Yes | Yes |
| VTT: lint, type-check, and build | `ci.yml` (`vtt-static`) | PR & push | Yes | Yes |
| VTT: unit tests (shards 1–3) | `ci.yml` (`vtt-unit`) | PR & push | Yes | Yes |
| VTT: UI layout tests | `ci.yml` (`vtt-ui`) | PR & push | Yes | Yes |
| VTT: aggregate coverage | `ci.yml` (`vtt-coverage`) | PR & push | Yes (advisory %) | Yes |
| Studio: lint, unit tests, and build | `ci.yml` (`studio-unit`) | PR & push | Yes | Yes |
| Studio: capture through live deployment | `ci.yml` (`studio-journeys`) | PR & push | Yes | Yes |
| VTT: asset-service tests | `ci.yml` (`asset-service`) | PR & push | Yes | Yes |
| VTT: gateway route matrix | `ci.yml` (`gateway-contracts`) | PR & push | Yes | Yes |
| Control API: validation | `ci.yml` (`control-api`) | PR & push | Yes | Yes |
| Forge | `ci.yml` (`forge`) / `forge-ci.yml` | PR & push | Yes | Yes |
| Codex | `ci.yml` (`codex`) / `codex-ci.yml` | PR & push | Yes | Yes |
| Codex extraction evaluation tests | `codex-ci.yml` (`test-inventory`) | PR, push & weekly | PR only | Yes |
| Documentation checks | `ci.yml` (`docs`) | PR & push | Yes | Yes |
| Security validation | `ci.yml` (`security`) / `security-reusable.yml` | PR & push | Advisory in PR / Gating in Delivery | Yes |
| VTT: database integration suite | `nightly.yml` (`vtt-integration`) | Weekly | No | Yes |
| VTT: managed E2E smoke | `nightly.yml` (`vtt-e2e`) | Weekly | No | Yes |
| Codex full validation | `nightly.yml` (`codex-integration`) | Weekly | No | Yes |
| Codex OCR: download and execute models | `nightly.yml` (`ocr-model-warmup`) | Weekly | No | Yes |
| Codex OCR: RTX A2000 CUDA validation | `nightly.yml` (`a2000-gpu`) | Weekly (opt-in) | No | Yes |
| Full security validation | `nightly.yml` (`security`) | Weekly | No | Yes |
| Multiplayer soak and chaos | `nightly.yml` / `multiplayer-soak.yml` | Weekly | No | Yes |

The aggregate `All required checks` job (`required`) in `ci.yml` is what branch
protection requires; it summarizes the affected jobs and is not a test itself.

## PR and push CI jobs (`ci.yml`)

### Repository CI contracts

- **Purpose:** verify monorepo lockfile, service catalog, Docker build
  contracts, singleton dependencies, CI contract tests, and workflow YAML
  before/alongside application suites.
- **Trigger and gating:** always runs on PRs, pushes to `main`, `merge_group`,
  and `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `repository-contracts`.
- **What it runs:** `check:workspace-lock`, `check:service-catalog`,
  `check:docker-build-contracts`, `check:singleton-deps`, `test:ci-contracts`
  (7 Vitest suites including `test:ops` / `check-compose-drift`), and
  `check:workflows` (`actionlint`).
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 15-minute timeout.
- **Artifacts on failure:** none (errors print directly to job logs).
- **Known failure modes:** lockfile drift after editing a workspace
  `package.json`, uncatalogued Codex services, duplicate `pdfjs-dist` copies,
  or `actionlint` errors in modified workflows.
- **Reproduce locally:** `npm run ci:preflight` (also runs
  `check:startup-migrations`).

### VTT: lint, type-check, and build

- **Purpose:** catch ESLint warnings/errors, TypeScript errors, circular
  imports, missing dice assets, and client/server build regressions in VTT.
- **Trigger and gating:** runs when `vtt` is affected or on `workflow_dispatch`;
  required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `vtt-static`.
- **What it runs:** `build:contracts`, then inside `apps/vtt`: `lint`,
  `type-check`, `check:cycles`, `check:dice-assets`, `build:all`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 20-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** unbuilt workspace contract packages locally, ESLint
  warnings (zero warnings allowed), or import cycles introduced in `src/`.
- **Reproduce locally:** `npm run build:contracts` from root, then inside
  `apps/vtt`: `npm run lint`, `npm run type-check`, `npm run check:cycles`,
  `npm run check:dice-assets`, and `npm run build:all`.

### VTT: unit tests (shards 1–3)

- **Purpose:** run the full VTT Vitest unit suite in parallel across three
  shards and collect raw coverage blobs with source-SHA provenance.
- **Trigger and gating:** runs when `vtt` is affected or on `workflow_dispatch`;
  required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `vtt-unit` (`shard: [1, 2, 3]`).
- **What it runs:** `build:contracts`, then `npm run test:unit -- --shard=<n>/3`
  with `--coverage` (per-shard thresholds set to `0`), blob reporter, and
  `scripts/ci/coverage-manifest.mjs create`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`,
  `NODE_OPTIONS=--max-old-space-size=4096`, 15-minute timeout per shard.
- **Artifacts on failure:** uploads `vtt-coverage-unit-<n>` (`apps/vtt/.vitest-reports/`,
  7 days retention) on success so `vtt-coverage` can merge them.
- **Known failure modes:** memory pressure in large jsdom tests or unmocked
  browser globals.
- **Reproduce locally:** `cd apps/vtt && npm run test:unit` (add
  `--shard=1/3` to isolate a single shard).

### VTT: UI layout tests

- **Purpose:** run Playwright visual/layout checks in the `ui` project using
  Chromium.
- **Trigger and gating:** runs when `vtt` is affected or on `workflow_dispatch`;
  required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `vtt-ui`.
- **What it runs:** installs Chromium, builds contracts, and runs
  `npm run test:ui -- --workers=4 --retries=0`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, Chromium, 15-minute
  timeout.
- **Artifacts on failure:** `playwright-ui-report`
  (`apps/vtt/playwright-report/` and `apps/vtt/test-results/e2e/`, 14 days
  retention, uploaded whenever not cancelled).
- **Known failure modes:** CSS/layout regressions or flaky timing with zero
  retries.
- **Reproduce locally:** `cd apps/vtt && npm run test:ui -- --workers=4 --retries=0`.

### VTT: aggregate coverage

- **Purpose:** verify that all three unit shards came from the exact source SHA,
  merge coverage blobs, and report deltas against `coverage-targets.json`.
- **Trigger and gating:** runs after `vtt-unit` when `vtt` is affected or on
  `workflow_dispatch`; job success is required by `All required checks`, while
  coverage percentages themselves are advisory warnings.
- **Workflow and job id:** `.github/workflows/ci.yml`, `vtt-coverage`.
- **What it runs:** downloads `vtt-coverage-*`, validates provenance with
  `scripts/ci/coverage-manifest.mjs validate --unit-count 3 --integration-count 0`,
  merges reports via `vitest --merge-reports=.vitest-reports --coverage`, and
  runs `scripts/ci/coverage-warn.mjs`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 15-minute timeout.
- **Artifacts on failure:** `vtt-coverage-complete-<sha>`
  (`apps/vtt/coverage/`, 14 days retention).
- **Known failure modes:** missing or mismatched shard provenance if a single
  shard was rerun or failed to upload its manifest.
- **Reproduce locally:** `cd apps/vtt && npm run test:coverage`.

### Studio: lint, unit tests, and build

- **Purpose:** validate Campaign Studio (`@nexus/campaign-studio`) linting,
  unit tests, and production bundle.
- **Trigger and gating:** runs when `gateway` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `studio-unit`.
- **What it runs:** `npm run build:workspace-deps -- --workspace @nexus/campaign-studio`,
  then `lint`, `test`, and `build` in `@nexus/campaign-studio`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 20-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** stale shared package builds (`game-contracts`,
  `rules-5e`, `character-contracts`) when running locally without
  `build:workspace-deps`.
- **Reproduce locally:** run the same four commands from the repository root.

### Studio: capture through live deployment

- **Purpose:** verify Campaign Studio end to end, from database-backed
  publication/backup/member transactions through demo and live signed-in VTT
  authoring and deployment journeys.
- **Trigger and gating:** runs when `gateway` is affected or on
  `workflow_dispatch`; required by `All required checks`. Before eligible
  promotion, `delivery.yml` reruns the managed Studio specs against the
  candidate image digests and verifies digest equality.
- **Workflow and job id:** `.github/workflows/ci.yml`, `studio-journeys`.
- **What it runs:**
  1. `npm run test:integration --workspace nexus-vtt -- campaignStudioPublish campaignStudioEncounters campaignMembers`
     against PostgreSQL 16.
  2. `npm run test:studio --workspace nexus-vtt -- --workers=2 --retries=0 --reporter=list,json`
     verified with `node scripts/ci/verify-studio-report.mjs studio-demo.json demo`.
  3. `npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment --retries=0 --reporter=list,json`
     verified with `node scripts/ci/verify-studio-report.mjs studio-live.json live`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, Chromium, Docker,
  `postgres:16-alpine` service container (`studio_test`), 40-minute timeout.
- **Artifacts on failure:** `studio-<sha>` containing `studio-*.json`,
  `apps/vtt/test-results/studio/`, and `apps/vtt/test-results/e2e/` (14 days
  retention, uploaded whenever not cancelled).
- **Known failure modes:** `verify-studio-report.mjs` rejects missing,
  duplicated, interrupted, skipped, failed, timed-out, or retried required
  scenarios.
- **Reproduce locally:** run from the repository root with Chromium, Docker, and
  an isolated `DATABASE_URL` configured:

```sh
npm run build:contracts
npm run test:affected-targets
npm test --workspace @nexus/campaign-studio
npm run test:integration --workspace nexus-vtt -- campaignStudioPublish campaignStudioEncounters campaignMembers
npm run test:studio --workspace nexus-vtt -- --workers=2 --retries=0
npm run test:e2e --workspace nexus-vtt -- studio-authoring studio-deployment --retries=0
```

For machine-readable verification, set `PLAYWRIGHT_JSON_OUTPUT_FILE` to an
absolute path, pass `--reporter=list,json`, and run
`node scripts/ci/verify-studio-report.mjs <file> demo` (or `live`).

### VTT: asset-service tests

- **Purpose:** validate the standalone VTT asset service package.
- **Trigger and gating:** runs when `assets` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `asset-service`.
- **What it runs:** `build:contracts`, then `npm run test:asset-service` from
  `apps/vtt`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 15-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** unbuilt contract packages or sharp/file-system test
  mismatches.
- **Reproduce locally:** `cd apps/vtt && npm run test:asset-service`.

### VTT: gateway route matrix

- **Purpose:** verify the real production `apps/vtt/docker/nginx.conf` routing,
  admin-path denials, `/codex-api` allowlist, security headers, and isolated
  `:8081` admin listener against stub upstreams.
- **Trigger and gating:** runs when `gateway` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `gateway-contracts`.
- **What it runs:** `bash scripts/ci/gateway-route-matrix.sh`.
- **Environment:** `ubuntu-latest`, Docker only (no host ports published),
  10-minute timeout.
- **Artifacts on failure:** none (failing probes print to logs).
- **Known failure modes:** nginx rule ordering regressions, header drift from
  `private-admin-control-plane.md`, or missing path-normalization denials.
- **Reproduce locally:** `bash scripts/ci/gateway-route-matrix.sh` (runs in Git
  Bash on Windows as well).

### Control API: validation

- **Purpose:** lint, type-check, and test the private admin control plane API
  (`apps/control-api`).
- **Trigger and gating:** runs when `control_api` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `control-api`.
- **What it runs:** `build:contracts`, then `lint`, `type-check`, and `test` for
  `nexus-control-api`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 15-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** unbuilt `@nexus/rules-contracts` or ESLint errors.
- **Reproduce locally:** `npm run build:contracts`, then
  `npm run lint --workspace=nexus-control-api`,
  `npm run type-check --workspace=nexus-control-api`, and
  `npm run test --workspace=nexus-control-api`.

### Forge

- **Purpose:** validate Nexus Forge (`apps/forge`) types, lint, unit tests with
  existing coverage gates, and production build.
- **Trigger and gating:** runs when `forge` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml` (`forge`) calling
  `.github/workflows/forge-ci.yml` (`verify`).
- **What it runs:** `build:contracts`, then inside `apps/forge`:
  `npm exec tsc -- --noEmit`, `npm run lint`, `npm test -- --run --coverage`,
  and `npm run build`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`.
- **Artifacts on failure:** none.
- **Known failure modes:** coverage-threshold drops or stale shared character
  creator packages (`packages/character-creator`).
- **Reproduce locally:** `npm run build:contracts && npm run test:forge` (plus
  `npm run build --workspace=nexus-forge`).

### Codex

- **Purpose:** validate catalog-selected Nexus Codex Node and Python services,
  including `doc-api` unit and database-backed integration tests.
- **Trigger and gating:** runs when `codex` is affected or on
  `workflow_dispatch`; required by `All required checks`.
- **Workflow and job id:** `.github/workflows/ci.yml` (`codex`) calling
  `.github/workflows/codex-ci.yml` (`test-inventory`, `verify-doc-api-unit`,
  `verify-doc-api-integration`, `verify-services`, `verify-python-services`).
- **What it runs:**
  - `test-inventory`: `check-test-inventory.mjs` and `npm run test:codex-eval`.
  - `verify-doc-api-unit`: Prisma generate, unit tests, and build.
  - `verify-doc-api-integration`: `prisma migrate deploy` (not `db push`,
    preserving search triggers, GIN indexes, and `pg_trgm`) against an isolated
    schema `codex_api_<run>_<attempt>`, runs `npm run test:integration`, then
    drops the schema.
  - `verify-services`: catalog-generated Node matrix (Prisma generate when
    needed, `npm test`, `npm run lint` if configured, `npm run build`).
  - `verify-python-services`: Python `3.11`, `pip install -r requirements.txt`,
    `pytest --quiet`, and `compileall -q src`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1` (Python `3.11` for OCR),
  `postgres:16-alpine` (port `5433`) and `redis:7-alpine` (port `6380`) for
  `doc-api` integration.
- **Artifacts on failure:** none.
- **Known failure modes:** forgetting to update `apps/codex/scripts/check-test-inventory.mjs`
  when adding/removing tests, schema drift between Prisma migrations and models,
  or unbuilt `@nexus/document-contracts`.
- **Reproduce locally:** `npm run build:contracts && npm run test:codex` (or
  `npm run test:codex:integration` with PostgreSQL and Redis running).

### Codex extraction evaluation tests

- **Purpose:** verify the Codex extraction scorer and CLI against synthetic
  fixtures without requiring models, databases, or object storage.
- **Trigger and gating:** runs in `codex-ci.yml` whenever Codex (or its eval
  scripts/labels) is targeted and weekly in `nightly.yml`. Required on PRs
  when Codex is affected.
- **Workflow and job id:** `.github/workflows/codex-ci.yml`, `test-inventory`.
- **What it runs:** `node apps/codex/scripts/check-test-inventory.mjs` and
  `npm run test:codex-eval`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`.
- **Artifacts on failure:** none (logs report scorer/CLI failures).
- **Known failure modes:** scorer contract regressions or inventory mismatches.
- **Reproduce locally:** `npm run test:codex-eval`.

### Documentation checks

- **Purpose:** type-check Docusaurus config/components and build the unified
  site with `onBrokenLinks: 'throw'`, catching broken links, invalid MDX, and
  Mermaid syntax issues.
- **Trigger and gating:** runs when `docs` is affected or on
  `workflow_dispatch`; required by `All required checks`. Push-to-`main` runs
  also upload the `github-pages` artifact for `delivery.yml`.
- **Workflow and job id:** `.github/workflows/ci.yml`, `docs`.
- **What it runs:** `npm run test:docs` (`typecheck` + `build:docs`).
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, 15-minute timeout.
- **Artifacts on failure:** uploads `github-pages` (`apps/docs/build`, 7 days
  retention) on push-to-`main` runs only.
- **Known failure modes:** unescaped `<...>` or `{...}` in MDX prose, broken
  cross-plugin links (must use `/platform/...`, `/vtt/...`, etc.), or unquoted
  special characters in Mermaid labels.
- **Reproduce locally:** `npm run test:docs`.

### Security validation

- **Purpose:** run static code analysis, filesystem dependency scanning, and
  container image vulnerability scanning with SARIF reporting and provenance
  checks.
- **Trigger and gating:** runs on every `ci.yml` invocation (PR, push,
  `merge_group`, `workflow_dispatch`) and on every `delivery.yml` run.
  Currently **advisory in `ci.yml`** (`All required checks` emits a warning
  annotation on failure), **blocking in `delivery.yml`** before promotion or
  Pages deployment, and **blocking in `security.yml`** for release SBOMs.
- **Workflow and job id:** `.github/workflows/ci.yml` / `delivery.yml`
  (`security`), calling `.github/workflows/security-reusable.yml`
  (`verify-source`, `codeql`, `filesystem-scan`, `container-scan`).
- **What it runs:**
  - `codeql`: CodeQL `v4.39.7`, `javascript-typescript`, `security-extended`
    (`.github/codeql-config.yml`).
  - `filesystem-scan`: Trivy `v0.74.0` SARIF (`CRITICAL,HIGH,MEDIUM`) + blocking
    table (`CRITICAL,HIGH`, `ignore-unfixed: true`, `.trivyignore`) + CycloneDX
    SBOM on non-PR events.
  - `container-scan`: builds (with daily `APK_REFRESH`) or pulls exact
    immutable Delivery images, writes `security-provenance/<image>.json` via
    `image-provenance.mjs`, uploads SARIF, enforces Trivy `CRITICAL,HIGH`
    (unless `securityAdvisory: true`), and uploads provenance (PR) or SBOM +
    provenance (non-PR). PR CI skips container scans for Dependabot
    `npm_and_yarn` and `github_actions` bumps and excludes `codex-ocr`.
- **Environment:** `ubuntu-latest`, Docker Buildx, GHCR `:buildcache`.
- **Artifacts on failure:** SARIF uploaded to GitHub Security tab;
  `image-provenance-<name>-<sha>` (30d on PRs) or `sbom-<name>-<sha>` (90d on
  non-PRs).
- **Known failure modes:** newly disclosed fixed CVEs in transitive npm
  packages or Alpine OS layers, or missing `org.opencontainers.image.revision`
  labels.
- **Reproduce locally:** see [Security scanning](/vtt/SECURITY_SCANNING).

## Weekly validation jobs (`nightly.yml`)

`nightly.yml` (**Weekly Validation**) runs every Monday at 05:30 UTC (and on
manual dispatch) against `main` with full matrices.

### VTT: database integration suite

- **Purpose:** run VTT repository and API integration tests against real
  PostgreSQL and Redis containers (including compare-and-swap durability and
  ordered event journal transactions).
- **Trigger and gating:** weekly in `nightly.yml` (non-blocking for PRs).
- **Workflow and job id:** `.github/workflows/nightly.yml`, `vtt-integration`.
- **What it runs:** `docker compose -f docker/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from test`,
  followed by `down --volumes --remove-orphans` in `always()`.
- **Environment:** `ubuntu-latest`, Docker Compose, 30-minute timeout.
- **Artifacts on failure:** none (logs print to job output).
- **Known failure modes:** schema migration ordering mismatches or transaction
  contention under slow CI disk I/O.
- **Reproduce locally:** from `apps/vtt`:
  `docker compose -p nexus-vtt-db-test -f docker/docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from test`.

### VTT: managed E2E smoke

The job runs `npm run test:e2e` from `apps/vtt` (`apps/vtt/scripts/run-e2e-smoke.js`),
starting the isolated stack in `apps/vtt/docker/docker-compose.smoke.yml`
(PostgreSQL, Redis, two backend replicas, asset service, and production
frontend), running Playwright's `chromium` project with one worker and one CI
retry, and tearing the stack down. The `ui` Playwright project is separate.

Specs in `apps/vtt/tests/e2e/`:

| Spec | Covers |
| --- | --- |
| `system.smoke.spec.ts` | Service health and guest session round-trip, full dice runtime asset graph, bundled Character Forge rendering, offline reload of the warmed shell |
| `journey.smoke.spec.ts` | Guest host rolls 3D dice and reconnects after backend downtime; lobby stays usable while the asset service recovers |
| `multiplayer.smoke.spec.ts` | Two participants converge across replicas through reconnects, a restart, and a stale-base conflict; backend `SIGKILL` after a game-state ACK |
| `multiplayer-chaos.smoke.spec.ts` | Four clients keep one total order through retries and a replay gap |
| `character-casting.smoke.spec.ts` | Two clients share spellcasting resources through command retry and reconnect |
| `creator-host-matrix.smoke.spec.ts` | Forge and VTT resume, save, and reload reference builds from both editions, with automated accessibility checks for the 2024 Fighter |
| `request-security.smoke.spec.ts` | Browser request protections and credential throttling |
| `simple-player.smoke.spec.ts` | Phone and tablet journeys for joining, character claims, HP, dice, movement, and reconnect |
| `studio-authoring.smoke.spec.ts` | Session authoring, publishing and activation, plus persisted items, holders, inbox notes, and pins |
| `studio-deployment.smoke.spec.ts` | Published maps, handouts, and encounters reach the live VTT |

These are the primary end-to-end guard for the VTT durability and multiplayer
invariants documented in the repository `AGENTS.md` (ACK only after commit,
compare-and-swap writes, version-neutral reconnects, ordered event delivery).

- **Purpose:** prove the full stack works as deployed across two backend
  replicas, PostgreSQL, Redis, and the asset service, plus verify Studio
  campaign search correctness at four synthetic sizes.
- **Trigger and gating:** weekly in `nightly.yml` against `main` (non-blocking
  for PRs). The `studio-authoring` and `studio-deployment` specs also gate PRs
  in `studio-journeys` and promotion in `delivery.yml`.
- **Workflow and job id:** `.github/workflows/nightly.yml`, `vtt-e2e`.
- **What it runs:** `npm test --workspace @nexus/campaign-studio -- src/features/search/search.test.tsx`
  (four synthetic search sizes; correctness gates, median timings are
  diagnostic), then `npm run test:e2e` from `apps/vtt`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, Chromium, Docker Compose,
  35-minute timeout.
- **Artifacts on failure:** `weekly-playwright-smoke-report`
  (`apps/vtt/playwright-report/` and `apps/vtt/test-results/e2e/`, 14 days
  retention).
- **Known failure modes:** container startup latency or transient WebSocket
  reconnect races.
- **Reproduce locally:** `cd apps/vtt && npm run test:e2e` (see
  [Testing Nexus VTT](/vtt/developer/testing)).

### Codex full validation

- **Purpose:** run the entire `codex-ci.yml` matrix across every Codex Node and
  Python service plus `doc-api` integration tests regardless of which paths
  changed that week.
- **Trigger and gating:** weekly in `nightly.yml` (non-blocking).
- **Workflow and job id:** `.github/workflows/nightly.yml`, `codex-integration`
  (calls `.github/workflows/codex-ci.yml` with `--full` catalog matrices).
- **What it runs:** identical jobs to [Codex](#codex), with all services enabled
  and `run_integration: true`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, Python `3.11`,
  PostgreSQL 16, Redis 7.
- **Artifacts on failure:** none.
- **Known failure modes:** dependency drift in untouched services that PR path
  targeting skipped.
- **Reproduce locally:** `npm run build:contracts && npm run test:codex && npm run test:codex:integration`.

### Codex OCR: download and execute models

- **Purpose:** catch broken upstream model downloads, Hugging Face/ONNX
  incompatibilities, or embedding dimension regressions in `ocr-service`.
- **Trigger and gating:** weekly in `nightly.yml` (non-blocking).
- **Workflow and job id:** `.github/workflows/nightly.yml`, `ocr-model-warmup`.
- **What it runs:** installs `apps/codex/services/ocr-service/requirements.txt`,
  runs `ocr_engine.generate_embeddings(['nightly model validation'])`, asserts
  `dimension == 384` and 1 returned embedding, and prints GPU telemetry.
- **Environment:** `ubuntu-latest`, Python `3.11`, pip cache, 30-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** slow or rate-limited upstream model downloads or
  changed Python wheel compatibility.
- **Reproduce locally:** activate the `ocr-service` Python 3.11 virtualenv and
  run the inline check from `apps/codex/services/ocr-service`.

### Codex OCR: RTX A2000 CUDA validation

- **Purpose:** build `ocr-service` and assert real CUDA ONNX execution on the
  self-hosted RTX A2000 GPU host.
- **Trigger and gating:** weekly opt-in in `nightly.yml` only when repository
  variable `A2000_RUNNER_ENABLED == 'true'` or manual input `run_a2000` is true.
- **Workflow and job id:** `.github/workflows/nightly.yml`, `a2000-gpu`.
- **What it runs:** verifies `nvidia-smi`, builds
  `apps/codex/services/ocr-service/Dockerfile` as `nexus-codex-ocr:a2000`, runs
  `docker run --rm --interactive --gpus all` asserting `ocr_engine.has_cuda` and
  a 384-dimension embedding.
- **Environment:** `[self-hosted, linux, x64, a2000]` with NVIDIA Container
  Toolkit, 45-minute timeout.
- **Artifacts on failure:** none.
- **Known failure modes:** runner offline, driver/toolkit mismatch, or CPU-only
  ONNX fallback.
- **Reproduce locally:** on a CUDA-capable Docker host, run the `docker build`
  and `docker run --gpus all` steps from `nightly.yml`.

### Full security validation

- **Purpose:** run repository-wide CodeQL, Trivy filesystem scan, and container
  scans for **every** release image including advisory `codex-ocr` (which is
  skipped on PR CI).
- **Trigger and gating:** weekly in `nightly.yml` (non-blocking; `codex-ocr`
  remains `securityAdvisory: true`).
- **Workflow and job id:** `.github/workflows/nightly.yml`, `security` (calls
  `.github/workflows/security-reusable.yml` with `--full` matrices).
- **What it runs:** same steps as [Security validation](#security-validation)
  plus `codex-ocr` and CycloneDX SBOM uploads (90 days retention).
- **Environment:** `ubuntu-latest`, Docker Buildx.
- **Artifacts on failure:** SARIF in GitHub Security tab; `sbom-*-<sha>` (90d).
- **Known failure modes:** newly published CVEs appearing mid-week in base
  images or dependencies.
- **Reproduce locally:** see [Security scanning](/vtt/SECURITY_SCANNING).

### Multiplayer soak and chaos

- **Purpose:** stress-test the two-replica managed stack with concurrent rooms,
  reconnects, abrupt backend restarts, Redis interruptions, and PostgreSQL
  latency injection, verifying zero lost/duplicate events and state convergence.
- **Trigger and gating:** called weekly by `nightly.yml` (`10` rooms × `4`
  clients, `10m`, `20` events/sec, `chaos: true`) and manually via
  `workflow_dispatch` on `multiplayer-soak.yml` (non-blocking).
- **Workflow and job id:** `.github/workflows/nightly.yml` (`multiplayer-soak`)
  calling `.github/workflows/multiplayer-soak.yml` (`managed-stack`).
- **What it runs:** `node scripts/run-multiplayer-soak.js` inside `apps/vtt`
  with `--ack-timeout 45s --ack-p95 2s --reconnect-p95 15s`, using
  `docker-compose.smoke.yml` + `docker-compose.soak.yml`.
- **Environment:** `ubuntu-latest`, Node.js `26.5.1`, Docker Compose, 45-minute
  timeout (`SOAK_CHAOS_WARMUP_MS=30000`, `SOAK_CHAOS_OUTAGE_MS=15000`,
  `SOAK_CHAOS_LATENCY_DURATION_MS=60000`).
- **Artifacts on failure:** `multiplayer-soak-report` (`multiplayer-soak.json`,
  `multiplayer-soak.ready`, 14d, always uploaded) and
  `multiplayer-soak-failure-logs` (`multiplayer-soak-stack.log`, last 500 lines
  per container, 14d).
- **Known failure modes:** ACK or reconnect p95 latency spikes under shared
  runner CPU contention, or convergence errors after chaos restarts.
- **Reproduce locally:** `cd apps/vtt && npm run test:soak:managed -- --rooms 10 --clients-per-room 4 --duration 10m --events-per-second 20`.
