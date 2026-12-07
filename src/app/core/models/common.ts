/** ISO 8601 timestamp with explicit offset, e.g. `2026-10-25T08:30:00+02:00`. */
export type IsoDateTime = string;

/** ISO 8601 calendar date, e.g. `2027-03-31`. */
export type IsoDate = string;

/** Fields shared by every record that belongs to a tenant organisation. */
export interface TenantOwned {
  organizationId: string;
}

/** Audit fields for records the driver can create or change. */
export interface Audited {
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  /** Monotonic local version used for optimistic concurrency with the backend. */
  version: number;
}
