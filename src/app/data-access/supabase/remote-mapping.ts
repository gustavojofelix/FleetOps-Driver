import { AttachmentKind, AttachmentRef } from '../../core/models/attachment-ref';
import { DELIVERY_FAILURE_REASONS, DeliveryConfirmation, DeliveryFailureReason } from '../../core/models/delivery-confirmation';
import { DocumentRecord, DocumentType } from '../../core/models/document-record';
import { Driver } from '../../core/models/driver';
import { EntityRef } from '../../core/models/entity-ref';
import { EventLocation } from '../../core/models/event-location';
import { Expense, EXPENSE_CATEGORIES, ExpenseCategory, ExpenseStatus } from '../../core/models/expense';
import {
  Incident,
  INCIDENT_SEVERITIES,
  INCIDENT_TYPES,
  IncidentSeverity,
  IncidentType,
} from '../../core/models/incident';
import { Inspection } from '../../core/models/inspection';
import { TripPositionRecord } from '../../core/models/gps-position';
import { InspectionCategory } from '../../core/models/inspection-item';
import { CURRENCY_CODES, CurrencyCode } from '../../core/models/money';
import { AppNotification, NotificationType } from '../../core/models/notification';
import { Organization } from '../../core/models/organization';
import { Trailer, TrailerType } from '../../core/models/trailer';
import { Trip } from '../../core/models/trip';
import { TripStatus } from '../../core/models/trip-status';
import { TripStop, TripStopStatus } from '../../core/models/trip-stop';
import { Vehicle, VehicleType } from '../../core/models/vehicle';
import { extensionFor } from '../../core/storage/attachment-store';
import { toMajorUnits, toMinorUnits } from '../../shared/utils/money';
import {
  RemoteDelivery,
  RemoteDeliverySubmission,
  RemoteDocument,
  RemoteExpense,
  RemoteExpenseSubmission,
  RemoteIncident,
  RemoteIncidentSubmission,
  RemoteInspection,
  RemoteInspectionSubmission,
  RemoteLocation,
  RemoteNotification,
  RemotePosition,
  RemoteProfile,
  RemoteReportKind,
  RemoteTrailer,
  RemoteTrip,
  RemoteTripStatus,
  RemoteVehicle,
} from './driver-backend';

/**
 * Dispatch keeps seven trip statuses in the web application; the app shows them with its own.
 * What the driver recorded in between (`driverStep`) refines them: until the trip leaves, it is
 * "assigned" while the driver has not accepted it, whether or not dispatch is preparing it.
 */
const TRIP_STATUS: Record<RemoteTripStatus, TripStatus> = {
  planned: 'assigned',
  preparing: 'assigned',
  in_transit: 'inTransit',
  delayed: 'delayed',
  delivered: 'delivered',
  completed: 'completed',
  cancelled: 'cancelled',
};

const VEHICLE_TYPE: Record<string, VehicleType> = { truck_tractor: 'tractor' };

const TRAILER_TYPE: Record<string, TrailerType> = {
  flatbed: 'flatbed',
  skeletal: 'container',
  tautliner: 'curtainside',
  tanker: 'tanker',
  refrigerated: 'refrigerated',
  lowbed: 'lowbed',
  tipper: 'tipper',
};

/** Where a trip can be when an incident stops it. */
const STOPPABLE: readonly TripStatus[] = ['readyToDepart', 'inTransit', 'delayed', 'arrived'];

/** What the driver recorded can hold the trip back: a failed inspection, or an incident. */
export function mapTripStatus(
  trip: Pick<RemoteTrip, 'status' | 'driverStep' | 'block'>,
): TripStatus {
  const progress = tripProgress(trip);
  if (trip.block === 'incident' && STOPPABLE.includes(progress)) {
    return 'incidentReported';
  }
  return trip.block === 'inspection' && (progress === 'accepted' || progress === 'readyToDepart')
    ? 'inspectionRequired'
    : progress;
}

/** How far the trip is, whatever holds it back. */
function tripProgress(trip: Pick<RemoteTrip, 'status' | 'driverStep'>): TripStatus {
  // A status this version does not know is shown as assigned, not dropped with the trip.
  const status = TRIP_STATUS[trip.status] ?? 'assigned';
  if (status === 'assigned') {
    return trip.driverStep === 'ready_to_depart'
      ? 'readyToDepart'
      : trip.driverStep === 'accepted'
        ? 'accepted'
        : 'assigned';
  }
  return (status === 'inTransit' || status === 'delayed') && trip.driverStep === 'arrived'
    ? 'arrived'
    : status;
}

