import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { AttachmentRef } from '../../../core/models/attachment-ref';
import { PhotoCaptureService } from '../../../core/services/photo-capture.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Icon } from '../icon/icon';

/** Minimum total stroke length (CSS px) before ink counts as a signature, not an accidental tap. */
const MIN_INK_LENGTH = 60;

/**
 * Touch/pen/mouse signature pad. The image is stored as a local PNG file through the
 * attachment store; an empty pad never produces an attachment.
 */
@Component({
  selector: 'app-signature-capture',
  imports: [Icon, TranslatePipe],
  templateUrl: './signature-capture.html',
  styleUrl: './signature-capture.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignatureCapture {
  private readonly attachments = inject(PhotoCaptureService);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly signature = model<AttachmentRef | null>(null);
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);

  protected readonly inkLength = signal(0);
  protected readonly saving = signal(false);
  protected readonly hasInk = () => this.inkLength() >= MIN_INK_LENGTH;

  private context: CanvasRenderingContext2D | null = null;
  private last: { x: number; y: number } | null = null;
  private activePointer: number | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.setupCanvas();
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.setupCanvas()) : null;
      observer?.observe(this.canvasRef().nativeElement);
      destroyRef.onDestroy(() => observer?.disconnect());
    });
  }

  protected onPointerDown(event: PointerEvent): void {
    if (this.signature()) {
      return;
    }
    const canvas = this.canvasRef().nativeElement;
    canvas.setPointerCapture?.(event.pointerId);
    this.activePointer = event.pointerId;
    this.last = this.point(event);
    event.preventDefault();
  }

  protected onPointerMove(event: PointerEvent): void {
    if (this.activePointer !== event.pointerId || !this.last || !this.context) {
      return;
    }
    const next = this.point(event);
    this.context.beginPath();
    this.context.moveTo(this.last.x, this.last.y);
    this.context.lineTo(next.x, next.y);
    this.context.stroke();
    this.inkLength.update((length) => length + Math.hypot(next.x - this.last!.x, next.y - this.last!.y));
    this.last = next;
    event.preventDefault();
  }

  protected onPointerUp(event: PointerEvent): void {
    if (this.activePointer === event.pointerId) {
      this.activePointer = null;
      this.last = null;
    }
  }

  protected clear(): void {
    this.signature.set(null);
    this.inkLength.set(0);
    this.setupCanvas();
  }

  protected async accept(): Promise<void> {
    if (!this.hasInk()) {
      return;
    }
    this.saving.set(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => this.canvasRef().nativeElement.toBlob(resolve, 'image/png'));
      if (blob) {
        this.signature.set(await this.attachments.storeBlob(blob, 'signature'));
      }
    } finally {
      this.saving.set(false);
    }
  }

  private setupCanvas(): void {
    const canvas = this.canvasRef().nativeElement;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    if (width === 0) {
      return;
    }
    // Resizing clears the bitmap, so only reset while nothing has been drawn.
    if (this.inkLength() > 0 && canvas.width === Math.round(width * ratio)) {
      return;
    }
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    context.scale(ratio, ratio);
    // White background + dark ink so the evidence is legible regardless of app theme.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = '#0b1a33';
    context.lineWidth = 2.4;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    this.context = context;
    this.inkLength.set(0);
  }

  private point(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
}
