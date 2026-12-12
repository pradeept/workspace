# Secure Document Workspace

Docker Compose runs Next.js, MongoDB, and SeaweedFS together. Signed-in users share documents. Anonymous previews expose only the version selected when the link was created.

## Run locally

Use Node.js 22.9 or later and pnpm 11. From this directory:

```sh
pnpm install --frozen-lockfile
pnpm setup:local
docker compose up -d --build --wait
pnpm seed
```

Open **http://127.0.0.1:3130**. In a second terminal, run **`pnpm cleanup --watch`** for the seven-day purge and storage cleanup. The worker catches up on startup and repeats every minute. `pnpm cleanup` runs one pass. MongoDB and file data persist under `.local-data/`. Setup generates private S3 credentials in ignored local files. Seeding is repeatable and preserves existing roles and documents.

| Demo login | Password | Initial role |
|---|---|---|
| `alice` | `Workspace-demo1` | Admin |
| `bob` | `Workspace-demo1` | Editor |
| `charlie` | `Workspace-demo1` | Editor |
| `david` | `Workspace-demo1` | Viewer |

These are local demonstration accounts. Both storage ports are bound to loopback. Set `MONGO_URL`, `MONGO_DB`, `S3_ENDPOINT`, or `S3_BUCKET` in `.env.local` to override local defaults.

### Host development alternative

The containerized app uses the Compose service names `mongo` and `seaweed`; host scripts use the published loopback ports. For hot reload, run Next.js on the host instead:

```sh
docker compose stop app
docker compose up -d --wait mongo seaweed
pnpm dev
```

Stop `pnpm dev` before restarting `app`; both serve port 3130. The image runs the standalone Next.js server as a non-root user. Storage data and `.env.local` are excluded from the build context.

## Access rules

| Action | Alice (admin) | Bob (editor, owner) | Charlie (editor, shared edit) | David (viewer, shared view) |
|---|---|---|---|---|
| Create a document | Yes | Yes | Yes, as its owner | No |
| Read an active document, download any version | Yes | Yes | Yes | Yes |
| Append a version | Yes | Yes | Yes | No |
| Grant or revoke user/group access | View or edit, subject to recipient role | Grant view; grant edit to individual Editors; revoke any grant | Grant view only to an individual user | No |
| Create an anonymous link | Yes | Yes | No | No |
| Trash, read trashed content, restore, permanently delete from trash | Yes | Yes | No | No |
| See a deleted row in the list | Yes | Yes | Name, deleter, time only | Name, deleter, time only |
| Manage groups and roles | Yes | No | No | No |

A shared editor like Charlie can give David a direct view grant on Bob's active document. That action cannot overwrite an existing edit grant. It does not let Charlie revoke grants, share with groups, or create anonymous links. If Charlie loses edit access, he immediately loses the ability to issue new grants. David keeps his direct view grant until Bob or an admin revokes it; David cannot share it onward.

Charlie with only a view grant behaves like David on Bob's file. Without a grant, neither sees the file. Apply the strongest direct or group grant, capped by the **current role**. Reject direct edit grants to viewers; allow edit grants to mixed-role groups and cap each member independently.

All document routes use the same server policy. For list, search, type filter and counts, restrict the database query to documents this user can see. The demo list is unpaginated. For a guessed document or version ID, return the same `404` as for a nonexistent resource. Use `403` when the user may see the document but cannot perform the requested action. Verify that a requested version belongs to the authorized document.

Ownership is fixed at creation, including in trash. Reject a change to Viewer while the user owns any active or trashed document. Proposed guard: reject demotion of the last admin. A committed role change or group removal applies on the next request, even in an existing session and even to deleted rows.

**Trash:** In one database transaction, record who deleted the document and when, and hide its links (`visible: false`, `error_reason: "the file is deleted"`). Keep versions and grants. Freeze version and sharing changes while trashed. Only the owner and admins can open content. Other recipients see the deleted row only while their current grants still qualify them.

**Restore:** Clear deletion metadata and the trash-specific link error. Reactivate only links that have not expired or been explicitly revoked. Never change the pinned version or original expiry. Account and group grants survive unchanged; group membership is always evaluated live.

**Purge:** At the seven-day cutoff deny further reads and restores, even between cleanup runs. A periodic host task uses the same purge operation as manual permanent deletion: transactionally enqueue every version key for deletion and remove the document and **all associated link records**. Retry object deletions until complete. If the host was stopped, process overdue documents on restart.

**Public preview:** The owner or an admin chooses an expiry (15 minutes, 1 hour or 24 hours) and gets a random link to the current version at creation. The creator can list and revoke their links; admins can manage all links. Every public content request checks token, expiry, revocation, visibility, document state and pinned version. Return only the preview, with `Cache-Control: no-store`; no history, browsing or download action. The page clears the preview at the original expiry and shows **“Link expired.”** Recheck status periodically and on tab focus so an open preview also closes after trash or revocation. Expiry ends service access; it cannot erase screenshots or bytes already received.

## Workspace and verification

Keep the interface to a login page, one document list with filename search and type filter, a document detail panel for versions and sharing, a trash view, and an admin-only users/groups screen. Anonymous links open a standalone preview. Use labeled actions, inline upload errors, loading indicators, and distinct empty states for “no documents” and “no search results.” Server responses determine which actions to show.

**`pnpm test`** runs route-level integration tests using a unique temporary database and real SeaweedFS objects with the Compose services running. It exercises the role restrictions, inaccessible identifiers, delegated sharing, concurrent version uploads, revocation during upload, group removal, role changes, trash, restore, expiry, and purge. Retention tests use backdated records rather than waiting seven days.

**`pnpm test:browser`** exercises the seeded accounts in headless Google Chrome against a running app at `http://127.0.0.1:3130` (`APP_URL` overrides). It uploads a disposable TXT, shares it through Alice → Charlie → David, verifies a mobile viewer download, then observes a public preview disappear on trash, return on restore, and expire while open. Only its own test link has its expiry shortened; the test permanently removes its document afterward.

**Limitations:** The app is designed for a small local workspace. Policy-changing writes serialize on one MongoDB lock to give upload finalization a clear ordering against revocation. Files are capped at 5,000,000 bytes; PDF validation checks the signature rather than parsing the whole file. Read-only preview cannot prevent saving content already received. There is no ownership transfer, deomotion of admins, hash based file verifcation.


## Threat Model Note:

- Access control: The server checks document access on each request. New operations must use the shared permission checks. Anyone with a public link can open its pinned version until the link expires or is revoked.
- Authentication and deployment: Demo accounts use a shared password, login has no rate limiting, and local MongoDB runs without authentication. A production deployment needs unique credentials, HTTPS, and authenticated, private database access.
- Untrusted files and integrity: PDF validation checks only the file signature, CSVs may contain spreadsheet formulas, and the app doesn’t verify stored files against checksums. Dependencies and container images haven’t been security-scanned.
- Monitoring and recovery: There’s basic error logging but no security audit trail or alerts. Failed storage deletions stay queued and are retried when the cleanup worker runs again.

above is the comparision agains OWASP top 10, due to time constraints couldn't do a full threat analysis..

## Decision Note:

- Use nextjs to reduce the time of dev & setup
- use seaweed for local object storage and map them to mongo collection, the mongo collection is the source of truth
- A shared editor can grant view only access to somebody else (charlie can grant view access to david), but david can't grant another view access to somebody else.
- other decisions can be found in AI chat history..