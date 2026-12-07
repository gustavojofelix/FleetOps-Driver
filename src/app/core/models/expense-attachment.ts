import { AttachmentRef } from './attachment-ref';

/** A receipt image attached to an expense. */
export interface ExpenseAttachment extends AttachmentRef {
  kind: 'receipt';
}
