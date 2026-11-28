// The validators of the `legal` pack, each exported by the name its rules give in `validator`.
import { luhn } from "./shared";

/** An IMEI: 15 digits, the last a Luhn check digit (ETSI TS 123 003, Annex B). */
export const imei = (value: string): boolean => /^\d{15}$/.test(value) && luhn(value);
