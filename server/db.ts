import Database from "better-sqlite3";

export type Db = Database.Database;

// Section 3 of docs/designs/accounts-and-offline.md: version 1 of the file.
const firstTables = `
create table if not exists accounts (
  id text primary key,
  email text not null,
  email_key text not null unique,
  stripe_customer text,
  charge_failed_at integer,
  will_not_renew integer not null default 0,
  created_at integer not null
);
create table if not exists identities (
  subject text primary key,
  account_id text not null references accounts(id)
);
create table if not exists counted (
  account_id text not null references accounts(id),
  document_id text not null,
  at integer not null,
  primary key (account_id, document_id)
);
create table if not exists entitlements (
  id integer primary key,
  account_id text not null references accounts(id),
  source text not null,
  reference text not null,
  note text,
  paid_until integer not null,
  created_at integer not null,
  unique (source, reference)
);
create index if not exists entitlements_by_account on entitlements(account_id);
create table if not exists account_events (
  id integer primary key,
  account_id text not null,
  at integer not null,
  kind text not null,
  detail text not null
);
create index if not exists events_by_account on account_events(account_id, id);
`;

// Version 2, payment through Razorpay (docs/designs/payments-razorpay.md, Technical Plan, section
// 7): the subscriptions the server made, and what each paid invoice bought. Additions only, so the
// release before it still runs; `accounts.stripe_customer` stays, written by nothing.
const razorpayTables = `
create table if not exists razorpay_subscriptions (
  id text primary key,
  account_id text not null references accounts(id),
  plan_id text not null,
  status text not null,
  expire_by integer,
  created_at integer not null,
  read_at integer
);
create index if not exists razorpay_subscriptions_by_account on razorpay_subscriptions(account_id);
alter table entitlements add column subscription text;
alter table entitlements add column period_start integer;
alter table entitlements add column paid_at integer;
alter table entitlements add column amount integer;
alter table entitlements add column currency text;
alter table entitlements add column refunded_at integer;
`;

// Version 3, "Your plan" (docs/designs/payments-razorpay.md, Technical Plan, sections 1, 5 and 7):
// the end of the period each paid invoice billed, kept as Razorpay gave it, for the list of
// payments, since a refund or the owner's `end` lowers `paid_until`; and when a subscription first
// charges, for one made to start when paid time already bought ends (Q6).
const planTables = `
alter table entitlements add column period_end integer;
alter table razorpay_subscriptions add column start_at integer;
`;

// Version 4, the owner's tools (docs/designs/payments-razorpay.md, Technical Plan, section 9): which
// subscriptions the server cancelled as a second live one, and, for an account whose sync in the
// hourly sweep keeps failing, since when and the last reason, which a sync that succeeds clears.
const ownerTables = `
alter table razorpay_subscriptions add column duplicate integer not null default 0;
alter table accounts add column sweep_failing_since integer;
alter table accounts add column sweep_failure text;
`;

// Version 5, the tour (docs/designs/walkthrough.md, section 5): whether the account has answered
// the tour's offer, or hidden the account menu's tour button for good.
const tourTables = `
alter table accounts add column tour text not null default 'new' check (tour in ('new', 'answered', 'hidden'));
`;

// Version 6, the sales funnel (docs/designs/sales-funnel.md): a day's total of each step the server counts.
const funnelTables = `
create table if not exists funnel_days (
  day text not null,
  step text not null,
  count integer not null,
  primary key (day, step)
);
`;

/**
 * The file's versions: each entry brings a file from the version before it to its own, and the
 * file's `user_version` says which it has reached. A later change appends an entry that only adds
 * tables or columns, so the release before it still runs on the newer file.
 */
const migrations: readonly string[] = [firstTables, razorpayTables, planTables, ownerTables, tourTables, funnelTables];

/** Opens the SQLite file at `path` (`:memory:` in unit tests) and brings it to the latest version this server knows. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  // Litestream replicates from the write-ahead log, and the `account` command writes beside a running server.
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  const reached = db.pragma("user_version", { simple: true });
  if (typeof reached !== "number") throw new Error(`${path} has no user_version`);
  db.transaction(() => {
    for (const step of migrations.slice(reached)) db.exec(step);
    // A file a newer release has moved on stays at its own version.
    db.pragma(`user_version = ${Math.max(reached, migrations.length)}`);
  }).immediate();
  return db;
}
