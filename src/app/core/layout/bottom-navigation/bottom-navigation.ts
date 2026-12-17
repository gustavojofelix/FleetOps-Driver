import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { APP_CONFIG, Feature } from '../../config/app-config';
import { TranslationKey } from '../../i18n/translation-key';
import { NotificationCenter } from '../../services/notification-center.service';

interface NavItem {
  path: string;
  icon: AppIconName;
  labelKey: TranslationKey;
  badge?: 'notifications';
  feature?: Feature;
}

const NAV_ITEMS: readonly NavItem[] = [
  { path: '/home', icon: 'home', labelKey: 'nav.home' },
  { path: '/trips', icon: 'truck', labelKey: 'nav.trips' },
  { path: '/expenses', icon: 'receipt', labelKey: 'nav.expenses', feature: 'expenses' },
  { path: '/notifications', icon: 'bell', labelKey: 'nav.notifications', badge: 'notifications', feature: 'notifications' },
  { path: '/profile', icon: 'user', labelKey: 'nav.profile' },
];

@Component({
  selector: 'app-bottom-navigation',
  imports: [RouterLink, RouterLinkActive, Icon, TranslatePipe],
  templateUrl: './bottom-navigation.html',
  styleUrl: './bottom-navigation.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavigation {
  protected readonly unread = inject(NotificationCenter).unreadCount;

  private readonly features = inject(APP_CONFIG).features;

  /** Expenses and notifications come back when the backend serves them. */
  protected readonly items = NAV_ITEMS.filter((item) => !item.feature || this.features[item.feature]);
}