export function mapDriver(profile: RemoteProfile): Driver {
  const driver = profile.driver;
  return {
    id: driver.id,
    organizationId: driver.organizationId,
    employeeNumber: driver.employeeNumber ?? '',
    fullName: [driver.firstName, driver.lastName].filter(Boolean).join(' '),
    preferredName: driver.firstName,
    phone: driver.phone ?? '',
    // Not part of what the backend tells the app about a driver.
    email: '',
    homeDepot: '',
    licence: {
      number: driver.licenceNumber ?? '',
      categories: driver.licenceCategory ? [driver.licenceCategory] : [],
      issuingCountry: '',
      issuedOn: null,
      expiresOn: driver.licenceExpiry,
    },
    assignedVehicleId: profile.vehicle?.id ?? null,
    assignedTrailerId: profile.trailer?.id ?? null,
  };
}

export function mapOrganization(profile: RemoteProfile): Organization | null {
  const organization = profile.organization;
  if (!organization) {
    return null;
  }
  const currency = organization.reportingCurrency as CurrencyCode;
  return {
    id: organization.id,
    name: organization.displayName,
    country: '',
    timezone: organization.timeZone ?? 'Africa/Maputo',
    defaultCurrency: CURRENCY_CODES.includes(currency) ? currency : 'MZN',
    // The company's own number: the backend has no separate dispatch contact.
    dispatch: {
      teamName: organization.displayName,
      phone: organization.phone?.trim() || null,
      hours: '',
      isDemoValue: false,
    },
  };
}

export function mapVehicle(vehicle: RemoteVehicle, organizationId: string): Vehicle {
  return {
    id: vehicle.id,
    organizationId,
    registration: vehicle.plateNumber,
    fleetNumber: vehicle.fleetNumber ?? '',
    make: vehicle.make ?? '',
    model: vehicle.model ?? '',
    year: null,
    type: VEHICLE_TYPE[vehicle.type ?? ''] ?? 'rigid',
    fuelTankLitres: vehicle.tankCapacityL ?? 0,
    lastKnownOdometerKm: vehicle.odometerKm,
  };
}

export function mapTrailer(trailer: RemoteTrailer, organizationId: string): Trailer {
  return {
    id: trailer.id,
    organizationId,
    registration: trailer.plateNumber,
    type: TRAILER_TYPE[trailer.type ?? ''] ?? 'flatbed',
    axles: null,
    capacityTonnes: trailer.capacityTonnes ?? 0,
  };
}

const DEPARTED: readonly RemoteTripStatus[] = ['in_transit', 'delayed', 'delivered', 'completed'];
const REACHED: readonly TripStatus[] = ['arrived', 'delivered', 'completed'];

