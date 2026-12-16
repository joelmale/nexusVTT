---
title: DM reference library implementation plan
---

# DM reference library implementation plan

**Decision, 14 December 2026.** Deliver COA B first. A DM can import a book,
find it by title, open the original PDF, mark a page and return to it during
play with all processing workers stopped. Add cross-book text search and
selective OCR later (C). Resume structured extraction for selected material
only after the results can be evaluated and reviewed (D).

This is a proposed implementation sequence. No backup, migration, production
change or benchmark is recorded as complete here. Paths are repository-relative.

## First release and stopping points

Use a signed-in VTT library route, proposed as `/library`, available without
joining a room. Keep bulk ingestion and global catalog editing in the private
admin interface. Start with the library operator's own accessible collection.
An authorized DM needs no administrator credentials to read it. Verify how
the operator grants access before importing the collection.

| Milestone | What a DM can do | Dependencies | Developer days |
| --- | --- | --- | ---: |
| B0 | Recover the current system and open one original in a test environment | None | 1–3 |
| B1 | Import and read a batch without running extraction | B0 | 3–5 |
| B2 | Find and organize books for tonight | B1 catalog and access contracts | 3–5 |
| B3 | Read, search inside a book, annotate and resume | B1 stream and identity | 4–7 |
| B4 | Follow a page citation from preparation into play | B3 link contract and B2 access | 3–5 |
| B5 | Roll out to the full library and rehearse rollback | B1–B4 | 2–4 |

Allow **16–29 developer days** for the integrated release, **4–8** to the
first useful pilot. These are planning ranges for one developer. They exclude
bulk transfer time, repair of missing originals and future C/D work. Re-estimate
after B0 using measured backup duration, largest files, identity mapping and
deployment routing. B2 and B3 can proceed in parallel after B1. Keep B1
available as a fallback while refining the reader.

**Pilot journey.** Use a disposable campaign and a mixed set of ten books.
Find a scanned adventure by title, pin page 37 to Tonight, open a text-based
rulebook in another tab, find a phrase, switch back and reopen the adventure
after signing in on a second device. Then attach both pages to an encounter.
Run the journey again with no OCR, model server or page-image worker.

## B0 — Preserve and prove recovery

### B0.1 Capture the restart point

1. Start from the reviewed pre-change commit on main. Record its full SHA,
   deployed image digests, deployment revision, lockfile, migration history,
   worker versions and configuration names. Reconcile differences between
   deployment and source. Inventory uncommitted work separately. A tag only
   captures committed files. Leave unrelated work intact.
2. Create an annotated tag such as `nexuscodex-digitization-v1` and an
   archive branch such as `archive/nexuscodex-digitization-v1` at that SHA.
   Check for collisions, verify both resolve to it and retain an independent
   copy in the normal backup system. Verify a clean checkout builds. Branch
   implementation work separately from main.
3. Preserve the [upgrade plan](./upgrade-plan.md), [evaluation guidance](./goldset-review.md),
   `apps/codex/codex_backlog.json`, evaluation fixtures, custom prompts,
   parser settings, model identifiers, stage checkpoints and known failures.
   Record local-only dependencies and their restore locations privately.
   Keep the processor, admin tools, migrations and regression suites buildable
   on main. Maintain the rules registry and existing non-PDF behavior.
4. Run the baseline suites below. Save versions, failing cases and representative
   output counts in a dated recovery record. Keep proprietary samples, raw logs,
   credentials and database dumps outside Git and the published docs site.

### B0.2 Verify the data, independently of Git

Follow the [homelab runbook](./operations/nexuscodex-homelab.md). Inventory
actual mounts, bucket versions, free space and external dependencies before
choosing a maintenance window. Estimate copy time from measured throughput.

- Pause new imports, edits and scheduling for a consistent capture. Drain or
  checkpoint active jobs, record queued, delayed and failed jobs and their run
  IDs, then stop consumers. Do not purge queues. Record the cutoff time.
