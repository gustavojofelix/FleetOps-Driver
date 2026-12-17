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
  | 'complete';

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
export abstract class DriverBackend {
  /** Resolves to whether the driver must choose a new PIN. */
  abstract signIn(email: string, pin: string): Promise<{ mustChangePin: boolean }>;
  abstract signOut(): Promise<void>;
  /** Whether a login is kept on this device (it may still need a connection to be renewed). */
  abstract hasLogin(): Promise<boolean>;
  abstract changePin(pin: string): Promise<void>;
  abstract profile(): Promise<RemoteProfile>;
  abstract trips(): Promise<RemoteTrip[]>;
  abstract applyOperation(operation: RemoteOperation): Promise<RemoteOperationAnswer>;
}
