import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { APP_CONFIG } from '../../../../core/config/app-config';
import { isReceived } from '../../../../core/domain/delivery.service';
import { evaluateTransition, TransitionBlockReason, TransitionContext, TripAction } from '../../../../core/domain/trip-state-machine';
import { StopAction, TripWorkflowService } from '../../../../core/domain/trip-workflow.service';
import { TranslationKey } from '../../../../core/i18n/translation-key';
import { DECLINE_REASON_CODES, Trip } from '../../../../core/models/trip';
import { TripStop } from '../../../../core/models/trip-stop';
import { DialogService } from '../../../../core/services/dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { Icon } from '../../../../shared/components/icon/icon';
import { PrimaryActionButton } from '../../../../shared/components/primary-action-button/primary-action-button';
import { AppIconName } from '../../../../shared/icons';
import { AppNumberPipe } from '../../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { DomainRuleError } from '../../../../shared/utils/errors';

interface PanelAction {
  id: string;
  labelKey: TranslationKey;
  icon: AppIconName;
  tone: 'primary' | 'success' | 'danger' | 'secondary';
  run: () => Promise<void>;
  /** When blocked, the first reason is shown so the driver knows what to do next. */
  blockedBy: TransitionBlockReason | null;
}

/**
 * Context-aware actions for a trip. Every status change is evaluated by the trip
 * state machine; disabled actions explain why they are blocked.
 */