- Back up Codex PostgreSQL with schema and migration history, plus a matching
  snapshot of object storage including originals, covers, previews, page
  images and extracted assets. Include associated identity and VTT reference
  data in the coordinated backup where applicable. Preserve required deployment
  secrets through the existing secret backup process. Encrypt and retain an
  independent copy. Redis job state alone cannot restore the collection.
- Build a private manifest by document ID with storage key, size, SHA-256,
  format, page count, processing status and counts of pages, texts, chunks,
  extracted entities, annotations and references. Record missing keys,
  mismatches and duplicate bytes separately. Never infer missing originals
  from absent thumbnails. Do not merge records or discard derivatives.
- Restore to an isolated database and bucket with separate queue credentials,
  outbound processing disabled and no production endpoints. Compare every
  original against the manifest and compare per-document counts. Open a scan,
  a text PDF, a large book, an unprocessed book and a failed job's original.
  Check an old annotation, a structured result and a checkpoint. Resume one
  copied job in isolation and confirm it does not duplicate completed work.

**Gate.** Record backup IDs, restore commands, duration, discrepancies, test
results and the person responsible for recovery. Resolve unexplained loss
before migrating. Resume normal service after capture under the existing
policy until the pilot cutover. Refresh the baseline at cutover and reconcile
intervening writes. No library rollout depends on re-uploading existing books.

### B0.3 Prove the read path before building the shelf

Source baseline at `7f1bded6`, subject to rechecking at implementation time.

| Existing code | Consequence for the pilot |
| --- | --- |
| `apps/codex/services/admin-ui/src/pages/Documents.tsx` and `Reader.tsx` | View opens the original. Reader requires generated page images. Keep both available for comparison. |
| `apps/control-api/src/codex/upload.ts` | The signed-in admin creates a record, stores bytes and requests processing. Verify who owns that record in VTT. |
| `apps/codex/services/doc-api/src/routes/documents.ts` | Original content supports byte ranges. Verify them through the deployed gateway. |
| `apps/vtt/server/routes/documents.ts` and `apps/vtt/server/services/documentServiceClient.ts` | The content endpoint returns JSON containing a service URL. Test from a browser outside the service network. |
| `apps/vtt/src/components/DocumentViewer.tsx` | Reuse PDF.js behavior after testing first paint, worker loading, cancellation and page changes. |

Trace the same book from admin upload to a signed-in DM with a different
identity. Verify a stable mapping or explicit grant between admin-managed
books and VTT accounts. Do not equate admin ID, campaign membership or a
DM role with permission to read every book. Test a second, ungranted account.
Prove one page displays through the intended public application origin with
private services unreachable from the browser. Record the result before B1.

## B1 — Make the original independently readable

### B1.1 Separate availability from processing

Use additive Prisma migrations in `apps/codex/services/doc-api/prisma`.
Regenerate affected clients and update API schemas, admin summaries and
worker types together. The following field names are proposals.

| Concern | Representation | Rule |
| --- | --- | --- |
| Original | `sourceState` with unknown, uploading, available, missing | Only verified stored bytes become available. A rendering error is separate. |
| Identity | Existing document ID, storage key, size and `contentHash` | Keep original bytes immutable. A different edition gets a new ID. |
| Processing intent | `processingPolicy` with legacy or manual | Existing rows retain legacy intent until reviewed. New library PDFs use manual. |
| Processing outcome | Existing OCR status, search marker, checkpoints and outputs | Preserve their meaning. Never mark a skipped task successful. |
| Optional presentation | Existing thumbnail and page count | Missing cover uses a title card. Zero pages means unknown until verified. |

Deploy readers tolerant of absent fields first. Backfill in restartable ID
batches from the verified manifest with a dry run and per-batch counts.
Resolve unknown state on demand for existing books. Retain failed OCR
outcomes even when the book opens. List missing originals for operator repair.
Relink only verified identical bytes to an existing ID. Never replace a book
silently underneath bookmarks or published citations.

### B1.2 Change import and recovery together

1. Inventory all create, bulk, direct upload, retry and reprocess callers.
   Extend the private upload form and API with a server-enforced library
   default for PDFs. Show the existing 320 MiB client limit and verify proxy,
   application and storage limits agree. Report oversize exceptions in the
   inventory before promising full import. Leave Markdown unchanged.
