# Campaign Studio

Campaign Studio is the DM preparation workspace served by the Nexus VTT
gateway at `/codex-dm/`. It manages campaign objects, maps, encounters,
handouts, and session plans. Campaign authoring uses the signed-in VTT API and
PostgreSQL. Owners can download signed JSON backups for recovery on the same installation.

## Start locally

From the monorepo root, use the Node version in `.nvmrc` with npm 11.

```bash
npm ci
npm run build:workspace-deps -- --workspace @nexus/campaign-studio
npm run dev --workspace @nexus/campaign-studio
```

Open `http://localhost:3003/codex-dm/`. Start the VTT backend for signed-in
campaign authoring. Vite proxies `/api`, `/auth`, and `/users` to
`VITE_VTT_API_URL` (default `http://localhost:5001`). The read-only Ashes of
Veyra demo is available at `/codex-dm/demo/ashes-of-veyra/`.

## Author and run a session

A campaign owner can invite existing accounts as co-DMs in Campaign Settings.
Owners and co-DMs can edit and publish prep. The owner manages membership and
controls live session activation, advancement, and encounter deployment.
Studio checks the saved revision on each write. When edits conflict, compare
each field with the current saved value. Select **Keep saved** for fields you
want to discard locally, then apply the remaining edits. **Reload latest**
discards the entire local draft.

- Use **Quick capture** or Ctrl/Cmd+Shift+N to save an idea to the Inbox or
  convert it directly. The first line names an NPC or quest. The full text
  becomes its motivation or summary. Review older conversions in the Inbox
  before appending an original idea to a record.
- Use Ctrl/Cmd+K to search. Browser Back after opening a result restores the
  last search in this tab. Dismiss the dialog to clear the return point.
  Preview disables DM search, relationship tools, capture and campaign settings
  on the previewed record. Preview is a display aid. Use the live player client
  to verify what was actually shared.
- In the session planner, compare generated beats before adding missing ones
  or replacing the list. Undo the generation before leaving the planner.
  Keep clues private. For a reveal, write a separate Note, select **All
  players**, and choose that handout in the planner. Verify its title and text
  before sharing. Republish older handout steps that lack explicit public text.
  A co-DM can publish the plan. Only the table owner can reveal the handout.
  Players receive the reviewed text from the activated revision even when the
  file belongs to the co-DM. They can reopen it from **Rolls** in Simple Mode.
- As the table owner, open **Session Run Sheet** and **Record outcome**.
  Save privately to the Studio Inbox. In the next session planner, use
  **DM Prep & Readiness** and **Add to private recap**. Review the player
  teaser separately before publication.

### Recover work

After a failed save, keep the tab open. Retry with **Done** or download the
private draft for manual recovery and copy the fields you need. Returning to
that record in the same app lets you compare unsaved changes with the server.
The draft download is plain JSON for reference. It cannot be imported as a
campaign backup. Reloading or closing the app clears the in-memory draft.

1. As owner, open **Campaign settings → Backup and recovery**. For one
   archived record, choose **View archive** and restore the named record.
   Refresh the archive list after a revision conflict.
2. Choose **Download backup**. Store the unencrypted JSON securely. It
   includes private prep, archived objects, revisions, links and owner pins.
   It excludes uploaded files, membership, live state and activations.
3. In settings for a campaign you own, choose the unchanged file. Check the
   campaign name, record count and external asset references. Select
   **Restore as separate copy**. Retry the same export after a lost response.
   Each export creates at most one copy. The source remains unchanged.
4. Open the copy. Check links, revision history, pins and archived entries.
   Reconnect missing files, confirm access, invite collaborators as needed
   and verify the run sheet before live activation.

Version 1 backups are limited to 9 MiB. Restore requires the original owner
and the installation's original signing key. Rotating `SESSION_SECRET`
invalidates existing exports. Keep independent database and file backups,
and create fresh exports after key rotation. The VTT serves owner-only
`GET /api/campaigns/:campaignId/prep/backup`,
`POST /api/campaigns/:campaignId/prep/restore-copy` and
`POST /api/campaigns/:campaignId/prep/outcomes`. Outcomes require the active
activation ID, a stable request UUID for retries and up to 4,000 characters.
`POST /api/campaigns/:campaignId/prep/objects/:objectId/retire` is a backend
lifecycle API endpoint; the Studio UI uses archive and restore for recoverable
removal.

Published session plans pin their referenced revisions. Activation binds a
published plan to a VTT session. The VTT owns live scenes, encounters, and
actors. See the [Campaign Studio boundary](../docs/vtt/adr/0006-campaign-studio-sidecar-boundary.md).

## Build and test

```bash
npm run build --workspace @nexus/campaign-studio
npm test --workspace @nexus/campaign-studio
npm run test:e2e --workspace nexus-vtt -- studio-authoring
```

The [gateway Dockerfile](../vtt/docker/frontend.Dockerfile) builds Studio for
production. Use the [deployment guide](../../DEPLOYMENT.md) for the integrated
stack and health checks.
