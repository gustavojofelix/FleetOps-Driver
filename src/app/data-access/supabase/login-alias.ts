/**
 * The login of a driver is an Auth user whose e-mail is built from the phone number:
 * `<digits in international form>@<domain>`. This must stay identical to `loginPhone()` of the
 * edge function `driver-access` (supabase/functions/driver-access/index.ts in the web project),
 * or a driver types the right number and is refused.
 *
 * A national Mozambican mobile number (9 digits starting with 8) gets the country code 258.
 */
export function loginPhone(phone: string): string | null {
  let digits = phone.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length === 9 && digits.startsWith('8')) {
    digits = `258${digits}`;
  }
  return digits.length < 9 || digits.length > 15 ? null : digits;
}

export function loginAlias(phone: string, domain: string): string | null {
  const digits = loginPhone(phone);
  return digits ? `${digits}@${domain}` : null;
}

export const PIN_LENGTH = 6;

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}
