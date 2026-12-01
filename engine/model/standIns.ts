// Stand-ins: the numbered text a pseudonymised file writes in place of a marked value, such as
// `PERSON_1`, and the project's table of every stand-in it has given
// (docs/designs/pseudonyms-and-restore.md, Technical Plan, sections 3 and 4).
import type { Brand } from "./brand";
import { customTypeName, type MarkType } from "./markTypes";

/** `<CODE>_<number>`: a code of two to sixteen letters A to Z, an underscore, and a number with no leading zero. */
export type StandIn = Brand<string, "StandIn">;

const FORM = /^([A-Z]{2,16})_([1-9][0-9]*)$/;

/** A stand-in's code and number, or undefined for text not in the form. */
export function parseStandIn(text: string): { readonly code: string; readonly number: number } | undefined {
  const [, code, digits] = FORM.exec(text) ?? [];
  const number = Number(digits);
  // A number past the safe integers could not be counted on from exactly.
  return code !== undefined && Number.isSafeInteger(number) ? { code, number } : undefined;
}

export const isStandIn = (value: unknown): value is StandIn => typeof value === "string" && parseStandIn(value) !== undefined;

/**
 * The code of each built-in type that can be pseudonymised (Detailed Implementation Plan, section
 * 3). The type Redacted (`other`) has none: it is always removed. A code never changes once a
 * build has shipped it, since restore finds old stand-ins by it.
 */
export const builtInCodes: ReadonlyMap<MarkType, string> = new Map([
  ["person", "PERSON"],
  ["address", "ADDRESS"],
  ["email", "EMAIL"],
  ["phone", "PHONE"],
  ["date-of-birth", "DOB"],
  ["government-id", "GOVID"],
  ["financial-account", "ACCOUNT"],
  ["payment-card", "CARD"],
  ["ip-address", "IP"],
  ["credential", "CREDENTIAL"],
  ["url", "URL"],
  ["signature", "SIGNATURE"],
  ["photo", "PHOTO"],
  ["iban", "IBAN"],
  ["us-ssn", "SSN"],
  ["us-itin", "ITIN"],
  ["us-ein", "EIN"],
  ["us-ptin", "PTIN"],
  ["us-routing-number", "ROUTING"],
  ["us-bank-account", "USACCOUNT"],
  ["us-passport", "USPASSPORT"],
  ["us-drivers-license", "USLICENSE"],
  ["us-npi", "NPI"],
  ["us-dea-number", "DEA"],
  ["us-mbi", "MBI"],
  ["uk-nino", "NINO"],
  ["uk-nhs-number", "NHS"],
  ["uk-utr", "UTR"],
  ["uk-vat-number", "UKVAT"],
  ["uk-driving-licence", "UKLICENCE"],
  ["uk-passport", "UKPASSPORT"],
  ["uk-sort-code-account", "SORTCODE"],
  ["uk-vehicle-registration", "UKVEHICLE"],
  ["in-aadhaar", "AADHAAR"],
  ["in-aadhaar-vid", "AADHAARVID"],
  ["in-pan", "PAN"],
  ["in-gstin", "GSTIN"],
  ["in-voter-id", "VOTERID"],
  ["in-passport", "INPASSPORT"],
  ["in-driving-licence", "INLICENCE"],
  ["in-vehicle-registration", "INVEHICLE"],
  ["in-bank-account", "INACCOUNT"],
  ["in-ifsc", "IFSC"],
  ["in-upi-id", "UPI"],
  ["in-tan", "TAN"],
  ["in-uan", "UAN"],
  ["in-abha-number", "ABHA"],
  ["ca-sin", "SIN"],
  ["ca-business-number", "CABN"],
  ["ca-bc-phn", "PHN"],
  ["ca-bank-account", "CAACCOUNT"],
  ["ca-passport", "CAPASSPORT"],
  ["ca-drivers-licence", "CALICENCE"],
  ["au-tfn", "TFN"],
  ["au-abn", "ABN"],
  ["au-acn", "ACN"],
  ["au-medicare-number", "MEDICARE"],
  ["au-bank-account", "AUACCOUNT"],
  ["au-passport", "AUPASSPORT"],
  ["au-drivers-licence", "AULICENCE"],
  ["bic", "BIC"],
  ["lei", "LEI"],
  ["isin", "ISIN"],
  ["cusip", "CUSIP"],
  ["crypto-wallet-address", "WALLET"],
  ["us-court-case-number", "CASE"],
  ["mac-address", "MAC"],
  ["imei", "IMEI"],
  ["us-provider-tax-id", "PROVIDERTAX"],
  ["health-insurance-member-id", "MEMBERID"],
  ["insurance-claim-number", "CLAIM"],
  ["prescription-number", "RX"],
]);

