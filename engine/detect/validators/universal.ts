import { luhn, mod97 } from "./shared";

/** A payment card number: 14 to 19 digits that pass the Luhn check (Microsoft Purview, credit card number). */
export const card = (value: string): boolean => /^\d{14,19}$/.test(value) && luhn(value);

/**
 * An IBAN by ISO 13616: its first four characters moved to the end, each letter written as 10 to
 * 35, and the number that makes has a remainder of 1 when divided by 97 (ISO 7064 MOD 97-10).
 */
export function iban(value: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value)) return false;
  const moved = value.slice(4) + value.slice(0, 4);
  return mod97([...moved].map((c) => parseInt(c, 36)).join("")) === 1;
}
