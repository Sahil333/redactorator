// Restore into the addresses of an AI's PDF's links (docs/designs/pseudonyms-and-restore.md,
// Technical Plan, section 7, "Form fields and link addresses", and decision 57). Only a link
// annotation's URI action to a mailto:, http: or https: address is read.
import type * as mupdf from "mupdf";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import { findStandIns, type RestoreRecord } from "../../model/restore";
import { withPdfPage } from "../text";

/** A link to restore: the page, which URI link of the page it is in the order of its annotations, its new address, and how many stand-ins that restores. */
export interface LinkAddress {
  readonly page: PageIndex;
  readonly link: number;
  readonly address: string;
  readonly count: number;
}

/**
 * How far into `address` a stand-in is left: the scheme of a mailto: address, or the scheme and
 * the host of a web address, where a value would name another site. Undefined for any other address.
 */
function headOf(address: string): number | undefined {
  if (/^mailto:/i.test(address)) return "mailto:".length;
  return /^https?:\/\/[^/?#]*/i.exec(address)?.[0].length;
}

/**
 * `value` as it is written into an address: in UTF-8, each byte that is not a letter A to Z, a
 * digit, `-`, `.`, `_`, `~` or `@` as `%` and two hex digits. A space becomes `%20`, and nothing in
 * a value can split the address into parts. Undefined for a value that is not well-formed Unicode.
 */
function inAddress(value: string): string | undefined {
  if (!value.isWellFormed()) return undefined;
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replaceAll("%40", "@");
}

/** `address` with each stand-in of `records` after its head restored, and how many. */
function restored(address: string, records: readonly RestoreRecord[]): { readonly address: string; readonly count: number } {
  const head = headOf(address);
  if (head === undefined) return { address, count: 0 };
  let written = "";
  let from = 0;
  let count = 0;
  for (const { start, end, record } of findStandIns(address, records)) {
    const value = inAddress(record.text);
    if (start < head || value === undefined) continue;
    written += address.slice(from, start) + value;
    from = end;
    count += 1;
  }
  return { address: written + address.slice(from), count };
}

/** The URI action of each link annotation of a page, in the order of its annotations; undefined for a link with another action. */
function uriActions(page: mupdf.PDFPage): (mupdf.PDFObject | undefined)[] {
  const annotations = page.getObject().get("Annots");
  if (!annotations.isArray()) return [];
  return Array.from({ length: annotations.length }, (_, at) => annotations.get(at))
    .filter((annotation) => annotation.get("Subtype").asName() === "Link")
    .map((annotation) => {
      const action = annotation.get("A");
      return action.isDictionary() && action.get("S").asName() === "URI" && action.get("URI").isString() ? action : undefined;
    });
}

/** The links of `document` whose address holds a stand-in of `records` past its head. */
export function linksIn(document: mupdf.PDFDocument, records: readonly RestoreRecord[]): LinkAddress[] {
  return Array.from({ length: document.countPages() }, (_, index) => index).flatMap((page) => {
    if (!isPageIndex(page)) return [];
    return withPdfPage(document, page, (loaded) =>
      uriActions(loaded).flatMap((action, link) => {
        if (action === undefined) return [];
        const { address, count } = restored(action.get("URI").asString(), records);
        return count > 0 ? [{ page, link, address, count }] : [];
      }),
    );
  });
}

/** Writes each link's new address into its URI action. */
export function writeLinks(document: mupdf.PDFDocument, links: readonly LinkAddress[]): void {
  for (const [index, onPage] of Map.groupBy(links, ({ page }) => page)) {
    withPdfPage(document, index, (page) => {
      const actions = uriActions(page);
      for (const { link, address } of onPage) actions[link]?.put("URI", document.newString(address));
    });
  }
}

/** The links of `links` whose address in `restored` does not read back as written. */
export function linkFailures(restored: mupdf.PDFDocument, links: readonly LinkAddress[]): Set<LinkAddress> {
  const failed = new Set<LinkAddress>();
  for (const [index, onPage] of Map.groupBy(links, ({ page }) => page)) {
    const actions = withPdfPage(restored, index, (page) => uriActions(page).map((action) => action?.get("URI").asString()));
    for (const each of onPage) if (actions[each.link] !== each.address) failed.add(each);
  }
  return failed;
}
