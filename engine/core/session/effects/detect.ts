import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { profilePacks, stages, type ModelRunRecord, type Profile, type RunRecord, type Stage } from "../../../model/detection";
import { searchedPages } from "../../../model/edges";
import type { DetectionErrorCode } from "../../../model/errors";
import type { Hit } from "../../../model/findings";
import type { PageIndex } from "../../../model/geometry";
import { modelKinds } from "../../../model/kinds";
import { keyOf } from "../../../model/match";
import { modelSpec, type KindId } from "../../../model/modelSpec";
import { joined, type DocumentId, type ProjectDocument } from "../../../model/project";
import type { PageText, Picture } from "../../../model/document";
import type { DetectionClient } from "../../detect-client/client";
import type { ModelClient } from "../../detect-client/modelClient";
import { modelRunOf, type EndedModel, type ModelHits } from "../../formats/modelFindings";
import { pagesWithPictures, readOcrPages, unreadOf, type PagesNotRead } from "../../stored/ocr";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import type { FindingsReview } from "./findings";
import { storedReading, type ReadingSource } from "./readings";

/**
 * What a run of Auto mode uses: the Session's gate, its project's stored page texts, how changes
 * land, the detection and model clients, the findings review it tells of a run that starts and
 * hands each ended stage to, and what to do after a model stage found the stored model at fault.
 */
interface DetectionHost {
  readonly source: ReadingSource;
  /** `stage` "patterns" asks for a run of the pattern stage alone, which the model's state does not refuse. */
  allowed(command: "run" | "stop", document?: DocumentId, stage?: "patterns"): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly client: DetectionClient;
  readonly model: ModelClient;
  readonly findings: Pick<FindingsReview, "settleBefore" | "started" | "ended" | "modelStarting" | "modelRead" | "modelEnded">;
  /** Has the stored model's pieces checked against their hashes. */
  checkModel(): void;
  /**
   * The OCR worker and the model worker are never alive together (docs/designs/ocr-and-images.md,
   * T17): `modelStarting` resolves once no OCR worker is alive, and none starts until `modelEnded`.
   */
  readonly heavy: { modelStarting(): Promise<void>; modelEnded(): void };
}

type Pages = Parameters<DetectionClient["run"]>[0]["pages"];
type Ended = Awaited<ReturnType<DetectionClient["run"]>>;
type ModelEnded = Awaited<ReturnType<ModelClient["run"]>>;

const done: Result<void> = { ok: true, value: undefined };
const noProfile: Result<never> = { ok: false, error: { code: "no-profile" } };
// The clients resolve every run; a rejection is a fault in one, and ends the stage as the worker failing would.
const failed: Ended = { ended: "failed", code: "detector-failed", packs: [] };
const modelFailed: ModelEnded = { ended: "detector-failed" };
// A model stage whose worker never starts: Stop came first, or a queued write did not land.
const modelNotStarted: ModelEnded = { ended: "stopped" };

/** The model stage's codes that may mean a stored piece is missing or wrong, so the pieces are checked (docs/designs/model-stage.md, CUJ 15). */
const checkedAfter = new Set<DetectionErrorCode>(["model-missing", "model-damaged", "self-test-failed"]);

/**
 * `document`'s page texts as this build stored them, each page as the characters the client
 * sends, and its pictures. Missing or damaged texts start the update that prepares the document again.
 */
async function storedPages(source: ReadingSource, document: ProjectDocument): Promise<Result<{ readonly texts: readonly PageText[]; readonly pages: Pages; readonly pictures: readonly (readonly Picture[])[] }>> {
  const read = await storedReading(source, document);
  if (read.ok) {
    const { pages: texts, pictures = [] } = read.value;
    return { ok: true, value: { texts, pages: searchedPages(texts), pictures } };
  }
  if (read.error.code === "busy-updating") source.unavailable();
  return read;
}

/** `document`'s pages with pictures that OCR gave no words, from its stored words (docs/designs/ocr-and-images.md, section 16). */
async function unreadIn({ store, folder }: ReadingSource, document: DocumentId, pictures: readonly (readonly Picture[])[]): Promise<PagesNotRead> {
  const withPictures = pagesWithPictures(pictures);
  const stored = withPictures.length === 0 ? new Map() : await readOcrPages(store, folder, document, withPictures).catch(() => new Map());
  return unreadOf(stored, withPictures);
}

