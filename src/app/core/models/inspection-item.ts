import { AttachmentRef } from './attachment-ref';

export type InspectionResult = 'pass' | 'fail' | 'na';

export type InspectionCategory = 'tyres' | 'brakes' | 'lights' | 'cab' | 'engine' | 'coupling' | 'safety' | 'documents';

/** A configurable checklist definition. */
export interface InspectionItemDefinition {
  code: string;
  category: InspectionCategory;
  safetyCritical: boolean;
  appliesToTrailer: boolean;
}

export interface InspectionItem {
  code: string;
  category: InspectionCategory;
  safetyCritical: boolean;
  result: InspectionResult | null;
  notes: string;
  photos: AttachmentRef[];
}