/** Codes that only custom types whose own letters can't be used get: `TYPE` followed by letters. */
const isReserved = (code: string) => /^TYPE[A-Z]+$/.test(code);

/** 1 is A, 26 is Z, 27 is AA, and so on. */
function lettersOf(n: number): string {
  let letters = "";
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  return letters;
}

/**
 * A new custom type's code: its name's letters A to Z in capitals, cut to sixteen; else, when
 * fewer than two are left or the result is taken or reserved, the first free of `TYPEA` to
 * `TYPEZ`, then `TYPEAA` onwards.
 */
function customCode(name: string, taken: ReadonlySet<string>): string {
  const letters = name.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 16);
  if (letters.length >= 2 && !taken.has(letters) && !isReserved(letters)) return letters;
  for (let n = 1; ; n++) {
    const code = `TYPE${lettersOf(n)}`;
    if (!taken.has(code)) return code;
  }
}

/** A value's identity: its key and its type. */
export interface Identity {
  readonly type: MarkType;
  readonly key: string;
}

/** One stand-in given: never changed or removed. `text` is what it restores to. */
export interface StandInRecord extends Identity {
  readonly standIn: StandIn;
  readonly text: string;
}

/** A value written with another record's stand-in. */
export interface StandInLink extends Identity {
  readonly standIn: StandIn;
}

/** Every stand-in the project has given, in the order given, and its links. `given` only grows. */
export interface StandInTable {
  readonly given: readonly StandInRecord[];
  readonly links: readonly StandInLink[];
}

export const emptyTable: StandInTable = { given: [], links: [] };

const sameValue = (a: Identity, b: Identity) => a.type === b.type && a.key === b.key;
export const identityOf = ({ type, key }: Identity) => JSON.stringify([type, key]);
const codeOf = (record: StandInRecord) => parseStandIn(record.standIn)?.code;

/** What a value is written with: its link's stand-in, else its own record's; undefined before it is given one. */
export const writtenWith = (table: StandInTable, value: Identity): StandIn | undefined =>
  table.links.find((link) => sameValue(link, value))?.standIn ?? table.given.find((record) => sameValue(record, value))?.standIn;

/** Each text written with `standIn`: its own record's, then that of every value linked to it. */
export function spellings(table: StandInTable, standIn: StandIn): string[] {
  const own = table.given.find((record) => record.standIn === standIn);
  if (own === undefined) return [];
  const linked = table.links.filter((link) => link.standIn === standIn).flatMap((link) => table.given.find((record) => sameValue(record, link))?.text ?? []);
  return [own.text, ...linked];
}

/**
 * The code a type's stand-ins have: that of its records, so a custom type keeps the code its first
 * record fixed; else the built-in code, or a new custom one. Undefined for the type Redacted, and
 * for a type that is neither built in nor custom.
 */
export function typeCode(table: StandInTable, type: MarkType): string | undefined {
  const recorded = table.given.find((record) => record.type === type);
  if (recorded !== undefined) return codeOf(recorded);
  const builtIn = builtInCodes.get(type);
  if (builtIn !== undefined) return builtIn;
  const name = customTypeName(type);
  if (name === undefined) return undefined;
  const taken = new Set([...builtInCodes.values(), ...table.given.flatMap((record) => codeOf(record) ?? [])]);
  return customCode(name, taken);
}

/** The highest number given with `code`, plus one. */
export const nextNumber = (table: StandInTable, code: string): number =>
  table.given.reduce((highest, record) => {
    const parsed = parseStandIn(record.standIn);
    return parsed?.code === code ? Math.max(highest, parsed.number) : highest;
  }, 0) + 1;

/**
 * The table with a record for each of `values` that has none, given in the order of `values`.
 * A value with no code, of the type Redacted, gets none; so does one whose next number would
 * pass the safe integers, which only a hand-edited table could reach. Records already given are
 * kept as they are, whether or not their values are asked for, so a value asked for again is
 * written with the stand-in it had. The same table when nothing is new.
 */
export function give(table: StandInTable, values: readonly Omit<StandInRecord, "standIn">[]): StandInTable {
  const given = [...table.given];
  const known = new Set(given.map(identityOf));
  const codes = new Map<MarkType, string | undefined>();
  const numbers = new Map<string, number>();
  for (const { type, key, text } of values) {
    if (known.has(identityOf({ type, key }))) continue;
    const code = codes.has(type) ? codes.get(type) : typeCode({ ...table, given }, type);
    codes.set(type, code);
    if (code === undefined) continue;
    const number = numbers.get(code) ?? nextNumber({ ...table, given }, code);
    const standIn = `${code}_${number}`;
    if (!isStandIn(standIn)) continue;
    given.push({ standIn, type, key, text });
    numbers.set(code, number + 1);
    known.add(identityOf({ type, key }));
  }
  return given.length === table.given.length ? table : { ...table, given };
}
