# Domain model

All models live in [`src/app/core/models`](../src/app/core/models).

- Tenant-owned entities carry `organizationId` (`TenantOwned`).
- Mutable records carry `createdAt`, `updatedAt` and a monotonic `version` (`Audited`).
- Timestamps are ISO 8601 with an explicit offset.

| Entity | File | Notes |
| --- | --- | --- |
| Organization | `organization.ts` | Time zone, default currency, configured dispatch contact (`phone: null` means not configured) |
| Driver | `driver.ts` | Licence, assigned vehicle and trailer |
| Vehicle / Trailer | `vehicle.ts`, `trailer.ts` | Tank capacity is used by anomaly rules |
| Trip | `trip.ts` | Status, `resumeStatus`, stops, cargo, budget, decline request, demo inspection override |
| TripStop | `trip-stop.ts` | `pending → arrived → departed`, or `skipped` (with a reason) |
| TripEvent | `trip-event.ts` | Append-only log entry with location evidence |
| Inspection / InspectionItem | `inspection.ts`, `inspection-item.ts` | Configurable template ([`inspection-template.ts`](../src/app/core/config/inspection-template.ts)) |
| Expense / ExpenseAttachment | `expense.ts`, `expense-attachment.ts` | `Money` in minor units plus original currency |
| DeliveryConfirmation / DeliveryLine | `delivery-confirmation.ts`, `delivery-line.ts` | Outcome full / partial / failed |
| Incident | `incident.ts` | `source: driver | inspection`; one from an inspection leaves the photos there. `officeResponse` is dispatch's answer |
| DocumentRecord | `document-record.ts` | Status derived from dates only; `file` is the company's copy, `localFile` the one on this phone |
| AppNotification | `notification.ts` | Named to avoid clashing with the DOM `Notification`; title and body are translation keys |
| GpsPosition / TripPositionRecord | `gps-position.ts` | `source: 'device'` only — never fabricated |
| EventLocation | `event-location.ts` | `device` / `manual` / `none` |
| SyncOperation | `sync-operation.ts` | See [offline-sync.md](offline-sync.md) |
| AiInsight | `ai-insight.ts` | Localisable items (translation key plus parameters), provider kind, disclaimer |
| AttachmentRef | `attachment-ref.ts` | Small reference to a local file; base64 is never stored in records |

## Trip status machine

Implemented in [`trip-state-machine.ts`](../src/app/core/domain/trip-state-machine.ts) as an explicit table. Anything not listed is rejected.

| Action | From | To | Extra prerequisites |
| --- | --- | --- | --- |
| accept | assigned | accepted | — |
| requestDecline | assigned | (unchanged) | Reason; dispatch decides |
| failInspection | accepted, inspectionRequired, readyToDepart | inspectionRequired | Triggered by a safety-critical failure |
| markReady | accepted, inspectionRequired | readyToDepart | Passed pre-trip inspection (if required); no unresolved safety failure unless a demo override exists |
| depart | readyToDepart | inTransit | No other trip of the driver on the road |
| reportDelay | inTransit | delayed | Remembers `resumeStatus` |
| reportIncident | readyToDepart, inTransit, delayed, arrived | incidentReported | Remembers `resumeStatus` (a delayed trip resumes on the road) |
| resume | delayed, incidentReported | `resumeStatus` | — |
| arrive | inTransit, delayed | arrived | All intermediate stops departed or skipped |
| confirmDelivery | arrived | delivered | Latest delivery is full or partial and signed (configurable) |
| recordFailedDelivery | arrived | (unchanged) | Latest delivery is failed; awaits dispatch, then a new attempt can be recorded |
| complete | delivered | completed | Final odometer ≥ start odometer (configurable) |

With the backend, features that are off (`features` in `app-config.ts`) are not prerequisites: stops in between do not hold back `arrive`.

A trip can also become `delivered` because dispatch said so. It can then be completed without a proof of delivery, and the driver can still add one.

`cancelled` is set only by dispatch. The UI never sets a status directly. `TripWorkflowService.perform` evaluates the transition, saves with a version check, appends an event and queues one idempotent `transition` operation.

## Exceptional cases

- **Partial delivery.** Per line: delivered + damaged ≤ expected, and every gap must be explained. A trip without cargo lines (every trip of the backend) needs notes that say what is missing or damaged.
- **Failed delivery.** Needs a reason and notes. No signature is required. The trip stays `arrived` and the driver can try again.
- **Breakdown or accident.** Reported as an incident. If "vehicle cannot continue" is ticked, the trip moves to `incidentReported`.
- **Safety-critical inspection failure.** Creates an incident, moves the trip to `inspectionRequired` and blocks departure. A later passing inspection, or the demo override, unblocks it.

## Money

- Amounts are stored as `{ amountMinor, currency }` with MZN, USD or ZAR.
- Totals are grouped per currency (`sumByCurrency`) and never added across currencies.
- `ConvertedMoney` is reserved for a future reporting currency and keeps the original amount, rate, rate date and source.

## Expense status flow

`draft → submitted → underReview → approved | rejected`, and `rejected → submitted` after correction. Drivers can edit drafts and rejected expenses. Approval exists only as a labelled demo simulation (`reviewIsDemo: true`).

With the backend there is no `underReview`: an expense stays `submitted` until the office approves or rejects it. Fuel goes `submitted → recorded`, because the office does not approve it.

## Fixtures

Fixtures live in `src/assets/data/*.json`:

- 2 organisations, 3 drivers, 5 vehicles, 5 trailers
- 12 trips, 54 events, 10 inspections, 20 expenses
- 6 deliveries, 6 incidents, 10 documents, 10 notifications

All cross-references were validated when the fixtures were generated. Company and customer names are fictional, and phone numbers are masked or placeholders.
