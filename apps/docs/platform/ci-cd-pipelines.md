---
title: CI/CD Pipeline Architecture and Guide
description: Affected-target CI, Campaign Studio regression gates, exact-source delivery, security policy, documentation deployment, Dependabot automation, and weekly validation.
---

# CI/CD pipeline architecture

Nexus uses one service catalog (`.github/ci/affected-targets.json`) to drive
validation jobs, container builds, and security scans across the monorepo.
Pull requests and pushes to `main` run targeted validation in **CI Pipeline**
(`.github/workflows/ci.yml`); pushes to `main` then trigger **Delivery Pipeline**
(`.github/workflows/delivery.yml`), which requires exact-source CI evidence,
publishes immutable container digests, scans those published images, runs a
candidate Campaign Studio smoke check before promotion, and deploys Docusaurus
to GitHub Pages. Broader system suites (VTT database integration, full managed
E2E, OCR model warmup, full advisory image scans, and multiplayer chaos soak)
run weekly in `.github/workflows/nightly.yml`.

This page reflects the checked-in configuration as of December 2026. Workflow
YAML files and `scripts/ci/` define execution behavior; GitHub branch
protection rules, repository variables, and `Allow auto-merge` are configured
separately in repository settings.

```mermaid
flowchart TB
  Catalog["Service catalog (affected-targets.json)"] --> CI["CI Pipeline (ci.yml)"]
  PR["Pull request / merge queue"] --> CI
  Main["Push to main"] --> CI
  Main --> Delivery["Delivery Pipeline (delivery.yml)"]
  Dep["Dependabot weekly (dependabot.yml)"] --> PR
  Dep --> AutoMerge["Auto-merge dev patch/minor (dependabot-auto-merge.yml)"]

  CI --> Studio["Studio unit + live journeys (when gateway affected)"]
  CI --> SecPR["Security reusable (CodeQL + Trivy fs + gating images)"]
  CI --> PagesArt["Validated github-pages artifact (push only)"]
  CI --> Gate["All required checks (aggregate gate)"]

  Gate --> Evidence["Exact-source CI evidence gate"]
  Evidence --> Delivery
  Delivery --> BuildPush["Build and push immutable sha-/candidate- images"]
  BuildPush --> SecDel["Security reusable (repository_scan=false, pull exact images)"]
  SecDel --> Promote["Candidate Studio smoke + digest check + tag YYYYMMDD-sha / latest"]
  Promote --> Manifest["release/images.json artifact (90d)"]

  PagesArt --> StageDocs["build-docs (reuse artifact or fallback rebuild)"]
  SecDel --> StageDocs
  StageDocs --> DeployDocs["Deploy GitHub Pages (docs-pages.yml manual fallback)"]

  Catalog --> Weekly["Weekly Validation (nightly.yml, Mon 05:30 UTC)"]
  Weekly --> Soak["Multiplayer Soak (multiplayer-soak.yml)"]
  Release["GitHub Release published"] --> RelSec["Release security wrapper (security.yml)"]
  RelSec --> SBOM["Attach CycloneDX SBOMs to release"]
```

## Workflow inventory

All 10 workflows under `.github/workflows/` are pinned to reviewed commit SHAs
for every third-party GitHub Action, with the matching release tag retained as
an inline comment.

