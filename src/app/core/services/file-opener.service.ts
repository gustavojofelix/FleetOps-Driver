import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { FileViewer } from '@capacitor/file-viewer';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { AttachmentRef } from '../models/attachment-ref';
import { AttachmentStore } from '../storage/attachment-store';

/** Shows a file kept on this device: in the phone's own viewer, or in a tab of the browser. */
@Injectable({ providedIn: 'root' })
export class FileOpener {
  private readonly attachments = inject(AttachmentStore);
  private readonly document = inject(DOCUMENT);

  /** Resolves to `false` when nothing on this device can show it. */
  async open(file: AttachmentRef): Promise<boolean> {
    try {
      if (Capacitor.isNativePlatform() && file.path) {
        const { uri } = await Filesystem.getUri({ path: file.path, directory: Directory.Data });
        await FileViewer.openDocumentFromLocalPath({ path: uri });
        return true;
      }
      const url = await this.attachments.resolveUrl(file);
      if (!url) {
        return false;
      }
      const link = this.document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.click();
      return true;
    } catch {
      return false;
    }
  }
}