@Component({
  selector: 'app-trip-action-panel',
  imports: [FormsModule, Icon, PrimaryActionButton, TranslatePipe, AppNumberPipe],
  templateUrl: './trip-action-panel.html',
  styleUrl: './trip-action-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TripActionPanel {
  private readonly workflow = inject(TripWorkflowService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  protected readonly config = inject(APP_CONFIG);

  readonly trip = input.required<Trip>();
  readonly context = input.required<TransitionContext>();
  readonly changed = output<void>();

  protected readonly busy = signal<string | null>(null);
  protected readonly endOdometer = signal<number | null>(null);
  protected readonly overrideSupervisor = signal('');
  protected readonly overrideReason = signal('');
  protected readonly overrideAttested = signal(false);

  /** The next intermediate stop the driver can act on while on the road. */
  protected readonly nextStop = computed<TripStop | null>(() => {
    const trip = this.trip();
    if (!this.config.features.stopProgress || (trip.status !== 'inTransit' && trip.status !== 'delayed')) {
      return null;
    }
    return trip.stops.slice(1, -1).find((stop) => stop.status === 'pending' || stop.status === 'arrived') ?? null;
  });

  protected readonly failedDelivery = computed(() => this.trip().status === 'arrived' && this.context().latestDelivery?.outcome === 'failed');
  protected readonly showOverride = computed(
    () =>
      this.config.allowDemoInspectionOverride &&
      this.trip().status === 'inspectionRequired' &&
      this.context().unresolvedSafetyFailure &&
      !this.trip().inspectionOverride,
  );
  protected readonly canSubmitOverride = computed(
    () => this.overrideSupervisor().trim().length >= 2 && this.overrideReason().trim().length >= 10 && this.overrideAttested(),
  );

  protected readonly actions = computed<PanelAction[]>(() => {
    const trip = this.trip();
    const ctx = this.context();
    const blocked = (action: TripAction, endOdometerKm: number | null = null) => {
      const check = evaluateTransition(trip, action, { ...ctx, endOdometerKm });
      return check.allowed ? null : (check.reasons[0] ?? 'invalidStatus');
    };
    const list: PanelAction[] = [];
    const inspectionPending = trip.requiresPreTripInspection && !ctx.passedInspection && !trip.inspectionOverride;

    switch (trip.status) {
      case 'assigned':
        list.push(this.action('accept', 'trips.actions.accept', 'badgeCheck', 'success', () => this.perform('accept', 'trips.toasts.accepted'), blocked('accept')));
        if (!trip.declineRequest) {
          list.push(this.action('decline', 'trips.actions.decline', 'ban', 'secondary', () => this.decline(), null));
        }
        break;
      case 'accepted':
      case 'inspectionRequired':
        if (inspectionPending || ctx.unresolvedSafetyFailure) {
          list.push(
            this.action('inspection', ctx.unresolvedSafetyFailure ? 'trips.actions.repeatInspection' : 'trips.actions.startInspection', 'inspection', 'primary', () => this.openInspection(), null),
          );
        }
        list.push(this.action('ready', 'trips.actions.markReady', 'check', inspectionPending ? 'secondary' : 'success', () => this.perform('markReady', 'trips.toasts.ready'), blocked('markReady')));
        break;
      case 'readyToDepart':
        list.push(this.action('depart', 'trips.actions.depart', 'play', 'success', () => this.depart(), blocked('depart')));
        break;
      case 'inTransit':
        list.push(this.action('arrive', 'trips.actions.arrive', 'flag', 'primary', () => this.arrive(), blocked('arrive')));
        list.push(this.action('delay', 'trips.actions.reportDelay', 'hourglass', 'secondary', () => this.navigate('delay'), null));
        break;
      case 'delayed':
        list.push(this.action('resume', 'trips.actions.resume', 'play', 'success', () => this.perform('resume', 'trips.toasts.resumed'), blocked('resume')));
        list.push(this.action('arrive', 'trips.actions.arrive', 'flag', 'secondary', () => this.arrive(), blocked('arrive')));
        break;
      case 'incidentReported':
        list.push(this.action('resume', 'trips.actions.resumeAfterIncident', 'play', 'success', () => this.resumeAfterIncident(), blocked('resume')));
        break;
      case 'arrived': {
        // With proof of delivery there is a form to fill in; without it, a question is enough.
        const confirm = this.config.features.proofOfDelivery ? () => this.navigate('delivery') : () => this.deliver();
        // After a failed attempt the driver can try again, once dispatch has called.
        const label = this.failedDelivery() ? 'trips.actions.retryDelivery' : 'trips.actions.confirmDelivery';
        list.push(this.action('delivery', label, 'package', 'success', confirm, null));
        break;
      }
      case 'delivered':
        list.push(
          this.action('complete', 'trips.actions.complete', 'checkCheck', 'success', () => this.complete(), blocked('complete', this.endOdometer())),
        );
        if (this.config.features.proofOfDelivery && !isReceived(ctx.latestDelivery)) {
          // Dispatch marked the trip as delivered before the driver recorded it.
          list.push(this.action('delivery', 'trips.actions.addProof', 'package', 'secondary', () => this.navigate('delivery'), null));
        }
        break;
      default:
        break;
    }

    if (this.config.features.incidents && ['readyToDepart', 'inTransit', 'delayed', 'arrived', 'incidentReported'].includes(trip.status)) {
      list.push(this.action('incident', 'trips.actions.reportIncident', 'siren', 'secondary', () => this.reportIncident(), null));
    }
    return list;
  });

  protected readonly primary = computed(() => this.actions()[0] ?? null);
  protected readonly secondary = computed(() => this.actions().slice(1));

  protected blockKey(reason: TransitionBlockReason): TranslationKey {
    return `trips.blocked.${reason}`;
  }

  protected async run(action: PanelAction): Promise<void> {
    if (this.busy() || action.blockedBy) {
      return;
    }
    this.busy.set(action.id);
    try {
      await action.run();
    } catch (error) {
      this.toastError(error);
    } finally {
      this.busy.set(null);
    }
  }

  protected async stopAction(stop: TripStop, stopAction: StopAction): Promise<void> {
    this.busy.set(`stop-${stopAction}`);
    try {
      let note: string | null = null;
      if (stopAction === 'skip') {
        const result = await this.dialogs.open({
          titleKey: 'trips.stops.skipTitle',
          messageKey: 'trips.stops.skipMessage',
          params: { name: stop.name },
          withNote: true,
          noteRequired: true,
          noteLabelKey: 'trips.stops.skipReason',
          confirmKey: 'trips.stops.skip',
        });
        if (!result.confirmed) {
          return;
        }
        note = result.note;
      }
      await this.workflow.updateStop(this.trip().id, stop.id, stopAction, { note });
      this.toast.show(`trips.toasts.stop.${stopAction}`, 'success', { name: stop.name });
      this.changed.emit();
    } catch (error) {
      this.toastError(error);
    } finally {
      this.busy.set(null);
    }
  }

  protected async submitOverride(): Promise<void> {
    const inspectionId = await this.latestFailedInspectionId();
    if (!inspectionId || !this.canSubmitOverride()) {
      return;
    }
    this.busy.set('override');
    try {
      await this.workflow.recordInspectionOverride(this.trip().id, inspectionId, this.overrideSupervisor(), this.overrideReason());
      this.toast.show('inspection.override.recorded', 'warning');
      this.changed.emit();
    } catch (error) {
      this.toastError(error);
    } finally {
      this.busy.set(null);
    }
  }

  protected onOdometerInput(event: Event): void {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    this.endOdometer.set(Number.isFinite(value) ? Math.round(value) : null);
  }

  private action(
    id: string,
    labelKey: TranslationKey,
    icon: AppIconName,
    tone: PanelAction['tone'],
    run: () => Promise<void>,
    blockedBy: TransitionBlockReason | null,
  ): PanelAction {
    return { id, labelKey, icon, tone, run, blockedBy };
  }

  private async perform(action: TripAction, toastKey: TranslationKey, input: Parameters<TripWorkflowService['perform']>[2] = {}): Promise<void> {
    await this.workflow.perform(this.trip().id, action, input);
    this.toast.show(toastKey, 'success');
    this.changed.emit();
  }

  private async decline(): Promise<void> {
    const result = await this.dialogs.open({
      titleKey: 'trips.decline.title',
      messageKey: 'trips.decline.message',
      choices: DECLINE_REASON_CODES.map((code) => ({ value: code, labelKey: `trips.decline.reasons.${code}` as TranslationKey })),
      withNote: true,
      noteLabelKey: 'trips.decline.note',
      confirmKey: 'trips.decline.confirm',
    });
    if (result.confirmed) {
      await this.perform('requestDecline', 'trips.toasts.declineSent', { reasonCode: result.choice, note: result.note });
    }
  }

  private async depart(): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      titleKey: 'trips.departConfirm.title',
      messageKey: 'trips.departConfirm.message',
      params: { reference: this.trip().reference },
      confirmKey: 'trips.actions.depart',
    });
    if (confirmed) {
      await this.perform('depart', 'trips.toasts.departed');
    }
  }

  private async arrive(): Promise<void> {
    const destination = this.trip().stops[this.trip().stops.length - 1];
    const confirmed = await this.dialogs.confirm({
      titleKey: 'trips.arriveConfirm.title',
      messageKey: 'trips.arriveConfirm.message',
      params: { name: destination?.name ?? '' },
      confirmKey: 'trips.actions.arrive',
    });
    if (confirmed) {
      await this.perform('arrive', 'trips.toasts.arrived');
    }
  }

  private async deliver(): Promise<void> {
    const result = await this.dialogs.open({
      titleKey: 'trips.deliverConfirm.title',
      messageKey: 'trips.deliverConfirm.message',
      params: { name: this.trip().customerName },
      withNote: true,
      noteLabelKey: 'trips.deliverConfirm.note',
      confirmKey: 'trips.actions.confirmDelivery',
    });
    if (result.confirmed) {
      await this.perform('confirmDelivery', 'trips.toasts.delivered', { note: result.note });
    }
  }

  private async resumeAfterIncident(): Promise<void> {
    const result = await this.dialogs.open({
      titleKey: 'trips.resumeConfirm.title',
      messageKey: 'trips.resumeConfirm.message',
      withNote: true,
      noteRequired: true,
      noteLabelKey: 'trips.resumeConfirm.note',
      confirmKey: 'trips.actions.resume',
    });
    if (result.confirmed) {
      await this.perform('resume', 'trips.toasts.resumed', { note: result.note });
    }
  }

  private async complete(): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      titleKey: 'trips.completeConfirm.title',
      messageKey: 'trips.completeConfirm.message',
      params: { reference: this.trip().reference },
      confirmKey: 'trips.actions.complete',
    });
    if (confirmed) {
      await this.perform('complete', 'trips.toasts.completed', { endOdometerKm: this.endOdometer() });
    }
  }

  private async openInspection(): Promise<void> {
    await this.router.navigate(['/trips', this.trip().id, 'inspection']);
  }

  private async navigate(target: 'delay' | 'delivery'): Promise<void> {
    await this.router.navigate(['/trips', this.trip().id, target]);
  }

  private async reportIncident(): Promise<void> {
    await this.router.navigate(['/incidents/new'], { queryParams: { tripId: this.trip().id } });
  }

  private async latestFailedInspectionId(): Promise<string | null> {
    const state = await this.workflow.inspectionState(this.trip());
    return state.unresolvedSafetyFailure ? (state.latest?.id ?? null) : null;
  }

  private toastError(error: unknown): void {
    if (error instanceof DomainRuleError && error.reasons[0]) {
      this.toast.show(`trips.blocked.${error.reasons[0] as TransitionBlockReason}`, 'danger');
    } else {
      this.toast.show('common.errors.actionFailed', 'danger');
    }
  }
}
