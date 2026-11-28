// The validators of the `au` pack, each exported by the name its rules give in `validator`.
import { weightedSum } from "./shared";

/**
 * A TFN: 8 or 9 digits whose sum, weighted 1, 4, 3, 7, 5, 8, 6, 9, 10 from the left, is a multiple
 * of 11; an 8-digit TFN takes the first eight weights (python-stdnum, `au.tfn`; stdnum-js `au/tfn`).
 */
export const tfn = (value: string): boolean => /^\d{8,9}$/.test(value) && weightedSum(value, [1, 4, 3, 7, 5, 8, 6, 9, 10]) % 11 === 0;

/**
 * An ABN: 11 digits; with 1 taken from the first digit, their sum weighted 10, 1, 3, 5, ..., 19 is
 * a multiple of 89 (Australian Business Register, "ABN format"). This also passes some numbers
 * starting 00 to 10, which python-stdnum's check digits (11 to 99) never give; the register's
 * steps allow them, so they pass.
 */
export const abn = (value: string): boolean =>
  /^\d{11}$/.test(value) && (weightedSum(value, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]) - 10) % 89 === 0;

/** An ACN: 9 digits; the ninth is 10 less the sum of the first eight weighted 8 down to 1, modulo 10 (python-stdnum, `au.acn`; Presidio, `au_acn_recognizer.py`). */
export const acn = (value: string): boolean => /^\d{9}$/.test(value) && (10 - (weightedSum(value, [8, 7, 6, 5, 4, 3, 2, 1]) % 10)) % 10 === Number(value[8]);

/**
 * A Medicare card number: 10 digits starting 2 to 6, or 11 with the individual reference number;
 * the first eight weighted 1, 3, 7, 9, 1, 3, 7, 9 sum, modulo 10, to the ninth (Presidio,
 * `au_medicare_recognizer.py`; Purview, Australia medical account number).
 */
export const medicareNumber = (value: string): boolean =>
  /^[2-6]\d{9,10}$/.test(value) && weightedSum(value, [1, 3, 7, 9, 1, 3, 7, 9]) % 10 === Number(value[8]);