| Workflow file | Workflow name | Triggers | Purpose | Gate role |
| --- | --- | --- | --- | --- |
| `ci.yml` | `CI Pipeline` | PR to `main`, push to `main`, `merge_group`, `workflow_dispatch` | Repository contracts, affected workspace validation, Campaign Studio gates, coverage aggregation, advisory security scan, Pages build | Aggregate check `All required checks` |
| `delivery.yml` | `Delivery Pipeline` | Push to `main`, `workflow_dispatch` | Verifies exact-source CI run, builds/pushes immutable images, runs blocking image security, runs candidate Studio smoke, promotes tags, deploys Pages | Blocks promotion and Pages deploy on failure |
| `codex-ci.yml` | `Codex CI` | `workflow_call` | Codex test inventory, synthetic extraction eval, `doc-api` unit/integration, catalog-driven Node & Python matrices | Called by `ci.yml` and `nightly.yml` |
| `forge-ci.yml` | `Forge CI` | `workflow_call` | Forge type-check, lint, tests with coverage, production build | Called by `ci.yml` |
| `security-reusable.yml` | `Reusable security validation` | `workflow_call` | CodeQL `security-extended`, Trivy `v0.74.0` fs & image scans, SARIF upload, provenance manifests, CycloneDX SBOMs | Advisory in `ci.yml`; blocking in `delivery.yml` & `security.yml` |
| `security.yml` | `Release security wrapper` | GitHub `release` (`published`), `workflow_dispatch` | Full security scan of release source SHA and all release images; attaches `*.cdx.json` SBOMs to published releases | Blocking for release SBOM attachment |
| `nightly.yml` | `Weekly Validation` | Cron `30 5 * * 1` (Mon 05:30 UTC), `workflow_dispatch` | VTT Docker DB integration, Studio 4-size search test + full managed E2E, Codex full validation, OCR warmup, full security (incl. `codex-ocr`), chaos soak, optional A2000 GPU | Non-blocking scheduled sweep |
| `multiplayer-soak.yml` | `Multiplayer Soak` | `workflow_call`, `workflow_dispatch` | Configurable multi-room, multi-client managed stack load & chaos soak | Called by `nightly.yml` or manual |
| `docs-pages.yml` | `Deploy documentation to GitHub Pages` | `workflow_dispatch` | Manual operational recovery build/deploy of `apps/docs` using `npm run build:docs` | Manual fallback only |
| `dependabot-auto-merge.yml` | `Dependabot auto-merge` | PR to `main` (actor `dependabot[bot]`) | Enables `gh pr merge --auto --squash` for `development-updates` patch/minor PRs only | Merges only after required checks pass |

## Local developer hooks and preflight

Husky enforces fast checks locally before commits and pushes:

- **`.husky/pre-commit`** runs:
  1. `node apps/vtt/scripts/validate-layout-css.js`
  2. `node apps/vtt/scripts/check-tailwind-collisions.js`
  3. `npx lint-staged` inside `apps/vtt` (ESLint `--fix` on staged files)
- **`.husky/pre-push`** runs `npm run ci:preflight` (`scripts/ci/preflight.mjs`),
  which executes seven checks from the repository root:

| Step | Command | Checked in CI `repository-contracts`? |
| --- | --- | --- |
| Workspace lock | `npm run check:workspace-lock` | Yes |
| Service catalog | `npm run check:service-catalog` | Yes |
| Docker build contracts | `npm run check:docker-build-contracts` | Yes |
| Single-version dependencies | `npm run check:singleton-deps` | Yes |
| Startup migrations | `npm run check:startup-migrations` | Local preflight only |
| CI contract tests | `npm run test:ci-contracts` (7 Vitest suites, incl. `test:ops` / `check-compose-drift`) | Yes |
| GitHub Actions workflows | `npm run check:workflows` (`actionlint`) | Yes |

`check:workflows` uses `ACTIONLINT_BIN` or a local `actionlint` binary when
available, otherwise falling back to the pinned `rhysd/actionlint:1.7.12`
container image. Note that `ci:preflight` verifies repository contracts rather
than running application test suites.

## Service catalog and affected-target routing

`.github/ci/affected-targets.json` (version `2`) is the single source of truth
for target paths, dependency fanout, CI groups, lane membership, Codex service
matrices, and release image definitions. It defines **13 targets**, **6 Codex
services**, **9 release images** (all `linux/amd64`; 8 gating plus `codex-ocr`
marked `securityAdvisory: true`), and **16 fanout rules**.

