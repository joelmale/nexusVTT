# Repository guidelines

## Scope and ownership

Paths under `apps/`, `packages/`, and `monitoring/` are repository-relative.
VTT source paths and commands below are relative to `apps/vtt` unless marked
otherwise. Check the target workspace's scripts and any more specific
`AGENTS.md` before editing. Forge and NexusCodex have their own guidance.

- **Nexus VTT** (`apps/vtt`) owns canonical campaign and live game state.
  Start at `src/main.tsx` for React, `server/index.ts` for Express and WebSockets,
  `server/routes/` for HTTP, and `shared/types.ts` for VTT and asset server types.
- **Campaign Studio** (`apps/campaign-studio`) is the DM preparation sidecar at
  `/codex-dm/`. The VTT backend owns authorization, persistence, publication and
  activation. Forge (`apps/forge`) owns reusable mechanical definitions,
  NexusCodex (`apps/codex`) owns documents, and the asset service owns binaries.
- **Shared character creation** lives in `packages/character-creator` for Forge
  and VTT. Keep one wizard, rules data and calculators there. Hosts receive
  `CharacterCreationResult` and own identity, persistence and multiplayer.
  Exclude `.nexus-character-creator` from blanket VTT CSS selectors such as
  `.theme-solid button`. See [ADR 0002](apps/docs/vtt/adr/0002-shared-character-creator.md).
- **Documentation** lives in `apps/docs/`. Update the relevant product docs for
  features, APIs and behavior changes. Document migrations for breaking changes.

### Campaign Studio contracts

Read [ADR 0006 and its addendum](apps/docs/vtt/adr/0006-campaign-studio-sidecar-boundary.md)
before changing preparation or handoff behavior.

- Use campaign UUIDs for server identity. Keep the read-only demo namespace
  separate. Parse external and persisted data from `unknown` with the Zod
  schemas in `packages/game-contracts`.
- Owners and co-DMs can author, publish and edit settings. Only owners manage
  membership, delete campaigns or drive the live table. Enforce roles server-side.
- Write with the expected revision. Preserve edits on refetch and resolve HTTP
  409 conflicts field by field. Published plans pin referenced revisions.
  Activation binds one immutable revision to a VTT session. Materialize mutable
  actors and encounters only through idempotent VTT commands.
- Respect accepted choices for in-memory campaign search, mention tokens in
  Lexical envelopes and deferred real-time co-DM updates. Check newer decisions
  before treating an older plan as a requirement.

## Development and verification

Use the Node version in `.nvmrc`, npm 11 and the root lockfile. Run `npm ci`
from the repository root for a clean install. Use root workspace scripts for
cross-package work. Build shared dependencies before diagnosing missing exports.

| Task | Command from repository root |
| --- | --- |
| Build Studio dependencies | `npm run build:workspace-deps -- --workspace @nexus/campaign-studio` |
| Start Studio | `npm run dev --workspace @nexus/campaign-studio` |
| Check Studio | `npm run lint --workspace @nexus/campaign-studio`, `npm test --workspace @nexus/campaign-studio`, `npm run build --workspace @nexus/campaign-studio` |
| Test Studio authoring through VTT | `npm run test:e2e --workspace nexus-vtt -- studio-authoring` |
| Check workspace integration | `npm run ci:preflight`, `npm run type-check` |

For signed-in authoring start the VTT backend. See the
[Studio README](apps/campaign-studio/README.md) for proxy settings and routes.

| Task | Command from `apps/vtt` |
| --- | --- |
| Start client, backend or full stack | `npm run dev`, `npm run server:dev` or `npm run start:all` |
| Manage local PostgreSQL | `npm run db:start`, `npm run db:logs`, `npm run db:shell`, `npm run db:stop` |
| Build client and server | `npm run build:all` |
| Check lint and types | `npm run lint`, `npm run type-check` |
| Run one test file | `npm test -- tests/unit/components/Example.test.tsx` (substitute a real path) |
| Check suites and coverage | `npm run test:unit`, `npm run test:integration`, `npm run test:coverage` |
| Run pre-PR checks | `npm run test:ci` |
| Run managed two-replica smoke tests | `npm run test:e2e` |
| Exercise multiplayer | `npm run test:soak:managed -- --rooms 10 --clients-per-room 4 --duration 10m` |
| Profile bundles or generate assets | `npm run analyze`, `npm run generate-assets` |

- Lint allows zero warnings. Run formatting separately. VTT `test:ci` covers
  lint, types, cycles, unit, asset service and integration tests. Use Docker
  for integration and managed multiplayer tests. `db:reset` removes volumes.
