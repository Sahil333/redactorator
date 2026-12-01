// The table of stand-ins' file, `.redactorator/stand-ins.json` (docs/designs/pseudonyms-and-restore.md,
// Technical Plan, section 3). It holds what a stand-in restores to, so a file this build can't
// be sure of is refused whole, never guessed at.
import { isName, isRecord, isText, parseAll } from "../../model/guards";
import { identityOf, isStandIn, parseStandIn, type StandInLink, type StandInRecord, type StandInTable } from "../../model/standIns";
import { versioned, type StoredFileProblem } from "./project";

const FORMAT = "redactorator-stand-ins";
// Raise the version only with a migration from every earlier one in the parser below.
const VERSION = 1;

/** The file's text. Each field is written in a fixed order, with no indentation, as the project record is, so its bytes are fixed. */
export const standInsJson = ({ given, links }: StandInTable): string =>
  JSON.stringify({
    format: FORMAT,
    version: VERSION,
    given: given.map(({ standIn, type, key, text }) => ({ standIn, type, key, text })),
    links: links.map(({ type, key, standIn }) => ({ type, key, standIn })),
  });

function parseRecord(value: unknown): StandInRecord | undefined {
  if (!isRecord(value)) return undefined;
  const { standIn, type, key, text } = value;
  return isStandIn(standIn) && isName(type) && isName(key) && isText(text) ? { standIn, type, key, text } : undefined;
}

function parseLink(value: unknown): StandInLink | undefined {
  if (!isRecord(value)) return undefined;
  const { type, key, standIn } = value;
  return isStandIn(standIn) && isName(type) && isName(key) ? { type, key, standIn } : undefined;
}

const hasRepeats = (values: readonly string[]) => new Set(values).size !== values.length;

/** Whether `given` names a stand-in or a value twice, or gives one type's stand-ins two codes. */
function givenRefused(given: readonly StandInRecord[]): boolean {
  if (hasRepeats(given.map(({ standIn }) => standIn)) || hasRepeats(given.map(identityOf))) return true;
  const codes = new Map<string, string | undefined>();
  return given.some(({ type, standIn }) => {
    const code = parseStandIn(standIn)?.code;
    if (codes.has(type) && codes.get(type) !== code) return true;
    codes.set(type, code);
    return false;
  });
}

/**
 * Whether `links` names a value twice, links a value with no record, links to a stand-in with no
 * record or of another type, or links to a stand-in whose own value is linked: links never chain.
 */
function linksRefused(links: readonly StandInLink[], given: readonly StandInRecord[]): boolean {
  if (hasRepeats(links.map(identityOf))) return true;
  const values = new Set(given.map(identityOf));
  const linked = new Set(links.map(identityOf));
  const byStandIn = new Map(given.map((record) => [record.standIn, record]));
  return links.some((link) => {
    const target = byStandIn.get(link.standIn);
    return !values.has(identityOf(link)) || target === undefined || target.type !== link.type || linked.has(identityOf(target));
  });
}

export function parseStandIns(text: string): StandInTable | StoredFileProblem {
  const stored = versioned(text, FORMAT, VERSION);
  if (typeof stored === "string") return stored;
  const given = parseAll(stored.data.given, parseRecord);
  const links = parseAll(stored.data.links, parseLink);
  if (given === undefined || links === undefined || givenRefused(given) || linksRefused(links, given)) return "damaged";
  return { given, links };
}
