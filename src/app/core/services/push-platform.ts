import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

export type PushPermission = 'granted' | 'denied' | 'prompt';

/** What the backend sends along with the text of a push message. */
export interface PushData {
  notificationId?: string;
}

export interface PushEvents {
  /** The phone is known to the push service by this token; it can change at any time. */
  token(token: string): void;
  /** A message arrived while the app is open: the system shows nothing. */
  received(data: PushData): void;
  /** The driver tapped a message, which may have started the app. */
  opened(data: PushData): void;
}

/** The phone's push service. Narrow, so what the app does with it is tested without a phone. */
export abstract class PushPlatform {
  abstract readonly available: boolean;
  abstract permission(): Promise<PushPermission>;
  abstract requestPermission(): Promise<PushPermission>;
  /** Called once, before anything else. */
  abstract listen(events: PushEvents): Promise<void>;
  /** The name is what the driver sees in the phone's settings. */
  abstract createChannel(name: string): Promise<void>;
  /** The token arrives through `PushEvents.token`. */
  abstract register(): Promise<void>;
  /** The phone forgets its token, and messages shown earlier are taken away. */
  abstract unregister(): Promise<void>;
}

@Injectable()
export class CapacitorPushPlatform extends PushPlatform {
  readonly available = Capacitor.isNativePlatform();

  async permission(): Promise<PushPermission> {
    return toPermission((await PushNotifications.checkPermissions()).receive);
  }

  async requestPermission(): Promise<PushPermission> {
    return toPermission((await PushNotifications.requestPermissions()).receive);
  }

  async listen(events: PushEvents): Promise<void> {
    await PushNotifications.addListener('registration', ({ value }) => events.token(value));
    await PushNotifications.addListener('pushNotificationReceived', ({ data }) => events.received(data ?? {}));
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => events.opened(notification.data ?? {}));
  }

  async createChannel(name: string): Promise<void> {
    // The id is the one the edge function `driver-push` sends to.
    await PushNotifications.createChannel({ id: 'dispatch', name, importance: 4, visibility: 1 });
  }

  register(): Promise<void> {
    return PushNotifications.register();
  }

  async unregister(): Promise<void> {
    await PushNotifications.removeAllDeliveredNotifications();
    await PushNotifications.unregister();
  }
}

function toPermission(state: string): PushPermission {
  return state === 'granted' || state === 'denied' ? state : 'prompt';
}