2. Compute SHA-256 while spooling the upload. Use a batch ID and stable per-file
   retry key. Reserve a row, store bytes, verify size and checksum, then finalize
   idempotently. Reconcile ambiguous timeouts against storage before retrying.
   Hide incomplete rows from ordinary browsing. Report each failed file and
   retry only those files. Preserve successful uploads across a reload.
3. Warn authorized operators of exact duplicate bytes and offer skip or keep
   separate. Different hashes with similar titles require review. Never reveal
   another user's private holdings or auto-delete an original.
4. Skip automatic processing for manual imports. Enforce the policy in the
   processing API, scheduler, `apps/codex/services/doc-processor/src/startup-reconcile.ts`,
   retries and stage dispatch. Check policy again at job start. Allow an
   explicit authorized run with a recorded run ID. Preserve paused legacy
   work for deliberate resumption. A global processing pause must also cover
   legacy jobs and stale queued messages during rollout.
5. Expose separate counts for available, incomplete, missing and processing
   failures. Show “Ready to read” after finalization even when processing is
   off. Never require Redis queue submission for a successful library upload.

### B1.3 Deliver a minimal reading route

Keep the existing JSON content contract for compatible clients. Return a
same-origin URL for a new authenticated VTT byte stream, for example
`GET /api/documents/:id/bytes`. Forward range requests to private doc-api,
stream without buffering whole books and propagate 200, 206, 416, content
type, length, range and cancellation. Use private caching and exclude
protected content from shared service-worker caches. Keep doc-api private
and admin traffic behind Control API. Do not expose storage credentials.

Offer a paginated title list, Open and authorized Download. Provide a
browser-native PDF fallback if the custom renderer fails. Explain missing,
password-protected, unsupported and corrupt files separately where detectable.
Never persist PDF passwords. Refresh expired sessions without losing the
requested page. Validate the final route behind the deployed gateway.

**Gate.** Import 100 valid PDFs with workers off. Reconcile successful files
and IDs against the manifest. Inject an interrupted upload, duplicate, invalid
file and oversize file separately. Restart the processor twice in isolation.
No manual book should enqueue work. Confirm an old failed book still opens,
an old processed book retains outputs, and an explicitly selected legacy
job can run without triggering the other books.

## B2 — Make a large collection manageable

### B2.1 Define ownership and queries

Keep catalog data in Codex PostgreSQL. Reuse title, description, author,
type, tags and collections. Add optional validated publisher, edition and
setting fields with explicit “Unknown” filters. Index only after measuring
query plans. Make manual metadata authoritative over inferred values.

| Data | Proposed persistence | Who can change it |
| --- | --- | --- |
| Original and shared catalog | Existing document and admin APIs | Authorized library operators |
| Book access | Reuse verified grants or add an explicit document-to-account grant with revocation | Operator via private admin |
| Favorite, last page, last opened and reader preferences | One Codex row per authenticated user and document | That reader |
| Personal shelves and Tonight | User-owned shelf and ordered membership rows, unique by shelf and document | Shelf owner |
| Page pins, bookmarks and notes | Existing DocumentReference and DocumentAnnotation with private defaults | Their author |
| Campaign reading list and attached citations | Versioned VTT preparation data using the campaign UUID | Owner and co-DMs with preparation access |

Derive user identity server-side. Apply the same access rules before pagination,
totals, facets, search, thumbnails, range reads, downloads, annotations and
future snippets. Keep existing public and campaign sharing behavior under
regression tests. A new private library book is never implicitly shared with
players. Removing access must stop subsequent reads and clear stale previews.
Removing a shelf or a citation must never delete a document.

### B2.2 Build two distinct workflows

- **DM library.** Add a lazy-loaded VTT route and dashboard entry. Use a
  searchable, paginated catalog with a stable title and ID sort. Preserve
  filters, scroll position and view mode on return. Offer cover and compact
  list views, recent books, favorites, custom shelves and Tonight. Keep a
  keyboard-accessible way to reorder or remove pins. Allow book and page
  pins without copying a PDF.
