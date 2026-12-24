# Dependency policy

Nexus targets **Node.js `26.5.1`** (pinned in `.nvmrc`) across local
development, CI workflows, and containers. The repository root owns a single
`package-lock.json` for every npm workspace. Always run `npm ci` from the
repository root for a clean install.

## Upgrade and maintenance rules

- Apply patch and minor upgrades after running affected type checks, tests, and
  builds.
- Review major upgrades separately when they change runtime, configuration, or
  test-framework contracts.
- Permit install scripts only for reviewed packages in root `package.json`
  `allowScripts`:
  - **Enabled:** `@parcel/watcher`, `@prisma/client`, `@prisma/engines`,
    `prisma`, `canvas`, `esbuild`, `fsevents`, `msgpackr-extract`, `sharp`,
    `unrs-resolver`.
  - **Disabled:** `@3d-dice/dice-box` (handled deterministically by
    `apps/vtt/scripts/sync-dice-assets.js`), `core-js`, `core-js-pure`,
    `tesseract.js`.
- Keep `patch-package` patches documented and remove them once upstream fixes
  are available.

## Patching transitive CVEs with root `overrides`

When Trivy reports a **fixed** `HIGH` or `CRITICAL` vulnerability in a
transitive npm dependency that cannot be bumped cleanly through its direct
parent:

1. Add or update the minimum fixed version in root `package.json` `overrides`
   (scoped to the parent package where practical when a global override would
   break another workspace).
2. Refresh the lockfile from the repository root with `npm update <package>`
   (or `npm install` when updating workspace ranges).
3. Verify the resolved tree with `npm ls <package> --all` to confirm no
   vulnerable copy remains and no incompatible major version was forced.
4. Run `npm run check:workspace-lock`, `npm run check:singleton-deps`, and the
   affected workspace tests/builds.

Only add a CVE to `.trivyignore` when **no upstream fix exists** or a package is
verified unreachable; include a short comment explaining why. For deprecation
warnings without reported vulnerabilities, inspect the dependency path with
`npm audit` and `npm ls` and prefer waiting for an upstream release over forcing
incompatible transitive versions.

## Automated dependency guardrails

`scripts/ci/preflight.mjs` (`.husky/pre-push`) and CI `repository-contracts`
enforce:

- **`npm run check:workspace-lock`**: keeps root `package-lock.json` consistent
  with all workspace manifests.
- **`npm run check:singleton-deps`**: prevents duplicate incompatible copies of
  singleton packages (such as `pdfjs-dist`) in the lockfile.
- **`npm run check:docker-build-contracts`**: verifies Dockerfiles consume the
  expected root lockfile and workspace copy contracts.

## Dependabot and auto-merge

`.github/dependabot.yml` checks for updates weekly on Mondays at 04:00:

- **`npm` (root `/`)**: groups updates into `prisma`, `docusaurus`, `lexical`,
  `typescript-tooling`, `test-tooling`, `codex-runtime`, `development-updates`,
  and `production-patches` (max 5 open PRs). Major upgrades for breaking
  frameworks/tools (`react`, `react-dom`, `prisma`, `@prisma/client`,
  `typescript`, `eslint`, `@eslint/*`, `eslint-plugin-*`, `@vitejs/*`, `vitest`,
  `@vitest/*`, `jsdom`, `zod`, `bullmq`, `ioredis`, `@rspack/*`) are ignored so
  migrations happen deliberately.
- **`docker` (7 Dockerfile directories)**: groups base-image bumps under
  `base-images` and ignores major `postgres` upgrades.
- **`github-actions` (root `/`)**: groups `github/codeql-action` updates under
  `codeql-action`.

`.github/workflows/dependabot-auto-merge.yml` enables `gh pr merge --auto --squash`
only for `development-updates` patch/minor PRs; GitHub merges them only after
`All required checks` passes. See
[CI/CD pipeline architecture](./ci-cd-pipelines.md#dependabot-and-auto-merge)
for full details.
