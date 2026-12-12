import { randomBytes } from "node:crypto";
import type { Db } from "./db";
import { record, type SignInMethod } from "./events";

/** The compared form of an address: lower case; for Gmail, without dots or a "+tag" in the name, at gmail.com. */
export function emailKey(address: string): string {
  const lower = address.trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  const name = lower.slice(0, at);
  const domain = lower.slice(at + 1);
  if (at <= 0 || (domain !== "gmail.com" && domain !== "googlemail.com")) return lower;
  const plus = name.indexOf("+");
  return `${(plus === -1 ? name : name.slice(0, plus)).replaceAll(".", "")}@gmail.com`;
}

const base32 = "abcdefghijklmnopqrstuvwxyz234567";

/** "acct-" and 20 random lowercase base32 characters. 256 is a multiple of 32, so every character is equally likely. */
const newAccountId = () => `acct-${[...randomBytes(20)].map((byte) => base32[byte % 32]).join("")}`;

/** One way of signing in, as the provider reported it. */
export interface Identity {
  readonly subject: string;
  readonly email: string | undefined;
  /** Whether the person showed that the address is theirs. */
  readonly proven: boolean;
  readonly method: SignInMethod;
}

export interface Account {
  readonly id: string;
  readonly email: string;
}

/**
 * The account of a sign-in, made or linked as needed: the account of a known subject, whatever its
 * address; otherwise, for a proven address only, the account with that address's compared form,
 * or a new one. "unproven" for a new subject whose address is not proven.
 */
export function accountFor(db: Db, identity: Identity, now: number): Account | "unproven" {
  return db.transaction(() => {
    const known = db
      .prepare<[string], Account>("select accounts.id, accounts.email from identities join accounts on accounts.id = identities.account_id where identities.subject = ?")
      .get(identity.subject);
    if (known !== undefined) return known;
    if (!identity.proven || identity.email === undefined) return "unproven";
    const linked = accountByEmail(db, identity.email);
    const account = linked ?? { id: newAccountId(), email: identity.email };
    if (linked === undefined) {
      db.prepare("insert into accounts (id, email, email_key, created_at) values (?, ?, ?, ?)").run(account.id, account.email, emailKey(account.email), now);
      record(db, account.id, now, "account-made");
    }
    db.prepare("insert into identities (subject, account_id) values (?, ?)").run(identity.subject, account.id);
    record(db, account.id, now, "identity-linked", { method: identity.method });
    return account;
  }).immediate();
}

/** The account with this address's compared form, if any. */
export const accountByEmail = (db: Db, address: string): Account | undefined =>
  db.prepare<[string], Account>("select id, email from accounts where email_key = ?").get(emailKey(address));

/** The account with this id, if it still exists. */
export const accountById = (db: Db, id: string): Account | undefined => db.prepare<[string], Account>("select id, email from accounts where id = ?").get(id);
