import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { AttachmentRef } from '../../core/models/attachment-ref';
import { DocumentRecord } from '../../core/models/document-record';
import { LocalDatabase } from '../../core/storage/local-database';
import { DocumentRepository } from '../repositories/document.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockDocumentRepository extends DocumentRepository {
  private readonly db = inject(LocalDatabase);
  private readonly sessions = inject(SessionStore);
  private readonly documents = new ScopedCollection(this.db, this.sessions, 'documents', () => true);
  private readonly trips = new ScopedCollection(this.db, this.sessions, 'trips', (t, s) => t.driverId === s.driverId);

  async listRelevant(): Promise<DocumentRecord[]> {
    const session = this.sessions.require();
    const [documents, trips] = await Promise.all([this.documents.list(), this.trips.list()]);
    const myTripIds = new Set(trips.map((trip) => trip.id));
    // Other drivers' personal documents stay private even inside the same organisation.
    return documents.filter((document) => {
      switch (document.ownerType) {
        case 'driver':
          return document.ownerId === session.driverId;
        case 'trip':
          return myTripIds.has(document.ownerId);
        default:
          return true;
      }
    });
  }

  /** The demo has the dates of documents, not the documents. */
  async fileOf(): Promise<AttachmentRef | null> {
    return null;
  }
}