- **Operator catalog.** Extend the existing admin Documents and BulkUpload
  screens. Preview bulk tag additions, removals and metadata replacements.
  Show affected counts and conflicting edits. Use expected versions, return
  per-row outcomes and permit retry of conflicts without overwriting changes.
  Export an import reconciliation report with no credentials or private URLs.
- **Covers.** Serve existing thumbnails first. Use a legible fallback for every
  other book. Offer bounded, independently retryable first-page cover generation
  after import. Never download every PDF to render a grid. Defer generation
  entirely when disabled. Track cover failures separately from availability.

**Gate.** With 1,000 synthetic records and a mix of missing covers and repeated
titles, find a book by edition and author, add it to Tonight, switch views
and reload. Verify stable pagination, private state isolation and no PDF
requests from the catalog. Check empty, loading, offline and restricted states.

## B3 — Make the reader useful at the table

### B3.1 Reader foundation

Extract a reusable viewer from the VTT component. Keep room synchronization
outside the private reader. Bundle the matching PDF.js worker locally, lazy
load it and render only visible pages plus a small neighboring window.
Cancel obsolete requests and release canvases and worker resources on tab
close. Test rapid switching and the first render after asynchronous loading.

Implement single-page and two-page views, fit width, zoom, rotation, page
entry, outline navigation and keyboard shortcuts. Default to single page on
narrow screens. Use PDF page labels for display where available. Always store
the **one-based physical PDF page** matching DocumentPage. For example, a
printed page 12 after six front-matter pages links to physical page 18.

Use `/library/books/:documentId?page=18` as the proposed copyable route.
An explicit page takes precedence over saved position, then page one.
Validate positive integers and report out-of-range targets after loading the
PDF. Never silently redirect a bad citation to an unrelated page. Resolve the
base path from deployment configuration. Do not put signed URLs, notes or
account IDs in the link.

### B3.2 Reading tools and persistence

1. Add selectable text, find next/previous and cancellable, incremental
   in-book search using embedded PDF text. Give image-only pages a clear
   “No selectable text” state. A scan must remain readable at every zoom.
2. Save progress after navigation settles and on tab changes. Retry failed
   saves visibly. Use an expected version to prevent a stale background tab
   from resetting a newer position. Keep open tab state local to the signed-in
   session. Restore the last confirmed position across devices.
3. Support named bookmarks, private notes and region highlights on scans and
   text PDFs. Inspect legacy coordinate conventions before conversion. Store
   new rectangles normalized to the unrotated page with a coordinate version.
   Test rotation, crop boxes, page spreads and zoom. Preserve legacy payloads
   and offer the legacy viewer if a mapping cannot be verified.
4. Add tab switching, recent pages and a compact Tonight panel. Allow a DM
   to keep a reader open beside the table without broadcasting navigation.
   Provide focus return, accessible controls and a text alternative for
   navigating outlines and annotations. Avoid implying scans have accessible
   text when OCR is absent.

**Gate.** Run the pilot journey on desktop and tablet. Close and reopen the
browser, then verify position on a second device. Exercise a rotated scan,
an odd-page book, Roman front matter, a missing outline, a multi-column text
PDF and a failed note save. Confirm old bookmarks and highlights still work.

## B4 — Connect preparation to play

Follow [ADR 0006 and its addendum](/vtt/adr/campaign-studio-sidecar-boundary).
The VTT owns campaign preparation and publication. Codex owns reading state
and originals. Forge remains the owner of reusable mechanical definitions.

1. **Contract first.** In `packages/game-contracts/src/prep.ts`, today's
   document reference contains only a document ID. Add a versioned page
   citation with an optional positive page number for legacy whole-book links
   and immutable source identity for new pinned citations. Use a verified
   content hash or an immutable document revision. Keep old reference keys
   stable and include page and source identity for new references. Test two
   different pages from one book, schema round trips and old saved plans.