| Target | CI group | Key watched paths | Release image (`ghcr.io/...`) |
| --- | --- | --- | --- |
| `assets` | `vtt` | `apps/vtt/services/asset-service/**`, seed/static assets, asset Dockerfile & scripts | `joelmale/nexusvtt/asset-service` |
| `postgres` | `vtt` | `apps/vtt/docker/postgres.Dockerfile`, `init-db.sh`, `server/schema.sql`, `server/migrations/**` | `joelmale/nexusvtt/postgres` |
| `vtt` | `vtt` | `apps/vtt/src/**`, `server/**`, `shared/**`, `tests/**`, `generator-hub/**`, `backend.Dockerfile` (depends on `assets`, `postgres`) | `joelmale/nexusvtt/backend` |
| `forge` | `forge` | `apps/forge/**` | — |
| `control-api` | `control-api` | `apps/control-api/**`, `apps/codex/services/admin-ui/**` | `joelmale/nexusvtt/control-api` |
| `codex-doc-api` | `codex` | `apps/codex/services/doc-api/**`, `packages/character-creator/src/data/equipment.json` | `joelmale/nexuscodex-doc-api` |
| `codex-doc-processor` | `codex` | `apps/codex/services/doc-processor/**` | `joelmale/nexuscodex-doc-processor` |
| `codex-ocr-service` | `codex` | `apps/codex/services/ocr-service/**` (Python) | `joelmale/nexuscodex-ocr` (advisory) |
| `codex-doc-websocket` | `codex` | `apps/codex/services/doc-websocket/**` | `joelmale/nexuscodex-doc-websocket` |
| `codex-admin-ui` | `codex` | `apps/codex/services/admin-ui/**` | — |
| `codex-dm-ui` | `codex` | `apps/campaign-studio/**` | — |
| `docs` | `docs` | `apps/docs/**` | — |
| `gateway` | `gateway` | `apps/vtt/docker/frontend.Dockerfile`, `nginx*.conf`, `security-headers.conf` (depends on `assets`, `vtt`, `forge`, `codex-admin-ui`, `codex-dm-ui`) | `joelmale/nexusvtt/frontend` |

Key fanout rules:

- Changes to root tooling (`package.json`, `package-lock.json`, `.npmrc`,
  `.nvmrc`, `.dockerignore`, `Makefile`, `.husky/**`, `scripts/**`, Prettier
  config) and core CI workflows (`ci-configuration`) fan out to **all** targets.
- Each `packages/<name>` rule targets only the apps/services that consume that
  package (for example, `game-contracts` and `rules-5e` fan out to `vtt`,
  `forge`, and `codex-dm-ui`).
- `codex-shared-configuration` fans out to all 6 Codex services;
  `codex-shared-database-schema` (`apps/codex/services/doc-api/prisma/**`) fans
  out to `codex-doc-api`, `codex-doc-processor`, and `codex-doc-websocket`.
- `repository-docs-and-editor-config`, `scheduled-and-release-workflows`
  (`multiplayer-soak.yml`, `nightly.yml`, `security.yml`),
  `dependabot-automation` (`.github/dependabot.yml`,
  `dependabot-auto-merge.yml`), and `deployment-and-monitoring` (`deploy/**`,
  `monitoring/**`) select **no** targets.
- Any **unknown path** (including an uncatalogued new package or workflow file)
  fails safe and runs the full suite.

Run `npm run check:service-catalog` after modifying the catalog. The validator
enforces the schema, dependency graph, repository paths, Dockerfiles, service
manifests, unique image names, and full `apps/codex/services` coverage.

## CI validation lane (`ci.yml`)

`scripts/ci/affected-targets.mjs` compares the validation source against its
base SHA (`pull_request.base.sha`, `merge_group.base_sha`, or previous push SHA)
and emits per-group flags and JSON matrices, uploading
`affected-targets-<sha>` (30 days retention). `merge_group` and
`workflow_dispatch` events always run the full suite. Node jobs run on Node.js
`26.5.1` (matching `.nvmrc`) using the single root `package-lock.json`.

