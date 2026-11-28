// The validators of the `finance` pack, each exported by the name its rules give in `validator`.
import { luhn, mod97 } from "./shared";

/** Each character as its value from 0 to 35 (a digit as itself, A as 10), written out in decimal. */
const asDigits = (value: string): string => [...value].map((c) => parseInt(c, 36)).join("");

/** An LEI by ISO 17442: 20 characters whose value, letters written as 10 to 35, leaves 1 when divided by 97 (ISO 7064 MOD 97-10). */
export const lei = (value: string): boolean => /^[A-Z0-9]{18}\d{2}$/.test(value) && mod97(asDigits(value)) === 1;

/** An ISIN by ANNA's "Double-Add-Double" check: with letters written as 10 to 35, the digits pass Luhn. */
export const isin = (value: string): boolean => /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(value) && luhn(asDigits(value));

/**
 * A CUSIP by python-stdnum's `cusip`: each of the first eight characters as 0 to 35, every second
 * one doubled, the digits of the results summed; the ninth is (10 - sum) modulo 10. A value whose
 * issue holds *, @ or # reaches here without them, so it fails and needs its label.
 */
export function cusip(value: string): boolean {
  if (!/^[0-9A-Z]{8}\d$/.test(value)) return false;
  const weighted = [...value.slice(0, 8)].map((c, place) => parseInt(c, 36) * (place % 2 === 1 ? 2 : 1)).join("");
  const sum = [...weighted].reduce((total, digit) => total + Number(digit), 0);
  return (10 - (sum % 10)) % 10 === Number(value[8]);
}

const bech32Set = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

/** BIP-173's checksum over five-bit values. */
function polymod(values: readonly number[]): number {
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (const [bit, term] of generator.entries()) if ((top >>> bit) & 1) check ^= term;
  }
  return check >>> 0;
}

/**
 * A Bitcoin SegWit address, "bc1" and its data, checked by BIP-173's polymod over the expanded
 * human-readable part and the data: 1 for witness version 0 (Bech32), 0x2bc830a3 after it
 * (Bech32m, BIP-350).
 */
export function bech32(value: string): boolean {
  const address = value.toLowerCase();
  if (!/^bc1[02-9ac-hj-np-z]{11,71}$/.test(address)) return false;
  const data = [...address.slice(3)].map((c) => bech32Set.indexOf(c));
  const human = [..."bc"].map((c) => c.charCodeAt(0));
  const expanded = [...human.map((code) => code >> 5), 0, ...human.map((code) => code & 31)];
  return polymod([...expanded, ...data]) === (data[0] === 0 ? 1 : 0x2bc830a3);
}
