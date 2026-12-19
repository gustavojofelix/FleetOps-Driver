# Migrating from mock data to Supabase

> **Status:** the read side, trip steps, proof of delivery, inspections, incidents, expenses, fuel and receipts, documents, notifications and shared positions are implemented; stop-by-stop progress is not.
>
> Done (`src/app/data-access/supabase/`): sign-in with phone number and PIN, forced PIN change, the driver's profile and trips read through `driver_profile()` and `driver_trips()` and kept in IndexedDB for offline use. Trip steps are sent by `SupabaseSyncTransport` to `driver_apply_operation(jsonb)`, which applies each operation once. A trip with unsent steps keeps the phone's version when trips are read; after a refusal the server's version replaces it. Expenses and fuel are read through `driver_expenses()` and sent to `driver_submit_expense(jsonb)`; the receipt is uploaded **after** the record (the storage policy checks the record's owner) and announced with `driver_confirm_receipt()`. Proof of delivery is read through `driver_deliveries()` together with the trips and sent to `driver_submit_delivery(jsonb)`, followed by each file and `driver_confirm_delivery_files()`; the trip step `recordFailedDelivery` is not sent, because the failed delivery itself informs dispatch. Everything else stays closed by `BACKEND_FEATURES` until it has an endpoint.
>
> Inspections and incidents work like the proof of delivery: `driver_submit_inspection(jsonb)` and `driver_submit_incident(jsonb)`, each photo after its record, then `driver_confirm_report_files(kind, id)`. They are read together with the trips (`driver_inspections()`, `driver_incidents()`). What holds a trip back arrives as `block` in `driver_trips()` and becomes the statuses `inspectionRequired` and `incidentReported`.
>
> Documents (`driver_documents()`) and notifications (`driver_inbox()`) are only read. The file of a document is downloaded when the driver opens it and kept as `localFile`. What the driver reads is marked on the phone first and then with `driver_mark_notifications_read()`; if that fails, the next refresh sends it. Push messages (`PushService`) carry no data of their own: they make the app refresh, or open the notification they name.
>
> Shared positions are only sent, one by one, to `driver_submit_position(jsonb)`; they are never read back and leave the phone once sent.
>
> The backend that was built differs from sections 3 and 4 of this guide: a driver is linked by `drivers.user_id` (there is no `driver_memberships` table), is **not** an organisation member, and reads nothing straight from the tables — only through those functions. See `docs/BACKEND_INTEGRATION.md` ("Driver app") in the web project. Sections 5 to 9 still describe work to do.

## 1. What stays and what changes

| Stays unchanged | Replaced or added |
| --- | --- |
| All `features/*` pages and components | `data-access/supabase/*` repository implementations |
| `core/domain/*` services and rules | `SupabaseAuthRepository` |
| `SyncQueueService`, `SyncEngine` | `SupabaseSyncTransport` (replaces `MockSyncTransport`) |
| Models, i18n, theme, GPS, storage | `provideSupabaseDataAccess()` in `app.config.ts` |

```ts
// app.config.ts
providers: [providePlatformServices(), provideSupabaseDataAccess(), ...]
```

Keep `provideMockDataAccess()` for tests and demos.

## 2. Configuration

- The client receives only the **project URL and anon key**. Never ship the service-role key. Inject them at build time (for example `environment.supabase = { url, anonKey }`).
- Use `@supabase/supabase-js` with a custom storage adapter backed by Capacitor Preferences, or a secure-storage plugin, for the auth session.

## 3. Authentication

`SupabaseAuthRepository.signIn(email, password)`:

1. Call `supabase.auth.signInWithPassword`.
2. Read the caller's `drivers` row to get `driverId` and `organizationId`. RLS limits this to `auth.uid()`.
3. Return the `AuthOutcome` the screens already expect.

`SessionService` keeps only non-secret identifiers. Supabase manages tokens and refresh. Consider phone OTP for drivers without email.

## 4. Schema and tenant isolation

Create one table per entity, mirroring `core/models`. Every tenant table carries `organization_id uuid not null` and audit columns (`created_at`, `updated_at`, `version int`).

