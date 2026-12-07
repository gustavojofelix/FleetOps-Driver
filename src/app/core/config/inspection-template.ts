import { InspectionItemDefinition } from '../models/inspection-item';

/**
 * Default pre-trip checklist. Designed to become organisation-configurable
 * (served by the backend); item labels are translated by `inspection.items.<code>`.
 */
export const DEFAULT_INSPECTION_TEMPLATE: readonly InspectionItemDefinition[] = [
  { code: 'tyres', category: 'tyres', safetyCritical: true, appliesToTrailer: false },
  { code: 'trailerTyres', category: 'tyres', safetyCritical: true, appliesToTrailer: true },
  { code: 'brakes', category: 'brakes', safetyCritical: true, appliesToTrailer: false },
  { code: 'airLines', category: 'brakes', safetyCritical: true, appliesToTrailer: true },
  { code: 'headlights', category: 'lights', safetyCritical: true, appliesToTrailer: false },
  { code: 'indicators', category: 'lights', safetyCritical: false, appliesToTrailer: false },
  { code: 'mirrors', category: 'cab', safetyCritical: false, appliesToTrailer: false },
  { code: 'windscreen', category: 'cab', safetyCritical: false, appliesToTrailer: false },
  { code: 'oilFluids', category: 'engine', safetyCritical: false, appliesToTrailer: false },
  { code: 'leaks', category: 'engine', safetyCritical: false, appliesToTrailer: false },
  { code: 'coupling', category: 'coupling', safetyCritical: true, appliesToTrailer: true },
  { code: 'cargoSecured', category: 'coupling', safetyCritical: true, appliesToTrailer: true },
  { code: 'safetyEquipment', category: 'safety', safetyCritical: false, appliesToTrailer: false },
  { code: 'vehicleDocuments', category: 'documents', safetyCritical: false, appliesToTrailer: false },
];