export function mapTrip(
  trip: RemoteTrip,
  owner: { driverId: string; organizationId: string },
): Trip {
  const cargo = trip.cargo ?? {};
  const status = mapTripStatus(trip);
  const progress = tripProgress(trip);
  const actualArrival = trip.actualArrival ?? (progress === 'arrived' ? trip.driverStepAt : null);
  return {
    id: trip.id,
    organizationId: owner.organizationId,
    reference: trip.reference,
    driverId: owner.driverId,
    vehicleId: trip.vehicle.id,
    trailerId: trip.trailer?.id ?? null,
    customerName: trip.customerName,
    status,
    resumeStatus:
      status === 'delayed' || (status === 'incidentReported' && progress === 'delayed')
        ? 'inTransit'
        : status === 'incidentReported'
          ? progress
          : null,
    cargo: {
      description: cargo.description ?? '',
      weightKg:
        typeof cargo.weightTonnes === 'number' && cargo.weightTonnes > 0
          ? Math.round(cargo.weightTonnes * 1000)
          : null,
      // The backend does not record dangerous goods; the badge is shown only when it is known.
      hazardous: false,
      containerNumbers: cargo.containerRef ? [cargo.containerRef] : [],
      sealNumbers: cargo.sealNumber ? [cargo.sealNumber] : [],
      lines: [],
    },
    stops: mapStops(trip, progress, actualArrival),
    plannedDeparture: trip.plannedDeparture,
    plannedArrival: trip.plannedArrival,
    actualDeparture: trip.actualDeparture,
    actualArrival,
    completedAt: trip.status === 'completed' ? (trip.actualArrival ?? trip.updatedAt) : null,
    instructions: (trip.notes ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    requiredDocumentTypes: [],
    requiresPreTripInspection: trip.inspectionRequired ?? false,
    crossBorder: trip.crossBorder,
    plannedDistanceKm: trip.plannedDistanceKm,
    budget: { fuel: null, tolls: null, allowances: null },
    startOdometerKm: null,
    endOdometerKm: trip.endOdometerKm ?? null,
    declineRequest: trip.declinedAt
      ? { reasonCode: 'other', note: trip.declineReason ?? '', requestedAt: trip.declinedAt }
      : null,
    inspectionOverride: null,
    cancellationReason: null,
    createdAt: trip.updatedAt,
    updatedAt: trip.updatedAt,
    version: 1,
  };
}

/**
 * Origin, the places in between, destination. The backend knows when the trip left and arrived,
 * not where it is in between: the places in between stay pending until the trip has arrived.
 */
function mapStops(trip: RemoteTrip, progress: TripStatus, actualArrival: string | null): TripStop[] {
  const departed = DEPARTED.includes(trip.status) || trip.actualDeparture !== null;
  const reached = REACHED.includes(progress);
  const between = placesBetween(trip);
  const stop = (
    key: string,
    sequence: number,
    fields: Omit<TripStop, 'id' | 'sequence'>,
  ): TripStop => ({ id: `${trip.id}:${key}`, sequence, ...fields });

  return [
    stop('origin', 1, {
      type: 'pickup',
      ...place(trip.origin),
      plannedArrival: trip.plannedDeparture,
      actualArrival: null,
      actualDeparture: trip.actualDeparture,
      status: departed ? 'departed' : 'pending',
    }),
    ...between.map((name, index) =>
      stop(`via-${index + 1}`, index + 2, {
        type: isBorderPost(name, trip.borderPost) ? ('border' as const) : ('waypoint' as const),
        name,
        city: name,
        countryCode: '',
        plannedArrival: null,
        actualArrival: null,
        actualDeparture: null,
        status: (reached ? 'departed' : 'pending') as TripStopStatus,
      }),
    ),
    stop('destination', between.length + 2, {
      type: 'delivery',
      ...place(trip.destination),
      plannedArrival: trip.plannedArrival,
      actualArrival,
      actualDeparture: null,
      status: trip.status === 'completed' ? 'departed' : reached ? 'arrived' : 'pending',
    }),
  ];
}

function place(location: RemoteLocation): Pick<TripStop, 'name' | 'city' | 'countryCode'> {
  return {
    name: location.site || location.city,
    city: location.city,
    countryCode: location.country ?? '',
  };
}

/** The waypoints without the two ends, which the route usually repeats. */
function placesBetween(trip: RemoteTrip): string[] {
  const names = (trip.waypoints ?? []).filter(
    (name) => typeof name === 'string' && name.trim().length > 0,
  );
  const same = (a: string, b: string) =>
    a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
  if (names.length && same(names[0], trip.origin.city)) {
    names.shift();
  }
  if (names.length && same(names[names.length - 1], trip.destination.city)) {
    names.pop();
  }
  return names;
}

/** A border post is written as its two sides, e.g. "Machipanda / Forbes". */
function isBorderPost(name: string, borderPost: string | null): boolean {
  return (borderPost ?? '')
    .split('/')
    .map((side) => side.trim().toLocaleLowerCase())
    .includes(name.trim().toLocaleLowerCase());
}

const EXPENSE_STATUS: Record<RemoteExpense['status'], ExpenseStatus> = {
  pending: 'submitted',
  approved: 'approved',
  rejected: 'rejected',
  recorded: 'recorded',
};

/** The app's ids carry a prefix; what follows is the id of the record on the server. */
type IdPrefix = 'exp' | 'dlv' | 'inc' | 'insp' | 'pos';
const LOCAL_ID = /^(exp|dlv|inc|insp|pos)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function remoteId(id: string, prefix: IdPrefix): string | null {
  const match = LOCAL_ID.exec(id);
  return match?.[1] === prefix ? match[2] : null;
}

export function remoteExpenseId(id: string): string | null {
  return remoteId(id, 'exp');
}

export function localExpenseId(remoteId: string): string {
  return `exp-${remoteId}`;
}

/** `{organization}/{fuel|expenses}/{record}/{file}`, as the storage policies expect it. */
export function receiptPath(
  expense: Pick<Expense, 'id' | 'organizationId' | 'category'>,
  fileName: string,
): string {
  const folder = expense.category === 'fuel' ? 'fuel' : 'expenses';
  return `${expense.organizationId}/${folder}/${remoteExpenseId(expense.id)}/${fileName}`;
}

/** The name a receipt has, or will have, on the server. */
export function receiptFileName(receipt: Expense['receipt']): string | null {
  return receipt && storedName(receipt, 'receipt');
}

function storedName(file: AttachmentRef, kind: AttachmentKind): string | null {
  return file.storage === 'remote'
    ? (file.path?.split('/').pop() ?? null)
    : `${kind}-${file.id}.${extensionFor(file.mimeType)}`;
}

/** `local` is the copy on this phone: its photo is used as long as it is the one the office has. */
export function mapExpense(
  remote: RemoteExpense,
  owner: { driverId: string; organizationId: string },
  local: Expense | null = null,
): Expense {
  const currency = remote.currency as CurrencyCode;
  const category = (EXPENSE_CATEGORIES as readonly string[]).includes(remote.category)
    ? (remote.category as ExpenseCategory)
    : 'other';
  const record = { id: localExpenseId(remote.id), organizationId: owner.organizationId, category };
  const name = remote.receiptFileName;
  return {
    ...record,
    driverId: owner.driverId,
    tripId: remote.tripId,
    vehicleId: remote.vehicleId ?? '',
    amount: { amountMinor: toMinorUnits(Number(remote.amount)), currency },
    transactionDate: new Date(remote.paidAt).toISOString(),
    supplier: remote.supplier,
    description: remote.description,
    odometerKm: remote.odometerKm,
    fuel:
      category === 'fuel'
        ? {
            litres: Number(remote.litres),
            pricePerLitre: { amountMinor: toMinorUnits(Number(remote.pricePerLitre)), currency },
            station: remote.station ?? remote.supplier,
            fullTank: remote.fullTank ?? true,
          }
        : null,
    receipt: !name
      ? null
      : local?.receipt && receiptFileName(local.receipt) === name
        ? local.receipt
        : {
            id: `remote-${remote.id}-${name}`,
            kind: 'receipt',
            mimeType: /\.pdf$/i.test(name) ? 'application/pdf' : 'image/jpeg',
            sizeBytes: 0,
            createdAt: remote.submittedAt,
            storage: 'remote',
            path: receiptPath(record, name),
          },
    status: EXPENSE_STATUS[remote.status] ?? 'submitted',
    rejectionReason: remote.rejectionReason ?? null,
    submittedAt: remote.submittedAt,
    reviewedAt: remote.reviewedAt ?? null,
    reviewIsDemo: false,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
    version: 1,
  };
}

export function toRemoteExpense(expense: Expense, operationId: string): RemoteExpenseSubmission | null {
  const id = remoteExpenseId(expense.id);
  if (!id) {
    return null;
  }
  return {
    operationId,
    id,
    category: expense.category,
    amount: toMajorUnits(expense.amount.amountMinor),
    currency: expense.amount.currency,
    paidAt: expense.transactionDate,
    submittedAt: expense.submittedAt,
    supplier: expense.supplier,
    description: expense.description,
    tripId: expense.tripId,
    vehicleId: expense.vehicleId || null,
    odometerKm: expense.odometerKm,
    receiptFileName: receiptFileName(expense.receipt),
    ...(expense.fuel && {
      litres: expense.fuel.litres,
      pricePerLitre: toMajorUnits(expense.fuel.pricePerLitre.amountMinor),
      fullTank: expense.fuel.fullTank ?? true,
      station: expense.fuel.station,
    }),
  };
}

export function localDeliveryId(remoteId: string): string {
  return `dlv-${remoteId}`;
}

/** `{organization}/deliveries/{delivery}/{file}`, as the storage policies expect it. */
export function deliveryFilePath(delivery: Pick<DeliveryConfirmation, 'id' | 'organizationId'>, fileName: string): string {
  return `${delivery.organizationId}/deliveries/${remoteId(delivery.id, 'dlv')}/${fileName}`;
}

/** The signature and the photos with the names they have, or will have, on the server. */
export function deliveryFiles(
  delivery: Pick<DeliveryConfirmation, 'signature' | 'photos'>,
): { name: string; file: AttachmentRef }[] {
  return [delivery.signature, ...delivery.photos].flatMap((file) => {
    const name = file && storedName(file, file.kind === 'signature' ? 'signature' : 'photo');
    return file && name ? [{ name, file }] : [];
  });
}

/** `local` is the copy on this phone: its files are shown without asking the server. */
export function mapDelivery(
  remote: RemoteDelivery,
  owner: { driverId: string; organizationId: string },
  local: DeliveryConfirmation | null = null,
): DeliveryConfirmation {
  const record = { id: localDeliveryId(remote.id), organizationId: owner.organizationId };
  const onPhone = new Map(local ? deliveryFiles(local).map(({ name, file }) => [name, file]) : []);
  const fileRef = (name: string, kind: AttachmentKind): AttachmentRef =>
    onPhone.get(name) ?? {
      id: `remote-${remote.id}-${name}`,
      kind,
      mimeType: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg',
      sizeBytes: 0,
      createdAt: remote.deliveredAt,
      storage: 'remote',
      path: deliveryFilePath(record, name),
    };
  return {
    ...record,
    tripId: remote.tripId,
    stopId: `${remote.tripId}:destination`,
    driverId: owner.driverId,
    outcome: remote.outcome,
    receiverName: remote.receiverName,
    receiverRole: remote.receiverRole,
    deliveredAt: new Date(remote.deliveredAt).toISOString(),
    notes: remote.notes,
    lines: local?.lines ?? [],
    failureReason: (DELIVERY_FAILURE_REASONS as readonly string[]).includes(remote.failureReason ?? '')
      ? (remote.failureReason as DeliveryFailureReason)
      : null,
    signature: remote.signatureFileName ? fileRef(remote.signatureFileName, 'signature') : null,
    photos: remote.photoFileNames.map((name) => fileRef(name, 'photo')),
    location: local?.location ?? mapLocation(remote.location),
    createdAt: remote.createdAt,
    updatedAt: remote.createdAt,
    version: 1,
  };
}

export function toRemoteDelivery(delivery: DeliveryConfirmation, location: string): RemoteDeliverySubmission | null {
  const id = remoteId(delivery.id, 'dlv');
  if (!id) {
    return null;
  }
  const names = (signature: boolean) =>
    deliveryFiles(delivery)
      .filter(({ file }) => (file.kind === 'signature') === signature)
      .map(({ name }) => name);
  return {
    id,
    tripId: delivery.tripId,
    outcome: delivery.outcome,
    failureReason: delivery.failureReason,
    receiverName: delivery.receiverName,
    receiverRole: delivery.receiverRole,
    notes: delivery.notes,
    location,
    deliveredAt: delivery.deliveredAt,
    signatureFileName: names(true)[0] ?? null,
    photoFileNames: names(false),
  };
}

function mapLocation(text: string): EventLocation {
  return text ? { source: 'manual', description: text } : { source: 'none' };
}

const REPORT_PREFIX: Record<RemoteReportKind, IdPrefix> = { incidents: 'inc', inspections: 'insp' };

export function localIncidentId(remoteId: string): string {
  return `inc-${remoteId}`;
}

export function localInspectionId(remoteId: string): string {
  return `insp-${remoteId}`;
}

/** `{organization}/{incidents|inspections}/{record}/{file}`, as the storage policies expect it. */
export function reportFilePath(
  kind: RemoteReportKind,
  record: { id: string; organizationId: string },
  fileName: string,
): string {
  return `${record.organizationId}/${kind}/${remoteId(record.id, REPORT_PREFIX[kind])}/${fileName}`;
}

/** The photos with the names they have, or will have, on the server. */
export function photoFiles(photos: readonly AttachmentRef[]): { name: string; file: AttachmentRef }[] {
  return photos.flatMap((file) => {
    const name = storedName(file, 'photo');
    return name ? [{ name, file }] : [];
  });
}

/** The photos of a record of the server; those still on this phone are shown from here. */
function mapPhotos(
  kind: RemoteReportKind,
  record: { id: string; organizationId: string },
  names: readonly string[],
  takenAt: string,
  local: readonly AttachmentRef[],
): AttachmentRef[] {
  const onPhone = new Map(photoFiles(local).map(({ name, file }) => [name, file]));
  return names.map(
    (name) =>
      onPhone.get(name) ?? {
        id: `remote-${record.id}-${name}`,
        kind: 'photo',
        mimeType: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg',
        sizeBytes: 0,
        createdAt: takenAt,
        storage: 'remote',
        path: reportFilePath(kind, record, name),
      },
  );
}

const known = <T extends string>(values: readonly T[], value: string, otherwise: T): T =>
  values.find((candidate) => candidate === value) ?? otherwise;

export function mapIncident(
  remote: RemoteIncident,
  owner: { driverId: string; organizationId: string },
  local: Incident | null = null,
): Incident {
  const record = { id: localIncidentId(remote.id), organizationId: owner.organizationId };
  return {
    ...record,
    tripId: remote.tripId,
    vehicleId: remote.vehicleId ?? '',
    driverId: owner.driverId,
    type: known<IncidentType>(INCIDENT_TYPES, remote.type, 'other'),
    severity: known<IncidentSeverity>(INCIDENT_SEVERITIES, remote.severity, 'medium'),
    description: remote.description,
    immediateAction: remote.immediateAction,
    occurredAt: new Date(remote.occurredAt).toISOString(),
    location: local?.location ?? mapLocation(remote.location),
    photos: mapPhotos('incidents', record, remote.photoFileNames, remote.occurredAt, local?.photos ?? []),
    status: remote.status,
    source: remote.source,
    inspectionId: remote.inspectionId && localInspectionId(remote.inspectionId),
    stopsTrip: remote.stopsTrip,
    officeResponse: remote.response,
    assistantUsed: local?.assistantUsed ?? false,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
    version: 1,
  };
}

export function toRemoteIncident(incident: Incident, location: string): RemoteIncidentSubmission | null {
  const id = remoteId(incident.id, 'inc');
  if (!id) {
    return null;
  }
  return {
    id,
    tripId: incident.tripId,
    vehicleId: incident.vehicleId || null,
    type: incident.type,
    severity: incident.severity,
    description: incident.description,
    immediateAction: incident.immediateAction,
    location,
    occurredAt: incident.occurredAt,
    stopsTrip: incident.stopsTrip ?? false,
    inspectionId: incident.inspectionId && remoteId(incident.inspectionId, 'insp'),
    photoFileNames: photoFiles(incident.photos).map(({ name }) => name),
  };
}

export function mapInspection(
  remote: RemoteInspection,
  owner: { driverId: string; organizationId: string },
  local: Inspection | null = null,
): Inspection {
  const record = { id: localInspectionId(remote.id), organizationId: owner.organizationId };
  const localPhotos = local?.items.flatMap((item) => item.photos) ?? [];
  return {
    ...record,
    tripId: remote.tripId,
    vehicleId: remote.vehicleId ?? '',
    trailerId: remote.trailerId,
    driverId: owner.driverId,
    type: remote.type,
    startedAt: new Date(remote.startedAt).toISOString(),
    // Compared as text with the ones recorded on this phone: the latest decides.
    submittedAt: new Date(remote.submittedAt).toISOString(),
    odometerKm: remote.odometerKm,
    items: remote.items.map((item) => ({
      code: item.code,
      category: item.category as InspectionCategory,
      safetyCritical: item.safetyCritical,
      result: item.result,
      notes: item.notes,
      photos: mapPhotos('inspections', record, item.photoFileNames, remote.submittedAt, localPhotos),
    })),
    generalNotes: remote.generalNotes,
    status: 'submitted',
    hasSafetyCriticalFailure: remote.hasSafetyCriticalFailure,
    incidentId: remote.incidentId && localIncidentId(remote.incidentId),
    createdAt: remote.createdAt,
    updatedAt: remote.createdAt,
    version: 1,
  };
}

export function toRemoteInspection(inspection: Inspection): RemoteInspectionSubmission | null {
  const id = remoteId(inspection.id, 'insp');
  const { submittedAt, odometerKm } = inspection;
  if (!id || submittedAt === null || odometerKm === null) {
    return null;
  }
  return {
    id,
    tripId: inspection.tripId,
    vehicleId: inspection.vehicleId || null,
    trailerId: inspection.trailerId,
    type: inspection.type,
    startedAt: inspection.startedAt,
    submittedAt,
    odometerKm,
    items: inspection.items.flatMap((item) =>
      item.result === null
        ? []
        : [
            {
              code: item.code,
              category: item.category,
              safetyCritical: item.safetyCritical,
              result: item.result,
              notes: item.notes,
              photoFileNames: photoFiles(item.photos).map(({ name }) => name),
            },
          ],
    ),
    generalNotes: inspection.generalNotes,
    incidentId: inspection.incidentId && remoteId(inspection.incidentId, 'inc'),
  };
}

export function toRemotePosition(record: TripPositionRecord): RemotePosition | null {
  const id = remoteId(record.id, 'pos');
  if (!id) {
    return null;
  }
  const { position } = record;
  return {
    id,
    tripId: record.tripId,
    latitude: position.latitude,
    longitude: position.longitude,
    accuracyM: position.accuracyMeters,
    speedKmh: position.speedMps === null ? null : position.speedMps * 3.6,
    headingDeg: position.headingDegrees,
    fixedAt: position.fixedAt,
    recordedAt: record.recordedAt,
  };
}

const DOCUMENT_TYPE: Record<string, DocumentType> = {
  driver_licence: 'drivingLicence',
  vehicle_registration: 'vehicleRegistration',
  insurance: 'insurance',
  inspection: 'roadworthiness',
  road_tax: 'roadTax',
  cross_border_permit: 'crossBorderPermit',
  waybill: 'waybill',
  customs_declaration: 'customsDeclaration',
  delivery_note: 'deliveryNote',
  medical_certificate: 'medicalCertificate',
};

const FILE_TYPE: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export function mapDocument(
  remote: RemoteDocument,
  organizationId: string,
  local: DocumentRecord | null,
): DocumentRecord {
  const path = remote.fileName && `${organizationId}/documents/${remote.id}/${remote.fileName}`;
  const file: AttachmentRef | null = path
    ? {
        id: path,
        kind: 'document',
        mimeType: FILE_TYPE[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream',
        sizeBytes: (remote.fileSizeKb ?? 0) * 1024,
        createdAt: remote.updatedAt,
        storage: 'remote',
        path,
      }
    : null;
  // The copy on this phone is good until the office puts another file in its place.
  const sameFile = file?.path === local?.file?.path && file?.sizeBytes === local?.file?.sizeBytes;
  return {
    id: remote.id,
    organizationId,
    type: DOCUMENT_TYPE[remote.type] ?? 'other',
    ownerType: remote.entityType,
    ownerId: remote.entityId,
    ownerLabel: remote.entityLabel,
    title: remote.title,
    reference: remote.reference,
    issuer: remote.issuer,
    issuedOn: remote.issueDate,
    expiresOn: remote.expiryDate,
    updatedAt: remote.updatedAt,
    file,
    localFile: file && sameFile ? (local?.localFile ?? null) : null,
  };
}

const NOTIFICATION_TYPES: readonly string[] = [
  'tripAssigned',
  'tripScheduleChanged',
  'tripUpdated',
  'tripCancelled',
  'tripRemoved',
  'deliveryEvidenceRequired',
  'expenseApproved',
  'expenseRejected',
  'incidentFollowUp',
  'documentExpiring',
  'documentExpired',
] satisfies NotificationType[];

/** `null` for a kind this version of the app has no words for. */
export function mapNotification(
  remote: RemoteNotification,
  owner: { driverId: string; organizationId: string },
  local: AppNotification | null,
): AppNotification | null {
  if (!NOTIFICATION_TYPES.includes(remote.type)) {
    return null;
  }
  const entityId = { expense: localExpenseId, incident: localIncidentId, trip: String, document: String }[
    remote.entityType
  ](remote.entityId);
  return {
    id: remote.id,
    organizationId: owner.organizationId,
    driverId: owner.driverId,
    type: remote.type as NotificationType,
    titleKey: `notifications.types.${remote.type}.title`,
    bodyKey: `notifications.types.${remote.type}.body`,
    params: remote.params,
    createdAt: remote.createdAt,
    // Read here without a connection: the server hears of it later.
    readAt: remote.readAt ?? local?.readAt ?? null,
    priority: remote.priority,
    entity: { type: remote.entityType, id: entityId } satisfies EntityRef,
  };
}
