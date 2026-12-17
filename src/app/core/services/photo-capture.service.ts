import { inject, Injectable } from '@angular/core';
import { Camera, CameraErrorCode, EncodingType } from '@capacitor/camera';
import { AttachmentKind, AttachmentRef } from '../models/attachment-ref';
import { AttachmentStore, MAX_FILE_BYTES } from '../storage/attachment-store';

export type CaptureFailure = 'cancelled' | 'permissionDenied' | 'unavailable' | 'tooLarge' | 'failed';

export type CaptureResult = { ok: true; attachment: AttachmentRef } | { ok: false; reason: CaptureFailure };

/**
 * Takes a photo with the device camera (native) or a file picker (web) and stores it
 * locally through `AttachmentStore`. Images are downscaled to keep evidence small.
 */
@Injectable({ providedIn: 'root' })
export class PhotoCaptureService {
  private readonly attachments = inject(AttachmentStore);

  async capture(kind: AttachmentKind): Promise<CaptureResult> {
    try {
      const media = await Camera.takePhoto({
        quality: 70,
        targetWidth: 1600,
        targetHeight: 1600,
        correctOrientation: true,
        encodingType: EncodingType.JPEG,
        saveToGallery: false,
        webUseInput: true,
      });
      if (!media.webPath) {
        return { ok: false, reason: 'failed' };
      }
      const blob = await (await fetch(media.webPath)).blob();
      if (blob.size > MAX_FILE_BYTES) {
        return { ok: false, reason: 'tooLarge' };
      }
      const attachment = await this.attachments.save(blob, kind);
      return { ok: true, attachment };
    } catch (error) {
      return { ok: false, reason: mapCameraError(error) };
    }
  }

  async storeBlob(blob: Blob, kind: AttachmentKind): Promise<AttachmentRef> {
    return this.attachments.save(blob, kind);
  }
}

function mapCameraError(error: unknown): CaptureFailure {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (code === CameraErrorCode.TakePhotoCancelled || message.includes('cancel')) {
    return 'cancelled';
  }
  if (code === CameraErrorCode.CameraPermissionDenied || message.includes('denied') || message.includes('permission')) {
    return 'permissionDenied';
  }
  if (code === CameraErrorCode.NoCameraAvailable || message.includes('not available') || message.includes('not implemented')) {
    return 'unavailable';
  }
  return 'failed';
}
