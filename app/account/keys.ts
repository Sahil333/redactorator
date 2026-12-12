import type { JWK } from "jose";

// The public keys the app accepts for the account's record (docs/designs/accounts-and-offline.md,
// Technical Plan, section 6): the key the server signs with now and the next one, each with its
// id. The owner makes both pairs as server/README.md says and puts their public halves here; until
// then no record checks, and the app opens only with the server's answer. The browser tests' build
// replaces this file with tests/e2e/recordKeys.ts.

/** A public key for the record: an ECDSA P-256 key as a JWK, with the id the server signs with. */
export type RecordKey = JWK & { readonly kid: string };

export const recordKeys: readonly RecordKey[] = [];
