import type { RecordKey } from "../../app/account/keys";

// The test build's record keys, in place of app/account/keys.ts: the public half of the test pair
// in tests/e2e/keys/, whose private half the test server signs with. Made once with
//   openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out tests/e2e/keys/record-test.private.pem
// and the public half exported as a JWK.

export const testRecordKeyId = "record-test";

export const recordKeys: readonly RecordKey[] = [
  { kty: "EC", crv: "P-256", x: "QJD9Y6OxEiYbk6J1lPr9LaXKXT5llMFuy5a-t_7Ju3U", y: "C1HK9a2fuUaSNtXgNb7AM4lmRCCzr8jOCsDJoghX4n4", kid: testRecordKeyId },
];
