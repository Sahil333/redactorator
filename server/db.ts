import Database from "better-sqlite3";

export type Db = Database.Database;

// Section 3 of docs/designs/accounts-and-offline.md. A later change only adds tables or columns, so
// the server release before it still runs on the same file.
const tables = `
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

/** Opens the SQLite file at `path` (`:memory:` in unit tests) and makes any table it lacks. */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  // Litestream replicates from the write-ahead log, and the `account` command writes beside a running server.
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(tables);
  return db;
}
