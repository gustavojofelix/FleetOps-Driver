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
  /** The file itself, to send it; `null` when the bytes are not on this device. */
  abstract read(ref: AttachmentRef): Promise<Blob | null>;
  abstract remove(ref: AttachmentRef): Promise<void>;
  /** Removes every file except those of the given references. */
  abstract keepOnly(refs: readonly AttachmentRef[]): Promise<void>;
}

/** Where files already sent to the backend can be seen. Absent in the demo. */
export abstract class RemoteFiles {
  /** A short-lived address for a stored file, or `null` without a connection. */
  abstract fileUrl(path: string): Promise<string | null>;
  /** The stored file itself, or `null` when it cannot be read now. */
  abstract downloadFile(path: string): Promise<Blob | null>;
}

/** The largest file the backend stores. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

@Injectable()
export class DeviceAttachmentStore extends AttachmentStore {
  private readonly db = inject(LocalDatabase);
  private readonly clock = inject(Clock);
  private readonly remoteFiles = inject(RemoteFiles, { optional: true });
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
    // Not remembered: the address expires. Only images can be shown as a thumbnail.
    return ref.path && ref.mimeType.startsWith('image/') ? (this.remoteFiles?.fileUrl(ref.path) ?? null) : null;
  }

  async read(ref: AttachmentRef): Promise<Blob | null> {
    if (ref.storage === 'filesystem' && ref.path) {
      try {
        const { data } = await Filesystem.readFile({ path: ref.path, directory: Directory.Data });
        return typeof data === 'string' ? base64ToBlob(data, ref.mimeType) : data;
      } catch {
        return null;
      }
    }
    return ref.storage === 'indexeddb' ? ((await this.db.get('attachments', ref.id))?.blob ?? null) : null;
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

  async keepOnly(refs: readonly AttachmentRef[]): Promise<void> {
    const ids = new Set(refs.map((ref) => ref.id));
    for (const [id, url] of this.objectUrls) {
      if (!ids.has(id)) {
        URL.revokeObjectURL(url);
        this.objectUrls.delete(id);
      }
    }
    for (const record of await this.db.getAll('attachments')) {
      if (!ids.has(record.id)) {
        await this.db.delete('attachments', record.id);
      }
    }
    if (Capacitor.isNativePlatform()) {
      const kept = new Set(refs.map((ref) => ref.path));
      const { files } = await Filesystem.readdir({ path: 'evidence', directory: Directory.Data }).catch(() => ({ files: [] }));
      for (const file of files) {
        const path = `evidence/${file.name}`;
        if (!kept.has(path)) {
          await Filesystem.deleteFile({ path, directory: Directory.Data }).catch(() => undefined);
        }
      }
    }
  }

  /** Removes all native evidence files (used by demo reset). IndexedDB blobs are cleared with the database. */
  async clearNativeFiles(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await Filesystem.rmdir({ path: 'evidence', directory: Directory.Data, recursive: true }).catch(() => undefined);
    }
  }
}

export function extensionFor(mimeType: string): string {
  if (mimeType === 'image/png') {
    return 'png';
  }
  if (mimeType === 'image/webp') {
    return 'webp';
  }
  if (mimeType === 'application/pdf') {
    return 'pdf';
  }
  return 'jpg';
}

function base64ToBlob(data: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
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
