# Testing Nexus VTT

Nexus VTT uses Vitest for unit and integration coverage and Playwright for
production-like browser smoke tests.

Run VTT commands from `apps/vtt`.

## Fast feedback

```bash
cd apps/vtt
npm run lint
npm run type-check
npm run test:unit
npm run test:asset-service
npm run test:integration
```

The ordinary Vitest integration command skips database cases when PostgreSQL
is unavailable. CI also runs those cases in the dedicated Docker integration
stack.

## End-to-end smoke tests

Install Chromium once after `npm install`:

```bash
npm run test:e2e:install
```

Run the managed smoke suite:

```bash
npm run test:e2e
```

This command builds and starts an isolated production stack from
`apps/vtt/docker/docker-compose.smoke.yml`, runs Playwright, and removes the test
containers, network, and temporary PostgreSQL data afterward. It does not use
developer OAuth credentials or the development database.

The suite verifies:

- frontend, two backend replicas, PostgreSQL, and Redis health;
- guest session cookie round-tripping;
- every dice theme config and referenced runtime file, including Ammo WASM;
- production service-worker caching and an offline shell reload;
- guest DM room creation and an animated 3D dice roll;
- WebSocket recovery when the backend remains unavailable through the first
  reconnect attempt;
- cross-replica chat, dice, scene, initiative, and token convergence, followed
  by an immediate backend `SIGKILL` after a game-state ACK, exact PostgreSQL
  snapshot recovery, one-at-a-time replica restarts, and ordered journal
  catch-up;
- concurrent host/co-host state edits where PostgreSQL accepts one
  token/version compare-and-swap and the loser rebases from the authoritative
  snapshot without duplicating events;
- lobby availability and API recovery during an asset-service outage.

Failures retain screenshots, video, traces, and browser/network diagnostics in
`test-results/e2e/` and `playwright-report/`.

## Debugging smoke tests

Use a visible browser:

```bash
npm run test:e2e:headed
```

To inspect a running smoke stack after a test, set `E2E_KEEP_STACK=1` before
the command. Remove it afterward with:

```bash
docker compose -p nexus-vtt-e2e -f apps/vtt/docker/docker-compose.smoke.yml down --volumes
```

`npm run test:e2e:local` runs Playwright against an already-running target.
Override `E2E_BASE_URL`, `E2E_BACKEND_URL`, `E2E_BACKEND_PEER_URL`, and
`E2E_ASSET_URL` when that target is not using the default smoke ports (`4173`,
`15001`, `15002`, and `15003`). Service restart scenarios are skipped unless
the managed stack is active.

## CI behavior

Pull requests and pushes to `main` run VTT lint, type-check, import cycles,
dice asset verification, builds, three sharded unit-test jobs (with advisory
aggregate coverage), Chromium UI layout tests, and asset-service tests when
affected. When the `gateway` target is affected, `ci.yml` (`studio-journeys`)
also runs the Campaign Studio PostgreSQL integration suites, demo suite, and
managed `studio-authoring` and `studio-deployment` E2E specs with zero retries;
`delivery.yml` re-runs those managed Studio specs against the candidate image
digests before promoting release tags.

The full managed Playwright smoke suite (`npm run test:e2e`, one worker, one CI
retry) and the Docker PostgreSQL integration stack (`docker-compose.test.yml`)
run weekly in `.github/workflows/nightly.yml` (Mondays at 05:30 UTC) and on
manual dispatch.

For repository-level transaction coverage with a real database, run:

```bash
docker compose -p nexus-vtt-db-test -f apps/vtt/docker/docker-compose.test.yml up \
  --build --abort-on-container-exit --exit-code-from test
docker compose -p nexus-vtt-db-test -f apps/vtt/docker/docker-compose.test.yml down \
  --volumes --remove-orphans
```

## Multiplayer load and soak tests

Use `npm run test:soak` against an existing target, or let the repository own
an isolated two-replica stack:

```bash
npm run test:soak:managed -- \
  --rooms 10 \
  --clients-per-room 4 \
  --duration 10m \
  --events-per-second 20
```

The harness creates a distinct guest/session cookie per virtual client and
mixes chat, server-authoritative dice, scene changes, versioned token moves,
and canonical state patches. It deliberately verifies a stale delta base and a
cross-replica entity-version conflict before load. During the run it reconnects
players with their original identity and event cursor. At quiescence it checks
each client's logical event set, ordered cursor, and canonical state hash.

Run the complete resilience profile with:

```bash
npm run test:soak:chaos -- \
  --rooms 50 \
  --clients-per-room 4 \
  --duration 2h \
  --events-per-second 100
```

This adds abrupt rolling backend restarts, a Redis interruption, and
Toxiproxy-based PostgreSQL latency. The test fails for lost logical events,
duplicate deliveries, ordering or hash errors, convergence failures, durable
database/journal failures, or breached ACK/reconnect percentiles. The JSON
report is written under `test-results/`.

The reusable soak workflow is `.github/workflows/multiplayer-soak.yml`. It is
invoked weekly by `.github/workflows/nightly.yml` (Mondays at 05:30 UTC, with
10 rooms, 4 clients per room, 10-minute duration, 20 events/sec, and chaos
enabled) and supports on-demand runs via `workflow_dispatch`. See
[CI test catalog](/platform/ci-test-catalog) for all automated jobs and
`apps/docs/vtt/operations/multiplayer-observability.md` for environment
configuration, SLOs, and alert response.
