import { RemoteFiles } from '../../core/storage/attachment-store';

/** What `driver_profile()` and `driver_trips()` of the FleetOps MZ backend answer. */
export interface RemoteVehicle {
  id: string;
  plateNumber: string;
  fleetNumber: string | null;
  make: string | null;
  model: string | null;
  type: string | null;
  fuelType: string | null;
  odometerKm: number | null;
  tankCapacityL: number | null;
}

export interface RemoteTrailer {
  id: string;
  plateNumber: string;
  fleetNumber: string | null;
  type: string | null;
  capacityTonnes: number | null;
}

export interface RemoteDriver {
  id: string;
  organizationId: string;
  employeeNumber: string | null;
  firstName: string;
  lastName: string | null;
  phone: string | null;
  licenceNumber: string | null;
  licenceCategory: string | null;
  licenceExpiry: string | null;
  crossBorderAuthorized: boolean;
  status: string;
  assignedVehicleId: string | null;
}

export interface RemoteOrganization {
  id: string;
  displayName: string;
  phone: string | null;
  timeZone: string | null;
  reportingCurrency: string | null;
  defaultLanguage: string | null;
}

export interface RemoteProfile {
  driver: RemoteDriver;
  organization: RemoteOrganization | null;
  vehicle: RemoteVehicle | null;
  trailer: RemoteTrailer | null;
}

export interface RemoteLocation {
  city: string;
  country: string;
  site: string;
}

export interface RemoteCargo {
  type?: string | null;
  description?: string | null;
  weightTonnes?: number | null;
  containerRef?: string | null;
  sealNumber?: string | null;
}

/** Trip status as dispatch keeps it in the web application. */
export type RemoteTripStatus =
  'planned' | 'preparing' | 'in_transit' | 'delayed' | 'delivered' | 'completed' | 'cancelled';

/** The steps a driver records in between; dispatch's status stays planned, preparing or in transit. */
export type RemoteDriverStep = 'accepted' | 'ready_to_depart' | 'arrived';

export interface RemoteTrip {
  id: string;
  reference: string;
  status: RemoteTripStatus;
  customerName: string;
  customerReference: string | null;
  origin: RemoteLocation;
  destination: RemoteLocation;
  /** Places the route passes through, in order; usually starts and ends with the two cities. */
  waypoints: string[];
  crossBorder: boolean;
  borderPost: string | null;
  plannedDistanceKm: number | null;
  actualDistanceKm: number | null;
  cargo: RemoteCargo | null;
  plannedDeparture: string;
  plannedArrival: string;
  actualDeparture: string | null;
  actualArrival: string | null;
  driverStep: RemoteDriverStep | null;
  driverStepAt: string | null;
  /** What holds the trip back, as the driver recorded it. */
  block?: 'inspection' | 'incident' | null;
  blockedAt?: string | null;
  /** The company asks for a passed inspection before each departure. */
  inspectionRequired?: boolean;
  /** The driver reported not being able to take the trip; it waits for dispatch. */
  declineReason: string | null;
  declinedAt: string | null;
  endOdometerKm: number | null;
  delayReason: string | null;
  notes: string | null;
  vehicle: RemoteVehicle;
  trailer: RemoteTrailer | null;
  updatedAt: string;
}

export type RemoteTripAction =
  | 'accept'
  | 'decline'
  | 'ready'
  | 'depart'
  | 'delay'
  | 'resume'
  | 'arrive'
  | 'deliver'
  | 'complete'
  | 'inspection_failed'
  | 'incident';

/** One step of a trip, as `driver_apply_operation()` takes it. */
export interface RemoteOperation {
  /** Recognises an operation sent twice. */
  id: string;
  tripId: string;
  action: RemoteTripAction;
  occurredAt: string;
  note?: string;
  location?: string;
  endOdometerKm?: number;
}

export interface RemoteOperationAnswer {
  result: 'accepted' | 'duplicate' | 'conflict' | 'rejected' | 'retryable';
  code?: string;
}