| Affected output / job | Validation performed |
| --- | --- |
| `repository-contracts` (always) | `check:workspace-lock`, `check:service-catalog`, `check:docker-build-contracts`, `check:singleton-deps`, `test:ci-contracts`, `check:workflows` |
| `vtt` (`vtt-static`, `vtt-unit` 3 shards, `vtt-ui`, `vtt-coverage`) | Lint, type-check, import cycles, dice assets check, client/server build; 3 Vitest unit shards with blob provenance; Chromium UI layout suite (`npm run test:ui`); aggregate coverage report with advisory warnings (`coverage-warn.mjs`) |
| `gateway` (`studio-unit`, `studio-journeys`, `gateway-contracts`) | `studio-unit`: `build:workspace-deps`, `lint`, `test`, `build` for `@nexus/campaign-studio`. `studio-journeys`: Postgres 16 service, `campaignStudioPublish` / `campaignStudioEncounters` / `campaignMembers` integration suites, `test:studio` (`demo`) + managed `test:e2e -- studio-authoring studio-deployment` (`live`) both verified with `verify-studio-report.mjs`, uploading `studio-<sha>` (14d). `gateway-contracts`: `scripts/ci/gateway-route-matrix.sh` |
| `assets` (`asset-service`) | `npm run test:asset-service` |
| `control_api` (`control-api`) | Lint, type-check, and tests for `nexus-control-api` |
| `forge` (`forge-ci.yml`) | Type-check, lint, tests with existing coverage gates, and production build |
| `codex` (`codex-ci.yml`) | `test-inventory` (`check-test-inventory.mjs` + `npm run test:codex-eval`), `verify-doc-api-unit`, `verify-doc-api-integration` (Postgres 16 + Redis 7, isolated schema `codex_api_<run>_<attempt>`, `prisma migrate deploy` + cleanup), `verify-services` (Node matrix), `verify-python-services` (Python 3.11 + `pytest` + `compileall`) |
| `docs` (`docs`) | `npm run test:docs` (TypeScript + Docusaurus build with `onBrokenLinks: 'throw'`); push-to-`main` runs upload `github-pages` artifact (7d) |
| `security` (`security-reusable.yml`) | CodeQL `security-extended` + Trivy filesystem scan + affected non-advisory container scans (skipped on Dependabot `npm_and_yarn` and `github_actions` PRs) |

The full managed VTT Playwright smoke suite (`npm run test:e2e`) and Docker
PostgreSQL integration stack (`docker-compose.test.yml`) do **not** run on PRs;
they run weekly in `nightly.yml`. See the
[CI test catalog](./ci-test-catalog.md) for every individual job.

### The `All required checks` aggregate gate

`ci.yml` exposes a single stable status check named **`All required checks`**
(job id `required`). It asserts that `changes` and `repository-contracts`
succeeded, and that every target job either succeeded (when affected or on
`workflow_dispatch`) or was skipped (when unaffected).

:::note Advisory security gate in PR CI
In `All required checks`, the `security` job result is currently **advisory**:
a failure emits a `::warning::` annotation so reviewers see the issue, but it
does not fail the aggregate merge check. GitHub Code Scanning / `CodeQL` checks
report independently on PRs, and **`delivery.yml` strictly requires `security`
to succeed** before promoting images or deploying documentation.
:::

### Coverage policy

`vtt-coverage` downloads the three unit-shard artifacts, validates source-SHA
provenance via `scripts/ci/coverage-manifest.mjs validate --unit-count 3 --integration-count 0`,
merges coverage with Vitest, and runs `scripts/ci/coverage-warn.mjs` against
`apps/vtt/coverage-targets.json`. Job thresholds are set to `0` so coverage
numbers warn rather than blocking merges; unit tests and provenance validation
must pass.

### Concurrency and cancellation

- On `pull_request` and `push` to `main`, a newer run cancels an older
  in-progress CI run in the same concurrency group. A cancelled `main` run never
  becomes green, so Delivery rejects that SHA and the newer commit carries its
  changes.
- `merge_group` and `workflow_dispatch` CI runs are never cancelled.
- `delivery.yml` queues (`cancel-in-progress: false`) so image publication and
  promotion are never interrupted midway.

## Delivery lane

