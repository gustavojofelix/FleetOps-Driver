import { computed, inject, Injectable, signal } from '@angular/core';
import { DocumentRepository } from '../../data-access/repositories/document.repository';
import { APP_CONFIG } from '../config/app-config';
import { LocaleFormatService } from '../i18n/locale-format.service';
import { DocumentRecord, DocumentStatus } from '../models/document-record';
import { Trip } from '../models/trip';
import { Clock } from '../services/clock';
import { FileOpener } from '../services/file-opener.service';
import { daysUntil, documentStatus } from './document-status';

export interface DocumentView {
  record: DocumentRecord;
  status: DocumentStatus;
  daysToExpiry: number | null;
}

const STATUS_ORDER: Record<DocumentStatus, number> = { expired: 0, expiringSoon: 1, unknown: 2, valid: 3 };

export interface TripDocumentCheck {
  type: DocumentRecord['type'];
  document: DocumentView | null;
}

/** `notHere`: not on this phone yet, and there is no connection to fetch it. */
export type OpenDocumentResult = 'opened' | 'notHere' | 'noViewer';

@Injectable({ providedIn: 'root' })
export class DocumentService {
  private readonly repository = inject(DocumentRepository);
  private readonly clock = inject(Clock);
  private readonly opener = inject(FileOpener);
  private readonly format = inject(LocaleFormatService);
  private readonly warningDays = inject(APP_CONFIG).documentExpiryWarningDays;

  readonly documents = signal<DocumentRecord[]>([]);
  readonly loaded = signal(false);

  readonly views = computed<DocumentView[]>(() => {
    const today = this.format.dayKey(this.clock.now());
    return this.documents()
      .map((record) => ({
        record,
        status: documentStatus(record, today, this.warningDays),
        daysToExpiry: record.expiresOn ? daysUntil(record.expiresOn, today) : null,
      }))
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.daysToExpiry ?? 9999) - (b.daysToExpiry ?? 9999));
  });

  readonly alerts = computed(() => this.views().filter((view) => view.status === 'expired' || view.status === 'expiringSoon'));

  async load(): Promise<void> {
    this.documents.set(await this.repository.listRelevant());
    this.loaded.set(true);
  }

  /** Shows the file of a document. It stays on the phone, so the next time needs no connection. */
  async open(document: DocumentRecord): Promise<OpenDocumentResult> {
    const file = await this.repository.fileOf(document.id);
    if (!file) {
      return 'notHere';
    }
    this.documents.update((list) => list.map((d) => (d.id === document.id ? { ...d, localFile: file } : d)));
    return (await this.opener.open(file)) ? 'opened' : 'noViewer';
  }

  /**
   * What to have at hand on a trip: its own documents, and those of the truck and trailer that
   * need attention.
   */
  forTrip(trip: Trip): DocumentView[] {
    return this.views().filter(
      ({ record, status }) =>
        record.ownerId === trip.id ||
        ((record.ownerId === trip.vehicleId || record.ownerId === trip.trailerId) && (status === 'expired' || status === 'expiringSoon')),
    );
  }

  /**
   * Required documents for a trip, matched to the driver's, vehicle's, trailer's or trip's records.
   * A missing match means "not on file in the app" — not necessarily missing in the cab.
   */
  checkForTrip(trip: Trip): TripDocumentCheck[] {
    const owners = new Set([trip.driverId, trip.vehicleId, trip.trailerId, trip.id].filter(Boolean));
    return trip.requiredDocumentTypes.map((type) => {
      const candidates = this.views().filter((view) => view.record.type === type && owners.has(view.record.ownerId));
      return { type, document: candidates.sort((a, b) => STATUS_ORDER[b.status] - STATUS_ORDER[a.status])[0] ?? null };
    });
  }
}
