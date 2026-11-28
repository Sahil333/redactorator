// The validators of the `ca` pack, each exported by the name its rules give in `validator`.
import { luhn, weightedSum } from "./shared";

/**
 * A SIN: 9 digits passing the Luhn check (CRA, "Validating a Social Insurance Number"), the first
 * digit not 0 or 8, which are never SINs (python-stdnum `ca.sin`; stdnum-js `ca/sin`).
 */
export const sin = (value: string): boolean => /^[1-79]\d{8}$/.test(value) && luhn(value);

/** A Business Number: the SIN's Luhn check on its 9 digits (CRA, "Validating a Social Insurance Number"; python-stdnum `ca.bn`). */
export const businessNumber = (value: string): boolean => /^\d{9}$/.test(value) && luhn(value);

/**
 * A BC Personal Health Number: 10 digits starting 9; digits 2 to 9 weighted 2, 4, 8, 5, 10, 9, 7
 * and 3, and the last digit is 11 less that sum, modulo 11; a check of 10 is never issued
 * (python-stdnum `ca.bc_phn`, which takes each product modulo 11 first, to the same remainder).
 */
export const bcPhn = (value: string): boolean =>
  /^9\d{9}$/.test(value) && (11 - (weightedSum(value.slice(1, 9), [2, 4, 8, 5, 10, 9, 7, 3]) % 11)) % 11 === Number(value[9]);
