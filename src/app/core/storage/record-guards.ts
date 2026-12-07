import { StoreName, StoreRecordMap } from './store-schema';

type FieldType = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'string|null' | 'number|null' | 'object|null';

/**
 * Minimal structural validation for records read from local storage or fixtures.
 * Malformed records are skipped instead of crashing screens.
 */
const REQUIRED_FIELDS: Partial<Record<StoreName, Record<string, FieldType>>> = {
  organizations: { id: 'string', name: 'string', dispatch: 'object' },
  drivers: { id: 'string', organizationId: 'string', fullName: 'string', licence: 'object' },
  vehicles: { id: 'string', organizationId: 'string', registration: 'string' },
  trailers: { id: 'string', organizationId: 'string', registration: 'string' },
  trips: {
    id: 'string',
    organizationId: 'string',
    driverId: 'string',
    vehicleId: 'string',
    reference: 'string',
    status: 'string',
    stops: 'array',
    cargo: 'object',
    version: 'number',
  },
  tripEvents: { id: 'string', organizationId: 'string', tripId: 'string', type: 'string', occurredAt: 'string' },
  inspections: { id: 'string', organizationId: 'string', driverId: 'string', items: 'array', version: 'number' },
  expenses: {
    id: 'string',
    organizationId: 'string',
    driverId: 'string',
    category: 'string',
    amount: 'object',
    status: 'string',
    version: 'number',
  },
  deliveries: { id: 'string', organizationId: 'string', tripId: 'string', outcome: 'string', lines: 'array' },
  incidents: { id: 'string', organizationId: 'string', driverId: 'string', type: 'string', severity: 'string' },
  documents: { id: 'string', organizationId: 'string', type: 'string', ownerType: 'string', ownerId: 'string' },
  notifications: { id: 'string', organizationId: 'string', driverId: 'string', titleKey: 'string' },
  positions: { id: 'string', organizationId: 'string', tripId: 'string', position: 'object' },
  syncQueue: { id: 'string', entityType: 'string', entityId: 'string', status: 'string' },
};

function matches(value: unknown, type: FieldType): boolean {
  switch (type) {
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'string|null':
      return value === null || typeof value === 'string';
    case 'number|null':
      return value === null || typeof value === 'number';
    case 'object|null':
      return value === null || (typeof value === 'object' && !Array.isArray(value));
    default:
      return typeof value === type;
  }
}

export function isValidRecord<S extends StoreName>(store: S, value: unknown): value is StoreRecordMap[S] {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const fields = REQUIRED_FIELDS[store];
  if (!fields) {
    return true;
  }
  const record = value as Record<string, unknown>;
  return Object.entries(fields).every(([field, type]) => matches(record[field], type));
}

/** Splits records into valid and malformed. Only counts are reported — never record contents. */
export function partitionValid<S extends StoreName>(
  store: S,
  values: readonly unknown[],
): { valid: StoreRecordMap[S][]; malformed: number } {
  const valid: StoreRecordMap[S][] = [];
  let malformed = 0;
  for (const value of values) {
    if (isValidRecord(store, value)) {
      valid.push(value);
    } else {
      malformed++;
    }
  }
  return { valid, malformed };
}