/** An expense or fuel record of the driver, as `driver_expenses()` answers it. */
export interface RemoteExpense {
  id: string;
  reference: string;
  /** The app's categories; the office may have chosen one the app does not have. */
  category: string;
  amount: number;
  currency: string;
  paidAt: string;
  supplier: string;
  description: string;
  odometerKm: number | null;
  tripId: string | null;
  vehicleId: string | null;
  /** Fuel is not approved: it is `recorded` at once. */
  status: 'pending' | 'approved' | 'rejected' | 'recorded';
  rejectionReason?: string | null;
  reviewedAt?: string | null;
  submittedAt: string;
  receiptFileName: string | null;
  /** Fuel only. */
  litres?: number;
  pricePerLitre?: number;
  fullTank?: boolean;
  station?: string;
  createdAt: string;
  updatedAt: string;
}

/** What `driver_submit_expense()` takes: a new expense, or the correction of one. */
export interface RemoteExpenseSubmission {
  /** Recognises a submission sent twice. */
  operationId: string;
  id: string;
  category: string;
  amount: number;
  currency: string;
  paidAt: string;
  submittedAt: string | null;
  supplier: string;
  description: string;
  tripId: string | null;
  vehicleId: string | null;
  odometerKm: number | null;
  /** The receipt it should have. One not stored yet is uploaded after the record. */
  receiptFileName: string | null;
  litres?: number;
  pricePerLitre?: number;
  fullTank?: boolean;
  station?: string;
}

export interface RemoteExpenseAnswer extends RemoteOperationAnswer {
  /** The receipt the office already has. */
  receiptFileName?: string | null;
}

/** A delivery of the driver, as `driver_deliveries()` answers it. */
export interface RemoteDelivery {
  id: string;
  tripId: string;
  outcome: 'full' | 'partial' | 'failed';
  failureReason: string | null;
  receiverName: string;
  receiverRole: string;
  notes: string;
  location: string;
  deliveredAt: string;
  signatureFileName: string | null;
  photoFileNames: string[];
  /** The files the office already has. */
  receivedFiles: string[];
  createdAt: string;
}

/** What `driver_submit_delivery()` takes. It names the files that will follow; the id recognises a repeat. */
export type RemoteDeliverySubmission = Omit<RemoteDelivery, 'receivedFiles' | 'createdAt'>;

/** An incident the driver reported, as `driver_incidents()` answers it. */
export interface RemoteIncident {
  id: string;
  reference: string;
  tripId: string | null;
  vehicleId: string | null;
  type: string;
  severity: string;
  description: string;
  immediateAction: string;
  location: string;
  occurredAt: string;
  stopsTrip: boolean;
  source: 'driver' | 'inspection';
  inspectionId: string | null;
  photoFileNames: string[];
  receivedFiles: string[];
  status: 'open' | 'acknowledged' | 'resolved';
  /** What the office answered. */
  response: string;
  createdAt: string;
  updatedAt: string;
}

/** What `driver_submit_incident()` takes. */
export type RemoteIncidentSubmission = Omit<
  RemoteIncident,
  'reference' | 'source' | 'receivedFiles' | 'status' | 'response' | 'createdAt' | 'updatedAt'
>;

export interface RemoteInspectionItem {
  code: string;
  category: string;
  safetyCritical: boolean;
  result: 'pass' | 'fail' | 'na';
  notes: string;
  photoFileNames: string[];
}

/** An inspection the driver submitted, as `driver_inspections()` answers it. */
export interface RemoteInspection {
  id: string;
  tripId: string | null;
  vehicleId: string | null;
  trailerId: string | null;
  type: 'preTrip' | 'postTrip';
  startedAt: string;
  submittedAt: string;
  odometerKm: number;
  items: RemoteInspectionItem[];
  generalNotes: string;
  hasSafetyCriticalFailure: boolean;
  incidentId: string | null;
  receivedFiles: string[];
  createdAt: string;
}

/** What `driver_submit_inspection()` takes. */
export type RemoteInspectionSubmission = Omit<
  RemoteInspection,
  'hasSafetyCriticalFailure' | 'receivedFiles' | 'createdAt'
>;

/** A position shared on the road, as `driver_submit_position()` takes it. */
export interface RemotePosition {
  id: string;
  tripId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  speedKmh: number | null;
  headingDeg: number | null;
  /** When the GPS gave it. */
  fixedAt: string;
  /** When the app noted it: this decides whether it was on the road. */
  recordedAt: string;
}

