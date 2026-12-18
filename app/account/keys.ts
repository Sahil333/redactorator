import type { JWK } from "jose";

// The public keys the app accepts for the account's record (docs/designs/accounts-and-offline.md,
// Technical Plan, section 6): the key the server signs with now and the next one, each with its
// id, made by the owner as server/README.md says ("The two real key pairs") on 2026-12-18. The
// server signs with record-1; record-2 is the reserve, whose private half never goes to the host.
// The browser tests' build replaces this file with tests/e2e/recordKeys.ts.

/** A public key for the record: an ECDSA P-256 key as a JWK, with the id the server signs with. */
export type RecordKey = JWK & { readonly kid: string };

export const recordKeys: readonly RecordKey[] = [
  { kty: "EC", crv: "P-256", x: "YE2k-0GB-8dtmBXAqTwrU5QoIpA6ilCUDeJc8YxYwC4", y: "RFClmXOaiNqgs5dZg7ySdFkQbxNsVhVhi3x_QN5Nh54", kid: "record-1" },
  { kty: "EC", crv: "P-256", x: "CoGg2w5Z31MpndjR8UfDDBWgY7YvkUiop5kr49c1HTY", y: "ezyj0Ab5V2IpNn9-Y2FizPU67eVm6NcsXxC3qx0IE7Y", kid: "record-2" },
];