```sql
create table driver_memberships (
  user_id uuid references auth.users primary key,
  driver_id uuid not null references drivers(id),
  organization_id uuid not null references organizations(id),
  role text not null check (role in ('driver','dispatcher','supervisor','admin'))
);

create function auth_org() returns uuid language sql stable security definer as
  $$ select organization_id from driver_memberships where user_id = auth.uid() $$;
create function auth_driver() returns uuid language sql stable security definer as
  $$ select driver_id from driver_memberships where user_id = auth.uid() $$;

alter table trips enable row level security;
create policy trips_driver_read on trips for select
  using (organization_id = auth_org() and driver_id = auth_driver());
-- No direct UPDATE for drivers: status changes go through the apply_operation RPC (section 5).
```

Apply equivalent policies to expenses, inspections, deliveries, incidents, notifications, trip events and positions: the row must be in the caller's organisation, and owned by the caller where it belongs to a driver. Documents are readable when the owner is the driver, an organisation vehicle or trailer, or one of the driver's trips.

**Never rely on Angular filtering for access control.** `ScopedCollection` only mirrors these rules for the demo.

## 5. Writes: an idempotent operation endpoint

Create an RPC or Edge Function, `apply_operation(op jsonb)`, that:

1. **Idempotency.** Inserts `op.id` into `processed_operations` (primary key). If the ID exists, return `duplicate`.
2. **Authorisation and validation.** Checks tenant and ownership, then validates the payload. Return `rejected` with a code on failure.
3. **Transitions.** Re-evaluates the trip transition **server-side** with the same table as `trip-state-machine.ts`. The server is authoritative.
4. **Concurrency.** For updates, compares `op.baseVersion` with the row's `version`. On mismatch, return `conflict` with the server version.
5. **Write.** Applies the change and appends audit rows in a single transaction.

`SupabaseSyncTransport.send()` maps HTTP and RPC results to `SyncSendResult`:

| Result | Mapped to |
| --- | --- |
| Network error, 5xx, 429 | `retryable` |
| 4xx validation or authorisation | `rejected` |
| 409 | `conflict` |

## 6. Reads and pull-sync

- Repositories query Supabase when online and cache results into IndexedDB (`LocalDatabase`), so the app keeps working offline.
- Add an incremental pull: `updated_at > lastPulledAt` per table, or Realtime subscriptions for trips and notifications.
- **Conflict rule.** Never overwrite a local record that has pending operations. Mark it as conflicted and show both versions.

## 7. Evidence storage

- Use a private Storage bucket `evidence/{organization_id}/{entity}/{id}`, with RLS on `storage.objects` matching the tenant.
- Upload attachments **before** sending the record. Use resumable uploads (TUS) for poor networks.
- Replace `AttachmentRef.storage` with `'remote'` and the object path. Keep the local file until the upload is confirmed.
- Signatures and photos are personal data. Define retention and access policies.

## 8. Authorisation-sensitive features

- **Expense approval.** Only dispatcher or supervisor roles, through an RPC. Remove the demo review panel (it's already hidden when `demoMode` is false).
- **Inspection override.** A server RPC checks a supervisor role and records an audit row. Set `allowDemoInspectionOverride: false` and replace the client form with a "request override" operation.
- **Cancellation and assignment.** Dispatch only. Notify drivers with Realtime or push notifications through FCM, sent from an Edge Function.

## 9. Server-side AI

See [ai-integration.md](ai-integration.md). Add an authenticated Edge Function. API keys live only in Supabase secrets.

## 10. Checklist

- [ ] Tables, RLS and helper functions, with tests using `pgTAP` or the Supabase test helpers
- [ ] `apply_operation` with idempotency, validation, state machine and versioning
- [ ] Supabase repositories, transport and auth provider
- [ ] Attachment upload pipeline
- [ ] Pull-sync with conflict marking
- [ ] Set `environment.prod.ts` `demoMode: false`, remove demo accounts from the bundle
- [x] Push notifications (FCM) for assignments and schedule changes (needs a Firebase project)
