import { Injectable } from '@angular/core';
import { PushDeviceRepository } from '../repositories/push-device.repository';

/** Nobody sends push messages in the demo. */
@Injectable()
export class MockPushDeviceRepository extends PushDeviceRepository {
  async register(): Promise<void> {
    return undefined;
  }

  async unregister(): Promise<void> {
    return undefined;
  }
}