`.github/workflows/delivery.yml` only accepts commits reachable from `origin/main` (and manual
runs require the exact current `origin/main` SHA).

1. **`resolve`**: Validates the service catalog. On pushes, calls
   `scripts/ci/last-promoted-release.mjs` to diff against the **last promoted
   release** (not merely `github.event.before`), so changes from a previously
   superseded push are still built. Falls back to `--full` when no baseline is
   found.
2. **`validation-evidence`**: Runs `scripts/ci/release-validation-evidence.mjs`,
   polling up to 40 minutes for a successful **matching-event** `CI Pipeline`
   run for the exact SHA (`push` for automatic delivery; `workflow_dispatch` for
   manual delivery).
3. **`publish-images`**: Builds each affected release image once and pushes it
   to GHCR under an immutable tag:
   - `sha-<40-char-sha>` on pushes (and manual runs with `promote: true`);
   - `candidate-<40-char-sha>` on manual runs with `promote: false` (default).
   Uses GHCR registry cache `<repository>:buildcache` (`mode=max`,
   `image-manifest=true`, `oci-mediatypes=true`) as the sole cache writer. Both
   `delivery.yml` and `security-reusable.yml` pass
   `APK_REFRESH=$(date -u +%Y-%m-%d)` so daily Alpine package refreshes cannot
   serve stale vulnerable layers from cache while still sharing layers within
   the same UTC day.
4. **`security`**: Calls `security-reusable.yml` with `repository_scan: false`
   (CodeQL and Trivy fs already passed in CI for that SHA) and pulls the exact
   immutable tags (`prebuilt_tag_prefix: sha` or `candidate`) for Trivy
   scanning, provenance verification, and CycloneDX SBOM generation.
5. **`promote-release`** (serialized under `nexus-release-promotion`):
   - Rechecks eligibility with `scripts/ci/release-promotion.mjs` against
     current `main` and the latest promoted release. Superseded pushes and
     manual `candidate-` runs exit cleanly with promotion skipped.
   - When eligible, pulls the exact candidate or carried (`:latest`) digests for
     `frontend`, `backend`, and `asset-service` and **re-runs the Studio live
     journey smoke test** (`studio-authoring studio-deployment` with
     `E2E_PREBUILT=1`, `E2E_EXPECTED_DELTA_SYNC=false`, verified via
     `scripts/ci/verify-studio-report.mjs studio-candidate.json live`).
   - Verifies digest equality against the tested digests, tags each image with
     `YYYYMMDD-<7-char-sha>` (and `latest` for changed images), and uploads the
     complete digest manifest `release/images.json` as
     `release-images-<sha>` (90 days retention).
6. **`build-docs` & `deploy-docs`** (push to `main` affecting `docs`):
   - Attempts to download the validated `github-pages` artifact from the exact
     CI validation run ID and re-stages it.
   - If the artifact download fails (for example, expired or unavailable),
     `build-docs` falls back to checking out `source_sha`, running
     `npm run test:docs`, and uploading a fresh Pages artifact.
   - After `security` and `build-docs` succeed, `deploy-docs` deploys to the
     `github-pages` environment under its own non-cancelling concurrency group.
7. **`result`**: Verifies exact expected outcomes for every job (allowing
   `superseded:skipped` and `candidate:skipped` promotion dispositions only).

`delivery.yml` does **not** deploy to the running homelab stack; Dockhand stack
updates are performed separately.

### Manual recovery

1. Ensure the target commit is the tip of `main` (explicit `source_sha` must be
   a full lowercase 40-character SHA equal to `origin/main`).
2. Dispatch `ci.yml` for that source (manual CI always runs full validation).
3. Dispatch `delivery.yml` for the same source. It requires successful
   `workflow_dispatch` CI evidence even if `push` CI already passed.
4. Leave `promote` off (default) to publish `candidate-<sha>` images only, or
   turn `promote` on to publish `sha-<sha>` images and permit promotion to
   dated/`latest` tags after security and candidate Studio smoke pass.

