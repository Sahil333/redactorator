import { createLocalJWKSet, decodeJwt, jwtVerify } from "jose";
import { isRecord } from "../../engine/model/guards";
import { forget, keep, kept } from "../keyValue";
import { isAccountId, type AccountId } from "./client";
import { recordKeys } from "./keys";

// The account's signed record (docs/designs/accounts-and-offline.md, Technical Plan, section 6):
// what the server last said of the account, signed, so the app can run from it when the server
// does not answer. Kept in the app's IndexedDB store with the address and the number of free
// documents left that came with it, which the app needs offline and the record does not hold.

/** A paid account's dates and flags, as its record gives them. Times are seconds since 1970. */
export interface PaidClaims {
  readonly paidUntil: number;
  readonly chargeFailed: boolean;
  readonly willNotRenew: boolean;
}

/** What a record says: the account, until when the app may run from it, and its state. */
export type RecordClaims = { readonly sub: AccountId; readonly goodUntil: number } & ({ readonly state: "free" } | ({ readonly state: "paid" } & PaidClaims));

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);

/** A record's claims, or undefined for claims that are not a record's. */
function claimsOf(payload: unknown): RecordClaims | undefined {
  if (!isRecord(payload) || !isAccountId(payload.sub) || !isTime(payload.good_until)) return undefined;
  const { sub, good_until: goodUntil } = payload;
  if (payload.state === "free") return { sub, goodUntil, state: "free" };
  const { paid_until: paidUntil, charge_failed: chargeFailed, will_not_renew: willNotRenew } = payload;
  if (payload.state !== "paid" || !isTime(paidUntil) || typeof chargeFailed !== "boolean" || typeof willNotRenew !== "boolean") return undefined;
  return { sub, goodUntil, state: "paid", paidUntil, chargeFailed, willNotRenew };
}

/** The claims of a record the server has just sent, read without checking the signature: the answer came from our own server. */
export function claimsIn(record: string): RecordClaims | undefined {
  try {
    return claimsOf(decodeJwt(record));
  } catch {
    return undefined;
  }
}

/**
 * The claims of a stored record, once its signature checks against one of the app's keys; undefined
 * for a record whose key id the app does not know, whose signature does not check, or that is not a
 * record. Its dates are compared by the caller.
 */
export async function verified(record: string): Promise<RecordClaims | undefined> {
  try {
    const { payload } = await jwtVerify(record, createLocalJWKSet({ keys: [...recordKeys] }), { algorithms: ["ES256"] });
    return claimsOf(payload);
  } catch {
    return undefined;
  }
}

/** The record as kept: the exact text received, and what came with it that the app needs offline. */
export interface KeptRecord {
  readonly record: string;
  readonly email: string;
  /** A free account's documents left, as the server last said. */
  readonly remaining: number | undefined;
}

const recordKey = "account-record";
// The kept value's shape; an older release reads a value of a version it does not know as no record.
const version = 1;

export const keepRecord = ({ record, email, remaining }: KeptRecord): Promise<void> => keep(recordKey, { version, record, email, remaining });

export const forgetRecord = (): Promise<void> => forget(recordKey);

/** The kept record, unchecked, or undefined when there is none or it is not of this version's shape. */
export async function keptRecord(): Promise<KeptRecord | undefined> {
  const value = await kept(recordKey);
  if (!isRecord(value) || value.version !== version || typeof value.record !== "string" || typeof value.email !== "string") return undefined;
  const { record, email, remaining } = value;
  return { record, email, remaining: typeof remaining === "number" && Number.isInteger(remaining) && remaining >= 0 ? remaining : undefined };
}
