# Offline-first data and synchronisation

## Principles

1. **Save locally first.** Every action is written to IndexedDB before anything else happens. A save never depends on the network.
2. **Queue explicitly.** Changes meant for the backend become `SyncOperation`s in the persistent `syncQueue` store.
3. **Report honestly.** The UI separates four states, through `SyncStateBadge` per record and `SyncStatusIndicator` globally:
   - *Saved on device*: a draft, or pending while offline.
   - *Pending sync*: queued and online.
   - *Synchronised*: acknowledged by the transport. In demo mode that means the local simulator, and the sync centre says so.
   - *Sync failed* or *Conflict*.
4. **Never overwrite silently.** Repositories reject stale writes (`ConcurrencyError`), and server conflicts leave local work untouched.

## What works offline

Viewing trips and details, inspections and odometer readings, expenses with receipts, proof of delivery with signature and photos, incidents, trip events (departure, stops, delay, arrival, completion), notifications, documents and the sync queue review. Translations and fixtures are bundled, so the app needs no network.

## SyncOperation

```ts
{
  id,             // stable, client-generated — also the server idempotency key
  organizationId, entityType, entityId,
  operationType,  // create | update | transition
  payload,        // full snapshot (and the event, for transitions)
  baseVersion,    // local version the change was based on (conflict detection)
  createdAt, updatedAt, retryCount, lastAttemptAt, nextAttemptAt,
  status,         // pending | inProgress | synced | failed | rejected | conflict
  error,          // { code, message, retryable }
  syncedAt
}
```

## Queue rules ([`sync-queue.service.ts`](../src/app/core/sync/sync-queue.service.ts))

- **Deduplication.** Enqueueing an existing operation ID is a no-op. Trip events, deliveries, incidents and inspection submissions use deterministic IDs (`op-<entityId>`), so retries and double taps never create duplicates.
- **Coalescing.** An unsent `update` replaces the payload of an unsent `create` or `update` for the same record. `transition` operations are never merged, because each one is an audit event.
- **Recovery.** An operation left `inProgress` by a crash returns to `pending` on load. Resending is safe because operations are idempotent.
- **Scope.** Only the operations of the signed-in driver are loaded. Unsent operations, unsent deliveries, inspections, incidents and expenses with their files, and drafts, survive sign-out. Operations are sent after that driver signs in again. They are wiped when the company takes the driver's access away.
- **Pruning.** Synchronised operations older than 7 days are removed; shared positions as soon as the server has answered, whatever it said.

## Engine ([`sync-engine.service.ts`](../src/app/core/sync/sync-engine.service.ts))

**Triggers:** a new operation, connectivity restored, app resumed (`App` plugin), a 60-second sweep while in the foreground, sign-in, and manual "Send now" or retry.

The engine sends operations one at a time, trip steps first, then incidents, then proof of delivery, then shared positions, then the rest oldest-first, so a receipt photo on a weak signal does not hold up the trip. If one operation fails, later operations for the same record are held so the server never sees changes out of order. Positions also wait for the steps of their trip: the server keeps them only once it knows the trip has departed.

| Transport result | Queue status | Behaviour |
| --- | --- | --- |
| `accepted` / `duplicate` | `synced` | Done |
| `retryable` (network, 5xx) | `failed`, `retryable: true` | Exponential backoff (5 s × 2ⁿ, max 5 min, ±20 % jitter). In the demo build, after 6 attempts it stays `failed` with `retryable: false` and needs a manual retry; with the backend it keeps trying. |
| `rejected` (validation, authorisation) | `rejected` | No automatic retry; the driver is notified. With the backend a refused expense becomes a draft again, with the reason, for the driver to correct; a refused delivery, inspection or incident stays on the phone until the driver dismisses the notice. |
| `conflict` | `conflict` | Local version kept; the driver may "Send my version again", and the server decides. For a trip step the decision is final: the trip is read again, later steps of the trip are still sent, and the driver dismisses the notice. The same goes for an expense the office already approved, recorded or deleted, and for a second proof of delivery of the same trip. |

Permanent failures and conflicts create a `syncFailed` notification.

## Mock transport ([`mock-sync-transport.ts`](../src/app/data-access/adapters/mock-sync-transport.ts))

The mock transport sends nothing anywhere. It:

- records accepted operation IDs in the `mockServer` store, so it can answer `duplicate`
- validates expense amounts and currencies
- adds configurable latency

Demo settings can simulate an offline device, temporary server errors and update conflicts.

## Attachments

Photos, receipts and signatures are files:

- **Native:** `Directory.Data/evidence/*`.
- **Web:** IndexedDB blobs.

Records hold only an `AttachmentRef`. Base64 is used only as the transport format of the Filesystem bridge and is never stored in records. With the backend, the transport sends the expense, uploads the receipt and confirms it. If any part fails, all three are repeated later; the server recognises what it already has. Deliveries, inspections and incidents work the same way with their signature and photos, and only the files still missing are uploaded again.

## Known gaps before production

- Writing a record and enqueueing its operation are two IndexedDB writes, not one transaction. A crash between them leaves a saved-but-unqueued record. A remote implementation should use a single transaction or a reconciliation pass.
- Pull-sync reads each list whole; an incremental pull would save data. See [supabase-migration.md](supabase-migration.md).
