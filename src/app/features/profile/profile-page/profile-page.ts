import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { APP_CONFIG, Feature } from '../../../core/config/app-config';
import { daysUntil, documentStatus } from '../../../core/domain/document-status';
import { LocaleFormatService } from '../../../core/i18n/locale-format.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { DocumentStatus } from '../../../core/models/document-record';
import { AppSessionService } from '../../../core/services/app-session.service';
import { Clock } from '../../../core/services/clock';
import { DialogService } from '../../../core/services/dialog.service';
import { DriverContextService } from '../../../core/services/driver-context.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { AppDatePipe, AppNumberPipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

interface ProfileLink {
  feature?: Feature;
  path: string;
  icon: AppIconName;
  labelKey: TranslationKey;
}

const PROFILE_LINKS: readonly ProfileLink[] = [
  { feature: 'documents', path: '/documents', icon: 'document', labelKey: 'profile.links.documents' },
  { feature: 'incidents', path: '/incidents', icon: 'siren', labelKey: 'profile.links.incidents' },
  { path: '/sync', icon: 'cloudUpload', labelKey: 'profile.links.sync' },
  { feature: 'locationSharing', path: '/location', icon: 'mapPin', labelKey: 'profile.links.location' },
  { path: '/settings', icon: 'settings', labelKey: 'profile.links.settings' },
];

@Component({
  selector: 'app-profile-page',
  imports: [RouterLink, Icon, TranslatePipe, AppDatePipe, AppNumberPipe],
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePage {
  protected readonly context = inject(DriverContextService);
  private readonly session = inject(AppSessionService);
  private readonly queue = inject(SyncQueueService);
  private readonly dialogs = inject(DialogService);
  private readonly router = inject(Router);
  private readonly format = inject(LocaleFormatService);
  private readonly clock = inject(Clock);
  private readonly config = inject(APP_CONFIG);

  protected readonly links = PROFILE_LINKS.filter((link) => !link.feature || this.config.features[link.feature]);

  protected readonly initials = computed(() =>
    (this.context.driver()?.fullName ?? '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join(''),
  );

  protected readonly licence = computed(() => {
    const driver = this.context.driver();
    if (!driver) {
      return null;
    }
    const today = this.format.dayKey(this.clock.now());
    const status: DocumentStatus = documentStatus(
      { id: '', organizationId: '', type: 'drivingLicence', ownerType: 'driver', ownerId: driver.id, reference: '', issuer: null, issuedOn: driver.licence.issuedOn, expiresOn: driver.licence.expiresOn, updatedAt: '' },
      today,
      this.config.documentExpiryWarningDays,
    );
    return { ...driver.licence, status, days: driver.licence.expiresOn ? daysUntil(driver.licence.expiresOn, today) : 0, statusKey: `documents.status.${status}` as TranslationKey };
  });

  protected async signOut(): Promise<void> {
    const pending = this.queue.pendingCount() + this.queue.attentionCount();
    const confirmed = await this.dialogs.confirm({
      titleKey: 'profile.signOut.title',
      messageKey: pending > 0 ? 'profile.signOut.messagePending' : 'profile.signOut.message',
      params: { count: pending },
      confirmKey: 'profile.signOut.confirm',
      tone: pending > 0 ? 'danger' : 'default',
    });
    if (confirmed) {
      await this.session.signOut();
      await this.router.navigateByUrl('/login');
    }
  }
}