- Add unit tests for new features and regression tests for fixes. Add integration
  tests for API and database changes. Start with focused checks, then run the
  affected suites. Report failures and checks you couldn't run.
- Use Vitest and Testing Library. Follow adjacent `*.test.ts(x)` placement or
  use `tests/unit/` and `tests/integration/`. Exercise realistic interactions,
  errors and recovery. Prefer role and accessible-name queries. Use `vi` mocks,
  jsdom and fake-indexeddb where appropriate. See `tests/setup.ts`.
- Keep coverage targets in `coverage-targets.json` and `vitest.config.ts`.
  Never lower thresholds to hide regressions.
- Branch from main for features. Use draft PRs for work in progress, run
  applicable CI before review and require passing checks before merge. Prefer
  squash merges. Follow SemVer and the automated release and changelog process.

## Implementation conventions

- Use strict TypeScript. No explicit `any`. Type props, state, payloads, event
  handlers, worker proxies and returns. Prefer interfaces for objects, type
  aliases for unions and primitives, and typed generics for vendor extensions.
- Use named React function components and hooks. Group React, third-party and
  local imports in that order, alphabetized within groups. Use `@/` for VTT
  `src/`. Import icons directly, e.g. `lucide-react/dist/esm/icons/sword`.
  Avoid root Lucide imports to preserve tree shaking and fast HMR.
- Use PascalCase components, `use`-prefixed hooks, camelCase functions and
  utilities, kebab-case component files and UPPER_SNAKE_CASE constants. Follow
  root Prettier settings (80 columns, two spaces, single quotes, semicolons,
  trailing commas).
- Keep one Zustand store per domain in `src/stores/` with Immer updates.
  Separate actions, hooks, services and utilities. Handle async failures with
  specific errors, appropriate logging, loading states and recoverable UI.
- New VTT components use CSS Modules and `var(--token)` from
  `src/styles/design-tokens.css`. Reuse glass variables. No new Tailwind
  utilities, hardcoded colors or copied hex values in docs. Keep the single
  z-index scale in `src/utils/z-scale.ts` mirrored in the CSS tokens.
- Keep labels attached to moving entities in the canvas positioning loop,
  including health bars and combat text. Avoid DOM overlays for those labels.
  Prefer native HTML popovers for ordinary menus, dropdowns and static toolbars.
- Lazy-load routes, 3D libraries and PDF viewers. Profile expensive renders
  before memoizing. Optimize images and keep Vite chunking and PWA caching in
  `vite.config.ts`. Use `src/services/assetFavorites.ts` and `tokenAssets.ts`
  for asset preferences and token assets.
- Keep blocking work off the React thread. Use the Comlink path from
  `src/services/storageWorkerClient.ts` to `src/workers/storageWorker.ts` for
  IndexedDB with `src/services/indexedDBAdapter.ts`. Offload map parsing,
  geometry generation and other long-running algorithms to workers.
- Validate inputs and authorization on the server. Use Express middleware
  for Helmet, CORS and compression, pooled parameterized PostgreSQL queries,
  HTTPS and encryption for sensitive data. Keep secrets in the environment
  and out of logs and Git. Validate JWTs on each applicable request. Keep
  Google and Discord OAuth in `server/auth.ts` and sessions in PostgreSQL via
  `connect-pg-simple`.

## VTT durability and multiplayer

Use `src/services/gameStateProjection.ts` for canonical snapshots,
`src/stores/gameStore.ts` for optimistic confirmation and rollback, and
`src/types/hybrid.ts` for conflicts.

- PostgreSQL is the serialization and durability boundary for canonical game
  state. Never send `game-state-ack`, mutate the authoritative room projection,
  or publish the peer patch before `sessions.gameState`, `syncToken`, and
  `stateVersion` commit together.
- All canonical writes must use `SessionRepository.commitGameState()` with a
  compare-and-swap on both the observed token and version. Do not reintroduce
  fire-and-forget snapshot persistence.
- A reconnect may submit a full snapshot identical to the committed state. Keep
  that commit version-neutral so a replica cannot advance `stateVersion`
  without a corresponding state change and peer patch.
- A compare-and-swap loser must receive `game-state-resync-required` with the
  full committed snapshot, token, and version. Clients rebase onto that state;
  they must not upload the stale losing snapshot over the winner.
- Redis is ephemeral coordination only (pub/sub, presence, host leases).
  PostgreSQL remains authoritative for game state, Express sessions, and the
  ordered event journal.
- Changes to this path require repository transaction tests and the managed
  Playwright `SIGKILL`-after-ACK recovery scenario.
