export type EntityType =
  | 'trip'
  | 'tripEvent'
  | 'inspection'
  | 'expense'
  | 'delivery'
  | 'incident'
  | 'document'
  | 'position';

export interface EntityRef {
  type: EntityType;
  id: string;
}
