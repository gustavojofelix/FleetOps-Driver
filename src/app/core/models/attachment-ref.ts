import { IsoDateTime } from './common';

export type AttachmentKind = 'photo' | 'receipt' | 'signature' | 'document';

/**
 * Reference to a binary file stored on the device. Records hold this small
 * reference, never the file contents (no base64 inside JSON records).
 */
export interface AttachmentRef {
  id: string;
  kind: AttachmentKind;
  mimeType: string;
  sizeBytes: number;
  createdAt: IsoDateTime;
  /** Where the bytes live on this device. */
  storage: 'indexeddb' | 'filesystem' | 'remote';
  /** Filesystem path (native only). */
  path: string | null;
}