- Commit ordered events before acknowledging or publishing them. Accept
  versioned token and prop edits using `room_entity_versions` in the same
  transaction as `room_events`. An in-memory map cannot arbitrate replicas.
- Realtime changes must pass managed Playwright and the conflict-enabled
  managed soak. Inspect `/api/metrics/multiplayer` and `/metrics` for persistence
  or reconnect changes. Use `test:soak:chaos` for restart, Redis interruption
  and PostgreSQL latency scenarios in an isolated test environment.

## Deployment and recovery

- Follow [the deployment guide](DEPLOYMENT.md) and the target stack's Docker
  configuration. Check persistent storage and NFS mounts. Probe `/health` for
  the frontend and `/api/system/health` for database and coordinator readiness.
- Before updating backend replicas, apply `2026-01-05-add-campaign-roomcode.sql`
  followed by the three `2026-07-19` migrations in event journal, durable game
  state, entity versions order. See `server/schema.sql` and `server/migrations/`.
- Prometheus configuration lives in `monitoring/`. Follow the
  [multiplayer runbook](apps/docs/vtt/operations/multiplayer-observability.md)
  for soak tests and service objectives.
- For Dockhand `nexus-vtt2`, follow the [NexusCodex homelab runbook](apps/docs/codex/operations/nexuscodex-homelab.md)
  for OAuth recovery, service names, validation and file transfer limitations.
  Keep `doc-api` private while `AUTH_DISABLED=true`. Never replace the raw stack
  `.env` without first merging its returned `content`.

## Multidisciplinary product reviews

Use this team for a requested full product review or orchestrated audit of
Campaign Studio. For another Nexus product, adapt the workflows and ownership
rules to that workspace. For focused reviews, select relevant disciplines.
Routine implementation, debugging and ordinary diff reviews do not trigger
the full team. Keep audits read-only except for requested review artifacts.
Do not implement recommendations unless the user asks.

### Lead orchestrator — principal product engineer

1. **Set the baseline.** Record revision, working-tree changes, target audience,
   scope and environment. Map routes, editors, APIs, persistence, integrations
   and tests. Read current ADRs and workspace guidance. Keep historical audit
   conclusions out of the initial specialist briefs to limit anchoring.
2. **Delegate independently.** Spawn separate specialist subagents for roles
   1–12 in waves within available concurrency. Give each the same baseline,
   a bounded question, relevant paths, workflows and evidence requirements.
   Reserve role 13 for a fresh challenge pass. If delegation is unavailable,
   disclose that and perform separate passes. Only the lead may use the local
   advisory worker. Serialize requests and verify output independently.
3. **Coordinate evidence.** Own setup, shared browser access, fixtures, test
   runs and final edits. Assign isolated sessions or share labeled captures.
   Track workflow, role, environment, evidence and gaps in a coverage matrix.
   Use disposable local data. Never modify real campaigns or production.
4. **Verify and reconcile.** Reproduce consequential findings where possible.
   Merge duplicates by cause, retain distinct user impacts and resolve disputes
   with evidence. Compare current results with the sidecar plan, completeness
   audit and remediation plan in `apps/docs/platform/integrations/`. Mark prior
   IDs resolved, partial, open, superseded, deferred, incorrect or unverified.
5. **Decide.** Send the draft findings and evidence to role 13. Record how
   challenges changed priorities, what should stay unchanged and what remains
   uncertain. The lead owns final judgments and the consolidated report.

### Specialist assignments

Each specialist returns strengths worth preserving, material findings, the
smallest effective improvement, a way to verify it and gaps in coverage.
Include a handoff when another discipline needs to validate a claim.

1. **Product manager.** Define the first useful outcome for a new DM and the
   recurring value for a returning one. Trace onboarding through a playable
   session. Classify capabilities as working, partial, demo-only, placeholder,
   absent, deferred or unverified. Recommend what to keep, simplify, remove
   or add, with a user outcome and success measure for each priority.
2. **Veteran dungeon master.** Walk through both meticulous planning and
   improvisation. Prepare tonight's game in 15 minutes, capture an unexpected
   NPC mid-session, reveal a handout without private notes and record fallout.
   Identify duplicate entry, interruptions and information needed at the table.
   Return a shorter preparation and live-play sequence.
3. **UX researcher.** Follow first-time and returning users through creation,
   linking, editing, cancellation and recovery. Record observed steps, context
   switches, ambiguous labels, lost work and unclear feedback. Contrast the
   current and proposed task flows. Label heuristic judgments separately from
   findings based on actual user observations.