2. **Server persistence.** Parse payloads from unknown with Zod. Attach
   citations to the DM-only portion of versioned session plans and encounters
   first, then NPCs and locations. Reuse expected revisions, preserve drafts
   on refetch and resolve HTTP 409 conflicts field by field. Do not use the
   legacy IndexedDB `codexLinks` table as the campaign authority. Inventory
   legacy links and offer reviewed import where campaign identity is known.
3. **Studio.** Offer “Attach book page” using the authorized catalog or a
   validated internal link. Show book, page, open, change and remove actions.
   Keep local campaign search separate from catalog queries. Present a
   campaign shelf derived from the accessible citations. Demo fixtures stay
   read-only and use synthetic references.
4. **Publication.** Distinguish optional DM reading aids from required plan
   dependencies in the schema. Pin included sources when publishing. Surface
   missing, changed or inaccessible references with repair or remove actions.
   Omit unresolved optional links with explicit author acknowledgment.
   Block unresolved required dependencies. Never mutate a published revision
   on replacement or silently substitute a different edition.
5. **Live table.** Open the pinned page from the DM session panel with a fresh
   access check. If access is lost later, keep play running and show an
   unavailable reference. Keep notes, book titles, IDs and URLs out of player
   projections, shared handouts, broadcasts and player exports. Only the owner
   activates or drives the table. No new canonical game-state writes are
   needed for private reading.

**Gate.** Owner and co-DM edit different fields concurrently, resolve a
conflict, publish two pages of the same book and activate as owner. Verify
both links open correctly. Revoke one reader's access and repeat. A player
must receive no private citation payload. Verify a renamed book, a missing
book, a changed hash and a legacy whole-book reference. Defer player excerpt
sharing to a separate design with explicit selection and preview.

## B5 — Verification, rollout and recovery

### Test matrix

Use synthetic or licensed local fixtures. Keep private PDFs out of CI.
Record commit, browser, device, network, file sizes, cold and warm caches,
trial counts and observed percentiles. The following are proposed targets.

| Check | Method and acceptance |
| --- | --- |
| Import | 100 valid PDFs, workers stopped, all accounted for and readable. Repeat retries without duplicate records or jobs. |
| Catalog | 1,000 records, 30 searches on the target LAN, p95 first results within 500 ms. Measure at 5,000 before expanding. |
| Reader | 30 cold opens across representative local books, p95 first legible page within two seconds on the target LAN. Report large scans separately, including bytes transferred. |
| Table use | Time five attempts from the dashboard to a saved page. Aim for under ten seconds each. Record wrong-page opens and manual steps. |
| Resilience | Restart services, drop a transfer, interrupt a save, deny storage access and stop optional workers. Reading failures never destroy the original or saved marks. |
| Privacy | Exercise operator, granted DM, ungranted co-DM, player, guest and signed-out sessions. Verify permissions for metadata, bytes, notes, search and exports. |
| Accessibility | Keyboard-only journey, visible focus, 200% zoom, desktop, tablet and phone reflow. Verify controls with a screen reader. |
| Preservation | Compare pre/post manifests and legacy regression results. Every difference has an attributable write or documented exception. |

### Engineering checks by change

Start with focused Vitest and Testing Library cases, API integration tests
against disposable backing services, then run the affected suites from root.

```sh
npm run test:codex
npm run test:codex:integration
npm test --workspace nexus-control-api
npm test --workspace admin-ui
npm run build:workspace-deps -- --workspace @nexus/campaign-studio
npm run test:ci --workspace nexus-vtt
npm run test:e2e --workspace nexus-vtt -- studio-authoring
npm run ci:preflight
npm run type-check
npm run build --workspace @nexus/docs
```

Add a managed Playwright library journey and run it explicitly alongside
Studio authoring. Run lint and builds for each changed workspace. Verify
the gateway in a production-shaped test deployment. If scope expands into
realtime or canonical game state, apply the repository's transaction,
recovery, managed multiplayer and conflict-soak checks before release.

### Release order

1. Deploy additive migrations and compatible API readers. Keep user-facing
   routes disabled. Pause processing before mixed-version deployment. Replace
   all consumers with policy-aware versions before enabling manual imports.