function hitsPerRule(hits: readonly Hit[]): RunRecord["hitsPerRule"] {
  const counts = new Map<string, number>();
  for (const { rule } of hits) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  return Object.fromEntries(counts);
}

/** The values the pattern stage found in this run, which the model stage leaves out: their keys, and the places of its hits. */
const ownedBy = (hits: readonly Hit[]): ModelHits["owned"] => ({
  keys: [...new Set(hits.map(({ text }) => keyOf(text)))],
  places: hits.map(({ page, start, end }) => ({ page, start, end })),
});

/** How a model stage ended, as its record says it. */
const endingOf = (ended: ModelEnded["ended"]): Pick<ModelRunRecord, "ended" | "code"> =>
  ended === "finished" || ended === "stopped" ? { ended } : { ended: "failed", code: ended };

/**
 * The run in progress: its document, the stage running, and whether Stop was pressed, which also
 * keeps a model stage that is about to start from starting, and settles `stopping`; and the
 * document's pages not read, which the run's end names again.
 */
interface Going {
  readonly document: DocumentId;
  readonly run: string;
  readonly unread: PagesNotRead;
  readonly stopping: PromiseWithResolvers<void>;
  stage: Stage;
  stopped: boolean;
}

/** Stop was pressed on `run`, or the Session closes. */
function stopRun(run: Going): void {
  run.stopped = true;
  run.stopping.resolve();
}

/**
 * Runs of Auto mode, behind the gate: one at a time in a project, each searching one document's
 * stored page texts page by page, first in the detection worker and then, when the settings ask
 * for the model, in a model worker of its own (docs/designs/model-stage.md, Technical Plan,
 * section 2). The pages that answered keep their hits however a stage ends. `end` stops a run and
 * ends its worker, as the Session closes, and resolves once that run has ended.
 */
