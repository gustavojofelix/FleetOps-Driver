import { DocumentRecord } from '../../core/models/document-record';

/** Documents relevant to the driver: their own, their organisation's vehicles/trailers, and their trips. */
export abstract class DocumentRepository {
  abstract listRelevant(): Promise<DocumentRecord[]>;
}
