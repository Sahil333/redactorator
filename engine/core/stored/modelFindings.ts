// A document's model stage files as this build reads them (docs/designs/model-stage.md, Technical
// Plan, section 8). Their paths are `findings.ts:modelFindingsFiles`.
import type { ModelRunRecord } from "../../model/detection";
import type { DocumentId } from "../../model/project";
import type { Store } from "../../storage/store";
import { parseState, type FindingsState } from "../formats/findings";
import { parseModelHits, parseModelRun, type ModelHits } from "../formats/modelFindings";
import { modelFindingsFiles, readParsed, type FindingsFormat } from "./findings";

/** A document's model stage files as this build reads them; each is undefined when it is missing, or this build can't read it. */
export interface StoredModelFindings {
  readonly hits: ModelHits | undefined;
  readonly state: FindingsState | undefined;
  readonly record: ModelRunRecord | undefined;
}

/** The model stage's hits file of `document` in `readerFolder`, when this build can read it. */
export const readModelHits = (store: Store, readerFolder: string, document: DocumentId, format: FindingsFormat = "4"): Promise<ModelHits | undefined> =>
  readParsed(store, modelFindingsFiles(readerFolder, document, format).hits, parseModelHits);

export async function readModelFindings(store: Store, readerFolder: string, document: DocumentId): Promise<StoredModelFindings> {
  const files = modelFindingsFiles(readerFolder, document);
  const [hits, state, record] = await Promise.all([readModelHits(store, readerFolder, document), readParsed(store, files.state, parseState), readParsed(store, files.run, parseModelRun)]);
  return { hits, state, record };
}
