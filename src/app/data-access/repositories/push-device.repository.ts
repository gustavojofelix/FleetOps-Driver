/** The phones on which the signed-in driver accepts push messages. */
export abstract class PushDeviceRepository {
  abstract register(token: string, language: 'pt' | 'en'): Promise<void>;
  abstract unregister(token: string): Promise<void>;
}
