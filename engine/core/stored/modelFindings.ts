// A document's model stage files as this build reads them (docs/designs/model-stage.md, Technical
// Plan, section 8). Their paths are `findings.ts:modelFindingsFiles`.
import type { ModelRunRecord } from "../../model/detection";
import type { DocumentId } from "../../model/project";
import type { Store } from "../../storage/store";
import type { FindingsState } from "../formats/findings";
import { parseModelHits, parseModelRun, type ModelHits } from "../formats/modelFindings";
import { modelFindingsFiles, readParsed, readReview } from "./findings";

/** A document's model stage files as this build reads them, as `StoredFindings` has the pattern stage's. */
export interface StoredModelFindings {
  readonly isUnreadable: boolean;
  readonly hits: ModelHits | undefined;
  readonly state: FindingsState | undefined;
  readonly record: ModelRunRecord | undefined;
}

export async function readModelFindings(store: Store, readerFolder: string, document: DocumentId): Promise<StoredModelFindings> {
  const files = modelFindingsFiles(readerFolder, document);
  const [review, record] = await Promise.all([readReview(store, files, parseModelHits), readParsed(store, files.run, parseModelRun)]);
  return { ...review, record };
}