/** The records with photos besides the delivery; also the folder of those photos. */
export type RemoteReportKind = 'incidents' | 'inspections';

/** The answer to a record whose files follow it. */
export interface RemoteRecordAnswer extends RemoteOperationAnswer {
  receivedFiles?: string[];
}

/** A document of the driver, of the truck or trailer they use, or of one of their trips. */
export interface RemoteDocument {
  id: string;
  reference: string;
  type: string;
  title: string;
  entityType: 'driver' | 'vehicle' | 'trailer' | 'trip';
  entityId: string;
  entityLabel: string | null;
  issuer: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  fileName: string | null;
  fileSizeKb: number | null;
  updatedAt: string;
}

/** Something the office did that the driver should know. */
export interface RemoteNotification {
  id: string;
  type: string;
  params: Record<string, string>;
  priority: 'low' | 'normal' | 'high';
  entityType: 'trip' | 'expense' | 'incident' | 'document';
  entityId: string;
  createdAt: string;
  readAt: string | null;
}

export type BackendFailure =
  /** No connection, a timeout, or the server is failing: what is on the device stays in use. */
  | 'unavailable'
  /** The login is not (or no longer) a driver with access to the app. */
  | 'noDriverAccess'
  /** The login on this device is no longer good: the driver signs in again. */
  | 'loginExpired'
  | 'invalidCredentials'
  | 'samePin'
  | 'rejected';

export class BackendError extends Error {
  constructor(readonly failure: BackendFailure) {
    super(failure);
    this.name = 'BackendError';
  }
}

/**
 * The few things the Driver app asks of the backend. Failures are raised as `BackendError`.
 * Kept narrow so the repositories can be tested without a network.
 */
export abstract class DriverBackend extends RemoteFiles {
  /** Resolves to whether the driver must choose a new PIN. */
  abstract signIn(email: string, pin: string): Promise<{ mustChangePin: boolean }>;
  abstract signOut(): Promise<void>;
  /** Whether a login is kept on this device (it may still need a connection to be renewed). */
  abstract hasLogin(): Promise<boolean>;
  abstract changePin(pin: string): Promise<void>;
  abstract profile(): Promise<RemoteProfile>;
  abstract trips(): Promise<RemoteTrip[]>;
  abstract applyOperation(operation: RemoteOperation): Promise<RemoteOperationAnswer>;
  abstract expenses(): Promise<RemoteExpense[]>;
  abstract submitExpense(expense: RemoteExpenseSubmission): Promise<RemoteExpenseAnswer>;
  abstract deliveries(): Promise<RemoteDelivery[]>;
  abstract submitDelivery(delivery: RemoteDeliverySubmission): Promise<RemoteRecordAnswer>;
  /** Tells the office that files of a delivery have arrived. */
  abstract confirmDeliveryFiles(deliveryId: string): Promise<RemoteRecordAnswer>;
  abstract incidents(): Promise<RemoteIncident[]>;
  abstract submitIncident(incident: RemoteIncidentSubmission): Promise<RemoteRecordAnswer>;
  abstract inspections(): Promise<RemoteInspection[]>;
  abstract submitInspection(inspection: RemoteInspectionSubmission): Promise<RemoteRecordAnswer>;
  /** Tells the office that photos of an incident or an inspection have arrived. */
  abstract confirmReportFiles(kind: RemoteReportKind, id: string): Promise<RemoteRecordAnswer>;
  abstract submitPosition(position: RemotePosition): Promise<RemoteOperationAnswer>;
  abstract documents(): Promise<RemoteDocument[]>;
  abstract notifications(): Promise<RemoteNotification[]>;
  abstract markNotificationsRead(ids: readonly string[]): Promise<void>;
  abstract registerDevice(token: string, language: 'pt' | 'en'): Promise<void>;
  abstract unregisterDevice(token: string): Promise<void>;
  /** Stores a file. One already stored under the same name counts as done. */
  abstract uploadFile(path: string, file: Blob): Promise<void>;
  /** Tells the office the receipt of an expense has arrived. */
  abstract confirmReceipt(expenseId: string, fileName: string): Promise<RemoteOperationAnswer>;
}
