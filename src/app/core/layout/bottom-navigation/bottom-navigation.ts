import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from '../../../shared/components/icon/icon';
import { AppIconName } from '../../../shared/icons';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { TranslationKey } from '../../i18n/translation-key';
import { NotificationCenter } from '../../services/notification-center.service';

interface NavItem {
  path: string;
  icon: AppIconName;
  labelKey: TranslationKey;
  badge?: 'notifications';
}

@Component({
  selector: 'app-bottom-navigation',
  imports: [RouterLink, RouterLinkActive, Icon, TranslatePipe],
  templateUrl: './bottom-navigation.html',
  styleUrl: './bottom-navigation.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavigation {
  protected readonly unread = inject(NotificationCenter).unreadCount;

  protected readonly items: readonly NavItem[] = [
    { path: '/home', icon: 'home', labelKey: 'nav.home' },
    { path: '/trips', icon: 'truck', labelKey: 'nav.trips' },
    { path: '/expenses', icon: 'receipt', labelKey: 'nav.expenses' },
    { path: '/notifications', icon: 'bell', labelKey: 'nav.notifications', badge: 'notifications' },
    { path: '/profile', icon: 'user', labelKey: 'nav.profile' },
  ];
}
