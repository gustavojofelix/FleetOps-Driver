import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { PushDeviceRepository } from '../../data-access/repositories/push-device.repository';
import { APP_CONFIG } from '../config/app-config';
import { TranslationService } from '../i18n/translation.service';
import { KeyValueStore } from '../storage/key-value-store';
import { PushData, PushPlatform } from './push-platform';

/** `false` once the driver turned push messages off on this phone. */
const PUSH_KEY = 'push';
/** Signing out does not wait longer than this for the server. */
const SIGN_OUT_WAIT_MS = 3_000;

/**
 * `unavailable`: this build or this device has no push messages. `off`: the driver can turn them
 * on. `blocked`: only the phone's settings can. `on`: they arrive.
 */
export type PushState = 'unavailable' | 'off' | 'blocked' | 'on';

export interface PushHandlers {
  received(data: PushData): void;
  opened(data: PushData): void;
}

/**
 * Push messages of the office on this phone. They only announce what is in the notification
 * centre: without them (no permission, no Firebase, no connection) nothing is missed, it is just
 * seen later.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly platform = inject(PushPlatform);
  private readonly devices = inject(PushDeviceRepository);
  private readonly store = inject(KeyValueStore);
  private readonly i18n = inject(TranslationService);
  private readonly config = inject(APP_CONFIG);

  private handlers: PushHandlers | null = null;
  private listening = false;
  private token: string | null = null;
  /** What the server last heard of this phone. */
  private registered: string | null = null;

  readonly state = signal<PushState>('unavailable');

  constructor() {
    // The messages come in the language of the app.
    effect(() => {
      this.i18n.language();
      untracked(() => void this.announce());
    });
  }

  /** At sign-in and at start-up. Asks for nothing: the driver turns it on where it is explained. */
  async start(handlers: PushHandlers): Promise<void> {
    if (!this.platform.available || !this.config.backend?.push || !this.config.features.notifications) {
      return;
    }
    this.handlers = handlers;
    if (!this.listening) {
      this.listening = true;
      await this.platform.listen({
        token: (token) => {
          this.token = token;
          void this.announce();
        },
        received: (data) => this.handlers?.received(data),
        opened: (data) => this.handlers?.opened(data),
      });
    }
    const permission = await this.platform.permission();
    if (permission === 'denied') {
      this.state.set('blocked');
    } else if (permission === 'prompt' || (await this.store.get<boolean>(PUSH_KEY)) === false) {
      this.state.set('off');
    } else {
      await this.register();
    }
  }

  /** Resolves to whether messages will arrive. */
  async enable(): Promise<boolean> {
    let permission = await this.platform.permission();
    if (permission === 'prompt') {
      permission = await this.platform.requestPermission();
    }
    if (permission !== 'granted') {
      this.state.set('blocked');
      return false;
    }
    await this.store.set(PUSH_KEY, true);
    await this.register();
    return true;
  }

  async disable(): Promise<void> {
    await this.store.set(PUSH_KEY, false);
    await this.forget();
    this.state.set('off');
  }

  /** Tells the server about this phone if it does not know yet. Also called with every refresh. */
  async announce(): Promise<void> {
    const token = this.token;
    const language = this.i18n.language() === 'en' ? 'en' : 'pt';
    if (!token || this.registered === `${language}:${token}`) {
      return;
    }
    try {
      await this.devices.register(token, language);
      if (this.token === token) {
        this.registered = `${language}:${token}`;
      }
    } catch {
      // The next refresh tries again.
    }
  }

  /** Before signing out: the messages of this driver must not appear on a phone they left. */
  async stop(): Promise<void> {
    if (this.state() === 'unavailable') {
      return;
    }
    this.handlers = null;
    await this.forget();
    this.state.set('unavailable');
  }

  private async register(): Promise<void> {
    await this.platform.createChannel(this.i18n.t('notifications.push.channel'));
    await this.platform.register();
    this.state.set('on');
  }

  private async forget(): Promise<void> {
    const token = this.token;
    this.token = null;
    this.registered = null;
    if (token) {
      await Promise.race([
        this.devices.unregister(token).catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
      ]);
    }
    // Without a connection the server still has the token; once it is gone here nothing arrives.
    await this.platform.unregister().catch(() => undefined);
  }
}
