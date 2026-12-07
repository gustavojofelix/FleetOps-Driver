import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IncidentService } from '../../../core/domain/incident.service';
import { TranslationKey } from '../../../core/i18n/translation-key';
import { Incident } from '../../../core/models/incident';
import { EmergencyContactCard } from '../../../shared/components/emergency-contact-card/emergency-contact-card';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { Icon } from '../../../shared/components/icon/icon';
import { SyncStateBadge } from '../../../shared/components/sync-state-badge/sync-state-badge';
import { AppDatePipe } from '../../../shared/pipes/format.pipes';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-incident-list-page',
  imports: [RouterLink, Icon, EmptyState, SyncStateBadge, EmergencyContactCard, TranslatePipe, AppDatePipe],
  templateUrl: './incident-list-page.html',
  styleUrl: './incident-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncidentListPage {
  protected readonly incidents = inject(IncidentService).incidents;

  protected typeKey(incident: Incident): TranslationKey {
    return `incidents.types.${incident.type}`;
  }

  protected severityKey(incident: Incident): TranslationKey {
    return `incidents.severities.${incident.severity}`;
  }

  protected statusKey(incident: Incident): TranslationKey {
    return `incidents.status.${incident.status}`;
  }
}
