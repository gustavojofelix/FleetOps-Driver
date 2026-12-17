import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AiAssistantService } from '../../../core/ai/ai-assistant.service';
import { APP_CONFIG } from '../../../core/config/app-config';
import { DocumentService } from '../../../core/domain/document.service';
import { APP_LANGUAGES, AppLanguage, TranslationKey } from '../../../core/i18n/translation-key';
import { TranslationService } from '../../../core/i18n/translation.service';
import { AppSessionService } from '../../../core/services/app-session.service';
import { DemoSettingsService } from '../../../core/services/demo-settings.service';
import { DialogService } from '../../../core/services/dialog.service';
import { ReminderService } from '../../../core/services/reminder.service';
import { ThemePreference, ThemeService } from '../../../core/services/theme.service';
import { ToastService } from '../../../core/services/toast.service';
import { SyncQueueService } from '../../../core/sync/sync-queue.service';
import { Icon } from '../../../shared/components/icon/icon';
import { PushCard } from '../../../shared/components/push-card/push-card';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

const THEMES: readonly { value: ThemePreference; labelKey: TranslationKey }[] = [
  { value: 'system', labelKey: 'settings.theme.system' },
  { value: 'light', labelKey: 'settings.theme.light' },
  { value: 'dark', labelKey: 'settings.theme.dark' },
];

@Component({
  selector: 'app-settings-page',
  imports: [RouterLink, Icon, PushCard, TranslatePipe],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsPage {
  protected readonly i18n = inject(TranslationService);
  protected readonly theme = inject(ThemeService);
  protected readonly reminders = inject(ReminderService);
  protected readonly ai = inject(AiAssistantService);
  protected readonly demo = inject(DemoSettingsService);
  protected readonly config = inject(APP_CONFIG);
  private readonly documents = inject(DocumentService);
  private readonly session = inject(AppSessionService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly queue = inject(SyncQueueService);

  protected readonly languages = APP_LANGUAGES;
  protected readonly themes = THEMES;
  protected readonly resetting = signal(false);

  protected languageKey(language: AppLanguage): TranslationKey {
    return `settings.language.options.${language}`;
  }

  protected setLanguage(language: AppLanguage): void {
    void this.i18n.use(language);
  }

  protected setTheme(theme: ThemePreference): void {
    void this.theme.setPreference(theme);
  }

  protected async toggleReminders(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const outcome = await this.reminders.setEnabled(input.checked, this.documents.documents());
    input.checked = this.reminders.enabled();
    if (outcome === 'denied') {
      this.toast.show('settings.reminders.denied', 'warning');
    } else if (outcome === 'unsupported') {
      this.toast.show('settings.reminders.unsupported', 'warning');
    } else if (outcome === 'enabled') {
      this.toast.show('settings.reminders.enabled', 'success');
    }
  }

  protected toggleAi(event: Event): void {
    void this.ai.setEnabled((event.target as HTMLInputElement).checked);
  }

  protected toggleDemo(setting: 'forceOffline' | 'simulateServerErrors' | 'simulateConflicts', event: Event): void {
    void this.demo.update({ [setting]: (event.target as HTMLInputElement).checked });
  }

  protected async resetDemoData(): Promise<void> {
    const unsynced = this.queue.pendingCount() + this.queue.attentionCount();
    const confirmed = await this.dialogs.confirm({
      titleKey: 'settings.reset.title',
      messageKey: 'settings.reset.message',
      params: { count: unsynced },
      confirmKey: 'settings.reset.confirm',
      tone: 'danger',
    });
    if (!confirmed) {
      return;
    }
    this.resetting.set(true);
    try {
      await this.session.resetDemoData();
      this.toast.show('settings.reset.done', 'success');
    } catch {
      this.toast.show('common.errors.actionFailed', 'danger');
    } finally {
      this.resetting.set(false);
    }
  }
}
