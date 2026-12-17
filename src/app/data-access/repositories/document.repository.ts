import { AttachmentRef } from '../../core/models/attachment-ref';
import { DocumentRecord } from '../../core/models/document-record';

/** Documents relevant to the driver: their own, their organisation's vehicles/trailers, and their trips. */
export abstract class DocumentRepository {
  abstract listRelevant(): Promise<DocumentRecord[]>;
  /** The document's file on this device, brought here if needed; `null` when that is not possible now. */
  abstract fileOf(documentId: string): Promise<AttachmentRef | null>;
}