export function detectionOf({ source, allowed, dispatch, change, client, model, findings, checkModel, heavy }: DetectionHost): Session["detection"] & { end(): Promise<void> } {
  let underWay: Promise<void> = Promise.resolve();
  let going: Going | undefined;

  /** The pattern stage: its hits, and its record once it has ended. */
  async function patterns(document: DocumentId, run: string, profile: Profile, pages: Pages): Promise<{ readonly record: RunRecord; readonly hits: readonly Hit[] }> {
    const stage = "patterns";
    const hits: Hit[] = [];
    const searched = new Set<PageIndex>();
    let errors = 0;
    let answering = true;
    const result = await client
      .run({
        packs: profilePacks(profile),
        pages,
        onPage(page) {
          if (!answering) return;
          for (const each of page.hits) hits.push(each);
          errors += page.errors;
          searched.add(page.page);
          dispatch({ type: "pageSearched", document, stage, ...page });
        },
      })
      .catch(() => failed);
    answering = false;
    const notSearched = pages.flatMap(({ index }) => (searched.has(index) ? [] : [index]));
    return { record: { run, ...result, profile, pages: pages.length, notSearched, hitsPerRule: hitsPerRule(hits), errors }, hits };
  }

  /**
   * The model stage, after a pattern stage that finished: its hits file is written with what the
   * pattern stage owns, and its worker starts only once every queued write has landed (T24). Each
   * page's answer is saved as it arrives.
   */
  async function readModel(run: Going, kinds: readonly KindId[], pages: Pages, owned: ModelHits["owned"]): Promise<void> {
    const { document } = run;
    let stored: ModelHits = { run: run.run, specId: modelSpec.id, owned, pages: pages.length, read: [], hits: [], dropped: 0 };
    const written = await findings.modelStarting(document, stored);
    let answering = true;
    const read = () =>
      model
        .run({
          kinds,
          pages,
          onReady(specId, threads) {
            if (!answering) return;
            stored = { ...stored, specId, threads };
            dispatch({ type: "modelLoaded", document });
          },
          onPage(page, hits, dropped) {
            if (!answering) return;
            stored = { ...stored, read: [...stored.read, page], hits: [...stored.hits, ...hits], dropped: stored.dropped + dropped };
            findings.modelRead(document, stored, pages);
            dispatch({ type: "pageSearched", document, stage: "model", page, hits, errors: 0 });
          },
        })
        .catch(() => modelFailed);
    const result = written && !run.stopped ? await withoutOcr(run, read) : modelNotStarted;
    answering = false;
    const ending = endingOf(result.ended);
    const ended: EndedModel = { ...stored, ...(result.threads !== undefined && { threads: result.threads }), ...ending };
    const record = modelRunOf(ended);
    // The review opens before the run ends, so the app sees it as the run gives way to it; the run
    // ends however that goes, so no fault leaves the document locked.
    try {
      findings.modelEnded(document, record, ended, pages);
    } finally {
      change({ type: "runEnded", document, stage: "model", record, unread: run.unread });
    }
    if (ending.code !== undefined && checkedAfter.has(ending.code)) checkModel();
  }

  /**
   * The model worker's stage, once no OCR worker is alive; the reading picks up when it ends (T17).
   * Stop pressed meanwhile, or the Session closing, ends the wait for the page in hand and starts no worker.
   */
  async function withoutOcr(run: Going, read: () => Promise<ModelEnded>): Promise<ModelEnded> {
    try {
      await Promise.race([heavy.modelStarting(), run.stopping.promise]);
      return run.stopped ? modelNotStarted : await read();
    } finally {
      heavy.modelEnded();
    }
  }

  /** One run: the pattern stage, then the model stage when `kinds` is given and the pattern stage finished. */
  async function search(document: DocumentId, profile: Profile, { texts, pages }: { readonly texts: readonly PageText[]; readonly pages: Pages }, kinds: readonly KindId[] | undefined, unread: PagesNotRead): Promise<void> {
    const run: Going = { document, run: crypto.randomUUID(), unread, stopping: Promise.withResolvers(), stage: "patterns", stopped: false };
    going = run;
    const has: readonly Stage[] = kinds === undefined ? ["patterns"] : stages;
    // The draft a run starts, and what each stage did in it, are kept as they are made.
    change({ type: "runStarted", document, stage: "patterns", run: run.run, pages: pages.length, stages: has });
    findings.started(document, texts);
    const { record, hits } = await patterns(document, run.run, profile, pages);
    const next = kinds !== undefined && record.ended === "finished" && !run.stopped ? "model" : undefined;
    change(next === undefined ? { type: "runEnded", document, stage: "patterns", record, unread } : { type: "runEnded", document, stage: "patterns", record, next });
    // A run handed on to the model stage is still going: the model stage ends it, whatever the pattern stage's review did.
    try {
      findings.ended(document, record, hits, pages);
    } finally {
      if (kinds !== undefined && next !== undefined) {
        run.stage = "model";
        await readModel(run, kinds, pages, ownedBy(hits));
      }
      if (going === run) going = undefined;
    }
  }

  return {
    async run(document, profile, options) {
      const alone = options?.patternsOnly === true ? "patterns" : undefined;
      const at = allowed("run", document, alone);
      if (!at.ok) return at;
      const { project } = at.value.parts.record.present;
      const chosen = profile ?? project.profile;
      const record = joined(project).find(({ id }) => id === document);
      if (chosen === undefined) return noProfile;
      if (record === undefined) return { ok: false, error: { code: "unknown-document" } };
      const stored = await storedPages(source, record);
      if (!stored.ok) return stored;
      const unread = await unreadIn(source, document, stored.value.pictures);
      // Another run, an approval or an update may have begun while the texts were read.
      const again = allowed("run", document, alone);
      if (!again.ok) return again;
      // The settings are read once, at the press: a change during the run does not affect it.
      const { settings } = again.value;
      const kinds = alone === undefined ? modelKinds(modelSpec, settings) : undefined;
      const settled = await findings.settleBefore(document, stored.value.texts);
      if (!settled.ok) return settled;
      // And while what the earlier run found was saved.
      const still = allowed("run", document, alone);
      if (!still.ok) return still;
      underWay = search(document, chosen, stored.value, kinds, unread);
      return done;
    },
    stop(document) {
      const at = allowed("stop", document);
      if (!at.ok) return at;
      const run = going;
      if (at.value.parts.detection.get(document)?.run.state !== "running" || run?.document !== document) return done;
      // Stop stops the stage that is running; the detection worker is kept between runs.
      stopRun(run);
      if (run.stage === "patterns") client.stop();
      else model.stop();
      return done;
    },
    end() {
      if (going !== undefined) stopRun(going);
      client.stop();
      model.stop();
      return underWay;
    },
  };
}