For manual documentation recovery without touching images, dispatch
`.github/workflows/docs-pages.yml` (`npm run build:docs` + Pages deploy).

## Security and supply chain

`security-reusable.yml` runs on PRs/pushes (via `ci.yml`), Delivery (via
`delivery.yml`), weekly sweeps (via `nightly.yml`), and GitHub Releases (via
`security.yml`):

- **CodeQL (`v4.39.7`)**: Runs `javascript-typescript` with `build-mode: none`
  and the `security-extended` suite configured in `.github/codeql-config.yml`.
- **Trivy (`v0.74.0` via `aquasecurity/trivy-action@v0.36.0`)**:
  - Filesystem scan uploads `CRITICAL,HIGH,MEDIUM` SARIF (`trivy-fs-scan`,
    skipping `apps/vtt/public,node_modules/.cache`) and blocks on fixed
    `CRITICAL,HIGH` findings (`ignore-unfixed: true`, `.trivyignore`).
  - Container scans upload `CRITICAL,HIGH` SARIF (`trivy-container-<name>`) and
    block on fixed `CRITICAL,HIGH` findings unless the image has
    `securityAdvisory: true` in `affected-targets.json` (currently `codex-ocr`).
  - Dependabot `npm_and_yarn` and `github_actions` PRs pass an empty container
    image matrix in `ci.yml` (CodeQL and Trivy filesystem scans still run);
    Docker Dependabot PRs still scan affected images.
- **Provenance & SBOMs**: `scripts/ci/image-provenance.mjs` verifies image
  revision labels, digests, platforms, and that release `frontend` images have
  `org.nexusvtt.frontend.delta-sync=false`. Non-PR runs generate and upload
  CycloneDX SBOMs (`sbom-*.cdx.json`, 90d retention). On published GitHub
  Releases, `security.yml` attaches all SBOMs to the release via
  `softprops/action-gh-release`.
- **Runtime image hardening**: Node service runtime images omit `npm` and `npx`
  to avoid shipping bundled build-tool vulnerabilities. Run service commands
  with `node` (for Prisma migrations inside `doc-api`, invoke
  `/app/node_modules/.bin/prisma migrate deploy`).

See [Security scanning](/vtt/SECURITY_SCANNING) and
[Dependency policy](./dependency-policy.md) for remediation workflows.

## Weekly validation (`nightly.yml`)

`nightly.yml` (named **Weekly Validation**) runs every Monday at 05:30 UTC (and
on manual dispatch) against `main` with full matrices:

1. **`vtt-integration`**: Docker Compose PostgreSQL/Redis integration suite
   (`apps/vtt/docker/docker-compose.test.yml`).
2. **`vtt-e2e`**: Runs the 4-size Studio campaign search test
   (`npm test --workspace @nexus/campaign-studio -- src/features/search/search.test.tsx`),
   then the full managed two-replica Playwright smoke suite (`npm run test:e2e`).
3. **`codex-integration`**: Full `codex-ci.yml` run across all Node and Python
   services plus `doc-api` integration tests.
4. **`ocr-model-warmup`**: Python 3.11 install of `ocr-service` and real
   384-dimension embedding initialization check.
5. **`security`**: Full `security-reusable.yml` scan including advisory
   `codex-ocr` and CycloneDX SBOM generation.
6. **`multiplayer-soak`**: Invokes `multiplayer-soak.yml` with `10` rooms, `4`
   clients per room, `10m` duration, `20` events/sec, and `chaos: true`.
7. **`a2000-gpu`** (opt-in): Runs on self-hosted labels
   `[self-hosted, linux, x64, a2000]` only when repository variable
   `A2000_RUNNER_ENABLED=true` or manual input `run_a2000` is enabled.

## Dependabot and auto-merge

`.github/dependabot.yml` runs weekly on Mondays at 04:00 across three
ecosystems:

