import { CurrencyCode } from './money';

export interface DispatchContact {
  teamName: string;
  /** Configured by the organisation. `null` means no number has been configured. */
  phone: string | null;
  /** Empty when the organisation has not said when the team answers. */
  hours: string;
  /** True for fixture data so the UI can label the contact as a demo value. */
  isDemoValue: boolean;
}

export interface Organization {
  id: string;
  name: string;
  country: string;
  timezone: string;
  defaultCurrency: CurrencyCode;
  dispatch: DispatchContact;
}