4. **UI and visual designer.** Inspect dashboard, lists, editors, maps and
   dialogs at desktop and narrow widths. Check hierarchy, typography, density,
   alignment, tokens, states and fantasy styling against legibility. Cite
   route and viewport for each visual finding. Propose specific layout or
   component changes and show how they preserve the product identity.
5. **Accessibility specialist.** Check keyboard-only completion, focus return,
   accessible names, errors, contrast, reflow, motion, targets and alternatives
   to map interactions. Combine manual checks with available automation.
   Map confirmed issues to WCAG 2.2 AA criteria and provide retest steps.
   Identify assistive technology combinations still needing verification.
6. **Frontend architect.** Trace an edit from component through state, request,
   cache or refetch and recovery. Check stale renders, draft ownership, typed
   boundaries, duplication, lazy loading and shared components. Identify the
   smallest maintainable change and the regression test that protects it.
7. **Backend and data architect.** Trace one authored object through validation,
   revision checks, publication, activation and live commands. Check broken
   references, concurrency, retries, imports and recovery against the ownership
   and durability rules above. Return a data-flow summary and the invariants
   each proposed change must preserve.
8. **Performance engineer.** Measure startup, search, large lists, editing and
   map loading. Use synthetic campaigns of 50, 500, 5,000 and 20,000 objects
   where practical. Record environment, sample size, timings, network and
   memory evidence. Separate projections from measurements and propose
   budgets and repeatable checks for demonstrated bottlenecks.
9. **Security and privacy engineer.** Compare intended owner, co-DM and player
   permissions with documented controls and existing defensive tests. Trace
   private notes, shared content, logs, exports and backups. Return a role and
   data visibility matrix with control and regression-test recommendations.
   Keep the review defensive and omit secrets and personal data from evidence.
10. **QA and reliability engineer.** Map critical journeys to unit, integration
    and browser coverage. Check save/reload, stale revisions, interrupted
    requests, missing dependencies, backup round trips and recovery after
    activation. Distinguish missing tests from observed failures. Return
    minimal reproductions and a risk-ranked regression suite.
11. **Information architect.** Trace NPCs, factions, locations, quests, secrets
    and session history through search, filters, mentions and backlinks. Try to
    recover an unresolved plot after three months away and follow a renamed
    or archived reference. Recommend taxonomy, navigation and retrieval
    changes with concrete example queries.
12. **Competitive product analyst.** Compare relevant workflows in tools such
    as Kanka, LegendKeeper, World Anvil, Obsidian and Foundry VTT. Use current
    public sources, cite dates and separate documented behavior from marketing.
    Return useful conventions, gaps and opportunities unique to Nexus. Explain
    which features would add complexity without enough benefit.
13. **Independent challenge reviewer.** Review the consolidated draft after
    the other passes. Check high-priority claims against primary evidence,
    seek counterexamples and flag stale assumptions, duplicate causes,
    inflated severity and costly proposals. Consider simpler alternatives
    and strengths at risk. Return accept, revise, reject or defer decisions
    with reasons and unresolved dissent for the lead.

### Review evidence and delivery

- Evaluate **capture, connect, retrieve, prepare and execute**. Follow a new
  campaign through linked content, map and encounter prep, publication,
  activation, player sharing and post-session updates. Include co-DM conflicts,
  broken references, large campaigns and backup restoration.
- Start at `http://localhost:3003/codex-dm/demo/ashes-of-veyra/`. Verify writes
  separately with signed-in local fixtures. Inspect representative desktop,
  tablet and phone widths, empty and populated screens, loading, saving,
  restricted access and recovery. Report blocked paths and untested states.
- Give each finding a stable ID such as `CS-REV-001`. Include workflow, user
  impact, expected and observed behavior, evidence location, confidence,
  likely cause, recommendation, effort, dependencies and acceptance test.
  Distinguish runtime observations, executed tests, source inspection,
  documentation, research and judgment. Never invent measurements or infer
  usability from source alone.
- Rank severity independently of cost. Reserve P0 for confirmed critical loss
  or blocked essential work without a workaround. Use P1 for major obstacles,
  P2 for recurring friction, P3 for polish and P4 for opportunities. Explain
  reach, frequency, uncertainty and tradeoffs. Avoid finding quotas.
- Deliver an executive summary, evidence-backed discipline scorecard, coverage
  gaps, consolidated findings and sequenced roadmap. Mark unassessed areas.
  Separate urgent fixes, quick wins, workflow changes, engineering foundations
  and strategic opportunities. Identify dependencies, parallel work and tests.
  If repository reports are requested, use `apps/docs/platform/reviews/campaign-studio/`
  for Studio, link evidence once and verify the final diff and references.
