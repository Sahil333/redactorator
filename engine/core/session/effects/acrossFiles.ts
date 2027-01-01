// What a one value merge across files needs of the project (docs/designs/merge-across-files.md): the
// values its other documents hide, which main spellings a merge can have, and the stand-ins that
// have gone out in the versions' kept files.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { mainChoice, mergesFor, otherValues, type MainChoice, type Spelled } from "../../../model/acrossFiles";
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

/** The main spellings a merge of `values` in `document` can have, by what has gone out and what the other documents merged. */
export function mainsIn({ parts }: SessionView, document: DocumentId, values: readonly Spelled[]): MainChoice {
  const { table, kept } = parts.standIns;
  const { others } = mergesFor(parts.record.present.project, { id: document, oneValues: [] });
  const out = new Set([...kept.values()].flatMap((versions) => [...versions.values()].flat()));
  return mainChoice(values, others, table === "unreadable" ? emptyTable : table, out);
}

/** The files but `document`'s whose last version's pseudonymised file has `standIn`. */
function keeping({ parts }: SessionView, document: DocumentId, standIn: StandIn): string[] {
  return joined(parts.record.present.project).flatMap(({ id, file, versions }) => {
    const last = versions.at(-1);
    return id !== document && last !== undefined && parts.standIns.kept.get(id)?.get(last.number)?.includes(standIn) === true ? [file] : [];
  });
}

/** `review.elsewhere` and `review.mains`. */
export function acrossOf(allowed: (command: "query", document: DocumentId) => Result<SessionView>): Pick<Session["review"], "elsewhere" | "mains"> {
  return {
    elsewhere(document) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const { parts } = at.value;
      const settled = joined(parts.record.present.project).map((each) => settledDocument(parts, each));
      const here = settled.find(({ id }) => id === document);
      return { ok: true, value: here === undefined ? [] : otherValues(settled.filter((each) => each !== here), here) };
    },
    mains(document, values) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const choice = mainsIn(at.value, document, values);
      if (at.value.parts.mode === "redact") return { ok: true, value: { ...choice, options: choice.options.map(({ key, text, type }) => ({ key, text, type })), keeps: [] } };
      const standIns = choice.isSettled ? [...new Set(choice.options.flatMap(({ standIn }) => standIn ?? []))] : [];
      const keeps = standIns.flatMap((standIn) => {
        const [first, ...rest] = keeping(at.value, document, standIn);
        return first === undefined ? [] : [{ standIn, files: [first, ...rest] as const }];
      });
      return { ok: true, value: { ...choice, keeps } };
    },
  };
}