- **`npm` (root `/`)**: 8 groups (`prisma`, `docusaurus`, `lexical`,
  `typescript-tooling`, `test-tooling`, `codex-runtime`, `development-updates`,
  `production-patches`), `open-pull-requests-limit: 5`. Major upgrades are
  ignored for breaking frameworks/tools (`react`, `react-dom`, `prisma`,
  `@prisma/client`, `typescript`, `eslint`, `@eslint/*`, `eslint-plugin-*`,
  `@vitejs/*`, `vitest`, `@vitest/*`, `jsdom`, `zod`, `bullmq`, `ioredis`,
  `@rspack/*`) so they are handled deliberately.
- **`docker` (7 Dockerfile directories)**: `/apps/vtt/docker`, `/apps/forge`,
  `/apps/codex/services/admin-ui`, `/apps/campaign-studio`,
  `/apps/codex/services/doc-api`, `/apps/codex/services/doc-processor`,
  `/apps/codex/services/doc-websocket`, grouped under `base-images` with major
  `postgres` bumps ignored.
- **`github-actions` (root `/`)**: Groups `github/codeql-action` and
  `github/codeql-action/*` under `codeql-action`.

`.github/workflows/dependabot-auto-merge.yml` enables
`gh pr merge --auto --squash` only on Dependabot PRs in the
`development-updates` group with `semver-patch` or `semver-minor` updates.
GitHub merges the PR only after `All required checks` passes (requires
"Allow auto-merge" in repository settings).

## Developer troubleshooting playbook

| CI failure | Likely cause | Local reproduction & fix |
| --- | --- | --- |
| `check:workspace-lock` | Workspace manifest edited without updating root `package-lock.json` | Run `npm install` from the repo root, then `npm run check:workspace-lock` |
| `check:service-catalog` | Invalid or missing entry in `.github/ci/affected-targets.json` or uncatalogued Codex service | Update `.github/ci/affected-targets.json` and run `npm run check:service-catalog` |
| `check:docker-build-contracts` | Dockerfile context, copy path, or target drifted from the catalog contract | Run `npm run check:docker-build-contracts` and inspect the reported Dockerfile |
| `check:singleton-deps` | Multiple incompatible copies of a singleton package (such as `pdfjs-dist`) in the lockfile | Run `npm ls pdfjs-dist --all` and `npm run check:singleton-deps`; align versions at root |
| `check:workflows` | YAML syntax, expression, or runner issue in `.github/workflows/` | Run `npm run check:workflows` (`actionlint`) |
| `Trivy` fixed HIGH/CRITICAL CVE | Vulnerable transitive npm package or stale base-image OS package | For npm, add/bump root `package.json` `overrides`, run `npm update <pkg>`, verify with `npm ls <pkg> --all`; for unfixed CVEs only, document in `.trivyignore` |
| `CodeQL` alert | Static security pattern flagged by `security-extended` | Fix the flagged code path and re-push; inspect alerts in the GitHub **Security** tab |
| `studio-journeys` report check failed | A required Studio scenario was skipped, retried, duplicated, or failed | Inspect `studio-*.json` in the `studio-<sha>` artifact; rerun locally with `PLAYWRIGHT_JSON_OUTPUT_FILE=...` and `node scripts/ci/verify-studio-report.mjs <file> demo` (or `live`) |
| `docs` build failed | Broken internal link (`onBrokenLinks: 'throw'`) or unescaped `<...>` / `{...}` in MDX | Run `npm run test:docs`; wrap placeholders in backticks and use plugin-prefixed cross-plugin links |
| `Delivery` rejected exact-source SHA | Older `main` CI run was cancelled by a newer push or `push` CI failed | Wait for the newer commit's delivery run, or use [Manual recovery](#manual-recovery) on the tip of `main` |

## Recommended `main` branch protection

These settings live in GitHub UI rather than in git:

- Require pull requests before merging (work on `codex/*` or feature branches).
- Require status check **`All required checks`**, with branches up to date.
- Disable force pushes and branch deletions; require conversation resolution.
- Enable **Allow auto-merge** if using `dependabot-auto-merge.yml`.
- Keep the aggregate check name `All required checks` stable when reorganizing
  internal jobs.