2. Enable one operator and one DM. Exercise ten books, then 100. Compare the
   manifest, queue activity, stream failures, latency, storage consumption
   and annotation errors after each batch. Keep diagnostics free of titles,
   query text, private notes and signed URLs.
   Test rollback with both a legacy processed book and a manual import.
   Verify the latter still opens through the minimal authorized reader with
   all advanced features off. Keep the old asset paths available until the
   recovery drill confirms every legacy annotation can be rendered.
3. Expand in restartable batches after sign-off. Keep separate controls for
   library visibility, new imports, advanced scheduling and Studio citations.
   Update API, database, configuration, deployment and DM help docs with
   tested procedures. Preserve the original reader until parity is verified.
4. Stop expansion for unexplained data drift, unauthorized visibility,
   unexpected jobs or lost marks. Pause writes in the affected feature,
   disable its entry point and retain the compatible API and schema. Fall
   back to original viewing for authorized users. Do not restart unaware
   legacy workers against manual imports.
5. Rehearse rollback with a bookmark created after the backup. Prefer a
   forward repair. For corruption, restore in isolation, reconcile later
   writes and validate before switching traffic. Never blindly restore over
   newer annotations or drop additive tables to revert the UI.

**Release evidence.** Keep a private dated record of the baseline, restore
drill, migration and batch counts, test runs, measured targets, exceptions,
rollback rehearsal and release owner. Mark B complete when the pilot journey
passes, preservation reconciles and the library operates with workers off.

## COA C — Search across books when B is stable

Reserve only stable document identity, physical page numbering, access checks
and independent processing intent in B. Avoid building a second search stack
or requiring an index for browsing.

1. **C1, embedded text.** Benchmark existing DocumentPage, DocumentText,
   DocumentChunk and PostgreSQL search with a mixed sample. Reuse trustworthy
   page text. Extract missing embedded text page by page in a bounded worker.
   Preserve layout data and never replace better text with an empty result.
   Record source hash, page, method, engine version, quality and run ID.
2. **C2, retrieval.** Index page text separately from catalog metadata. Return
   authorized, ranked snippets and physical page links. Show partial coverage,
   distinguish “not indexed” from “no matches” and retain the last good index
   until its replacement succeeds. Cancel stale queries and paginate results.
3. **C3, selective OCR.** Flag low-text pages for review. Let an operator
   select books or page ranges, preview expected work, cap concurrency and
   resource use, pause, retry and resume. Keep OCR output distinct from native
   text. Deduplicate by source, page, method and engine version. Never trigger
   structured extraction from an indexing request.

**Exit test.** Assemble 30 known queries with expected pages across native,
scanned and mixed PDFs. Measure top-five page recall, latency, missed pages,
OCR time and storage per book. Agree on a quality threshold using the pilot.
Repeat after interrupted indexing and permission revocation. Proceed to D
only when search is useful and a specific extraction workflow merits the cost.

## COA D — Resume selective digitization

Start with one reviewed entity type and one clearly bounded page range.
Use the B0 recovery record to rebuild the archived baseline and rerun its
evaluation fixtures. Compare that baseline to the maintained processor before
porting any changes. Reconcile schema and model drift in isolation.

- Create an explicit run specifying source hash, pages, entity types, engine,
  prompt and parser versions. Estimate cost and require a deliberate start.
  Reuse compatible checkpoints and retries. Keep all other books untouched.
- Stage candidates with page citations, supporting text, validation errors
  and provenance. Compare against previously accepted records. Preserve
  manual corrections and show differences before replacing any result.
- Let a reviewer accept, correct or reject candidates. Export accepted
  definitions through Forge's versioned interfaces. Never publish a candidate
  straight into a live session. Preserve a link back to the original page.
- Compare precision, recall, correction time and total time against manual
  entry. Expand one entity type at a time only if reviewed output saves work.
  Stopping a run or disabling D must leave B and C usable.

The immediate implementation task is **B0.1**, followed by the isolated
restore and signed-in reading proof. No OCR redesign is on the B critical path.
