// What a one value merge across files needs of the project (docs/designs/merge-across-files.md): the
// values its other documents hide, the stand-in a merge has, and the stand-ins that have gone out in
// the versions' kept files.
import type { Result } from "../../../api/errors";
import type { Kept, MergedStandIns, Session } from "../../../api/facade";
import { borrowedOf, otherValues, ownStandIn, sharedValues, type Spelled } from "../../../model/acrossFiles";
import { everyDocument, joined, type DocumentId, type Project } from "../../../model/project";
import { emptyTable, type StandIn } from "../../../model/standIns";
import type { Store } from "../../../storage/store";
import { readPseudonymisedFacts } from "../../stored/versions";
import type { SessionView } from "../gate";
import { settledDocument } from "../settled";
import type { KeptStandIns } from "../slices/standIns";

/** The stand-ins of each version's kept pseudonymised file, from its `pseudonymised.json`; those that can't be read are left out. */
export async function readKeptStandIns(store: Store, folder: string, project: Project): Promise<KeptStandIns> {
  const documents = everyDocument(project).map(async ({ id, versions }) => {
    const made = versions.filter(({ files }) => files.some(({ kind }) => kind === "pseudonymised"));
    const read = await Promise.all(
      made.map(async (version) => {
        const facts = await readPseudonymisedFacts(store, folder, id, version);
        return facts === undefined ? [] : [[version.number, facts.standIns.map(({ standIn }) => standIn)] as const];
      }),
    );
    return [id, new Map(read.flat())] as const;
  });
  return new Map(await Promise.all(documents));
}

/** The stand-ins that have gone out, in any version's kept file. */
const goneOut = ({ parts }: SessionView): ReadonlySet<StandIn> => new Set([...parts.standIns.kept.values()].flatMap((versions) => [...versions.values()].flat()));

const tableOf = ({ parts }: SessionView) => (parts.standIns.table === "unreadable" ? emptyTable : parts.standIns.table);

/** The one of `values` whose stand-in a merge of them borrows. */
export const borrowedIn = (view: SessionView, values: readonly Spelled[]): Spelled | undefined => borrowedOf(values, tableOf(view), goneOut(view));

/** The other documents whose last version's pseudonymised file has `standIn`. */
function keeping({ parts }: SessionView, document: DocumentId, standIn: StandIn): Kept["files"] {
  return joined(parts.record.present.project).flatMap(({ id, file, versions }) => {
    const last = versions.at(-1);
    const isKept = id !== document && last !== undefined && parts.standIns.kept.get(id)?.get(last.number)?.includes(standIn) === true;
    return isKept ? [{ document: id, file }] : [];
  });
}

const noStandIns: MergedStandIns = { standIns: new Map(), keeps: [] };

/** `review.elsewhere` and `review.standInsOf`. */
export function acrossOf(allowed: (command: "query", document: DocumentId) => Result<SessionView>): Pick<Session["review"], "elsewhere" | "standInsOf"> {
  return {
    elsewhere(document) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const { parts } = at.value;
      const { project } = parts.record.present;
      const settled = joined(project).map((each) => settledDocument(parts, each));
      const here = settled.find(({ id }) => id === document);
      return { ok: true, value: here === undefined ? [] : otherValues(settled.filter((each) => each !== here), here, sharedValues(project, here)) };
    },
    standInsOf(document, values) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const view = at.value;
      if (view.parts.mode === "redact") return { ok: true, value: noStandIns };
      const [table, out] = [tableOf(view), goneOut(view)];
      const all = values.flatMap((value) => {
        const standIn = ownStandIn(table, value);
        return standIn === undefined ? [] : [[value.key, standIn] as const];
      });
      // Of a value given twice, by two types, the first counts.
      const standIns = new Map(all.toReversed());
      const borrowed = borrowedOf(values, table, out);
      const standIn = borrowed && ownStandIn(table, borrowed);
      const keeps = [...new Set(all.map(([, each]) => each))].flatMap((each): Kept[] => {
        const files = each === standIn || !out.has(each) ? [] : keeping(view, document, each);
        return files.length === 0 ? [] : [{ standIn: each, files }];
      });
      return { ok: true, value: { standIns, keeps, ...(borrowed && standIn && { borrowed: { standIn, type: borrowed.type } }) } };
    },
  };
}
