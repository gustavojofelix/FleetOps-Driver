import { computed, inject, Injectable, signal } from '@angular/core';
import { PluginListenerHandle } from '@capacitor/core';
import { ConnectionStatus, Network } from '@capacitor/network';
import { DemoSettingsService } from './demo-settings.service';

export type ConnectionType = ConnectionStatus['connectionType'];

/** Network reachability from Capacitor Network, combined with the demo "force offline" switch. */
@Injectable({ providedIn: 'root' })
export class ConnectivityService {
  private readonly demo = inject(DemoSettingsService);
  private listener: PluginListenerHandle | null = null;

  /** What the operating system reports. */
  readonly deviceOnline = signal(true);
  readonly connectionType = signal<ConnectionType>('unknown');
  readonly forcedOffline = computed(() => this.demo.settings().forceOffline);
  /** Whether the app should attempt network work. */
  readonly online = computed(() => this.deviceOnline() && !this.forcedOffline());

  async init(): Promise<void> {
    try {
      const status = await Network.getStatus();
      this.applyStatus(status);
      this.listener = await Network.addListener('networkStatusChange', (next) => this.applyStatus(next));
    } catch {
      // Plugin unavailable: fall back to the browser signal.
      this.deviceOnline.set(typeof navigator === 'undefined' ? true : navigator.onLine);
    }
  }

  async dispose(): Promise<void> {
    await this.listener?.remove();
    this.listener = null;
  }

  private applyStatus(status: ConnectionStatus): void {
    this.deviceOnline.set(status.connected);
    this.connectionType.set(status.connectionType);
  }
}
