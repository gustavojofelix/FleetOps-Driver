import { inject, Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { newId } from '../../shared/utils/id';
import { AttachmentKind, AttachmentRef } from '../models/attachment-ref';
import { Clock } from '../services/clock';
import { LocalDatabase } from './local-database';

/**
 * Stores photo, receipt and signature files on the device and returns small references.
 * Native: app-private filesystem (Directory.Data). Web: IndexedDB blobs.
 */
export abstract class AttachmentStore {
  abstract save(blob: Blob, kind: AttachmentKind): Promise<AttachmentRef>;
  /** Returns a displayable URL, or `null` when the bytes are not on this device. */
  abstract resolveUrl(ref: AttachmentRef): Promise<string | null>;
  abstract remove(ref: AttachmentRef): Promise<void>;
}

@Injectable()
export class DeviceAttachmentStore extends AttachmentStore {
  private readonly db = inject(LocalDatabase);
  private readonly clock = inject(Clock);
  private readonly objectUrls = new Map<string, string>();

  async save(blob: Blob, kind: AttachmentKind): Promise<AttachmentRef> {
    const id = newId('att');
    const mimeType = blob.type || 'application/octet-stream';
    const base = { id, kind, mimeType, sizeBytes: blob.size, createdAt: this.clock.nowIso() };

    if (Capacitor.isNativePlatform()) {
      const path = `evidence/${id}.${extensionFor(mimeType)}`;
      // Base64 is only the transport format of the Filesystem bridge; records keep the path.
      await Filesystem.writeFile({ path, data: await blobToBase64(blob), directory: Directory.Data, recursive: true });
      return { ...base, storage: 'filesystem', path };
    }

    await this.db.put('attachments', { id, blob, mimeType });
    return { ...base, storage: 'indexeddb', path: null };
  }

  async resolveUrl(ref: AttachmentRef): Promise<string | null> {
    const cached = this.objectUrls.get(ref.id);
    if (cached) {
      return cached;
    }
    if (ref.storage === 'filesystem' && ref.path) {
      try {
        const { uri } = await Filesystem.getUri({ path: ref.path, directory: Directory.Data });
        return Capacitor.convertFileSrc(uri);
      } catch {
        return null;
      }
    }
    if (ref.storage === 'indexeddb') {
      const record = await this.db.get('attachments', ref.id);
      if (!record) {
        return null;
      }
      const url = URL.createObjectURL(record.blob);
      this.objectUrls.set(ref.id, url);
      return url;
    }
    return null;
  }

  async remove(ref: AttachmentRef): Promise<void> {
    const url = this.objectUrls.get(ref.id);
    if (url) {
      URL.revokeObjectURL(url);
      this.objectUrls.delete(ref.id);
    }
    if (ref.storage === 'filesystem' && ref.path) {
      await Filesystem.deleteFile({ path: ref.path, directory: Directory.Data }).catch(() => undefined);
    } else if (ref.storage === 'indexeddb') {
      await this.db.delete('attachments', ref.id);
    }
  }

  /** Removes all native evidence files (used by demo reset). IndexedDB blobs are cleared with the database. */
  async clearNativeFiles(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await Filesystem.rmdir({ path: 'evidence', directory: Directory.Data, recursive: true }).catch(() => undefined);
    }
  }
}

function extensionFor(mimeType: string): string {
  if (mimeType === 'image/png') {
    return 'png';
  }
  if (mimeType === 'image/webp') {
    return 'webp';
  }
  return 'jpg';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}
