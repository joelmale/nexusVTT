# Security Scanning Guide

Nexus runs automated static analysis, dependency vulnerability scanning,
container image scanning, and SBOM generation through the reusable workflow
`.github/workflows/security-reusable.yml`.

For full pipeline topology and gating rules, see
[CI/CD pipeline architecture](/platform/ci-cd-pipelines), the
[CI test catalog](/platform/ci-test-catalog), and
[Dependency policy](/platform/dependency-policy).

## Active scanners

1. **CodeQL (`v4.39.7`)** — static analysis (SAST) for
   `javascript-typescript` using `build-mode: none` and the `security-extended`
   query suite configured in `.github/codeql-config.yml`.
2. **Trivy (`v0.74.0` via `aquasecurity/trivy-action@v0.36.0`)** — scans both:
   - the repository filesystem (`skip-dirs: apps/vtt/public,node_modules/.cache`),
     uploading `CRITICAL,HIGH,MEDIUM` SARIF (`trivy-fs-scan`) and enforcing a
     blocking table check on **fixed** `CRITICAL,HIGH` findings
     (`ignore-unfixed: true`, `.trivyignore`);
   - release container images, uploading `CRITICAL,HIGH` SARIF
     (`trivy-container-<name>`) and enforcing the same fixed `CRITICAL,HIGH`
     policy unless the image is marked `securityAdvisory: true` in
     `.github/ci/affected-targets.json` (currently `codex-ocr`).
3. **Provenance and CycloneDX SBOMs** — `scripts/ci/image-provenance.mjs`
   verifies image revision labels, digests, platforms, and that release
   `frontend` images set `org.nexusvtt.frontend.delta-sync=false`. Non-PR runs
   generate `sbom-*.cdx.json` CycloneDX SBOMs (90-day retention).

Both `delivery.yml` and `security-reusable.yml` pass
`APK_REFRESH=$(date -u +%Y-%m-%d)` during image builds so daily Alpine OS
package updates are not masked by stale GHCR `:buildcache` layers.

## Where scans run

| Lane | Workflow | Scope | Gating behavior |
| --- | --- | --- | --- |
| PR and push | `.github/workflows/ci.yml` (`security`) | CodeQL, Trivy fs, and affected non-advisory container images (Dependabot `npm_and_yarn` and `github_actions` PRs skip image builds) | **Advisory** in `All required checks` (emits a warning annotation); CodeQL/Code Scanning also reports separately |
| Delivery (`main`) | `.github/workflows/delivery.yml` (`security`) | Exact published immutable `sha-` or `candidate-` images (`repository_scan: false`, relying on exact-SHA CI repo scans) | **Blocking** before image promotion and GitHub Pages deployment |
| Weekly | `.github/workflows/nightly.yml` (`security`, Mon 05:30 UTC) | Full CodeQL, Trivy fs, and every release image including advisory `codex-ocr` + SBOMs | Non-blocking sweep |
| Release | `.github/workflows/security.yml` | Full scan for published GitHub release tag (or manual exact SHA); attaches `sbom-*.cdx.json` to the release | Blocking for SBOM attachment |

## Viewing results

- **GitHub Security tab → Code scanning alerts:** filter by SARIF category
  (`/language:javascript-typescript`, `trivy-fs-scan`, or
  `trivy-container-<name>`).
- **Workflow artifacts:** download `image-provenance-<name>-<sha>` (30d on PRs)
  or `sbom-<name>-<sha>` (90d on non-PR runs). Published GitHub Releases also
  attach `*.cdx.json` directly as release assets.

## Remediating findings

### Fixed npm CVEs reported by Trivy

1. Inspect the dependency path from the repository root with
   `npm ls <package> --all`.
2. Update the direct dependency when possible, or add/bump an entry in root
   `package.json` `overrides` (see
   [Dependency policy](/platform/dependency-policy)).
3. Run `npm update <package>`, then `npm run check:workspace-lock` and
   `npm run check:singleton-deps`.

### Unfixed CVEs

Only add a CVE to `.trivyignore` when **no upstream fix is available** (the
blocking check already passes `ignore-unfixed: true`). Keep a concise comment
explaining why each entry exists and remove it once an upstream patch ships.

### Container scan build failures

Test the failing image build locally from the repository root using the context
and Dockerfile defined in `.github/ci/affected-targets.json`, for example:

```bash
docker build -f apps/vtt/docker/backend.Dockerfile .
```

### CodeQL alerts

Fix the flagged code path directly (avoid suppressing alerts without clear
justification). Note that `npm run ci:preflight` does not run CodeQL locally.
