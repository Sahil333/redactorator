import type { AllowancePort, Engine, IncomingFile, Session } from "../api/facade";
import type { EngineState, Problem } from "../api/state";
import { modelStageRunning } from "../model/detection";
import type { HeldFile } from "../model/project";
import { detectionClient } from "./detect-client/client";
import { modelClient } from "./detect-client/modelClient";
import { createDispatcher } from "./dispatcher";
import { intake, intakeOpened, type OnDocument } from "./intake";
import type { LibraryChange } from "./library/changes";
import { createLibrary, type FirstStore } from "./library/facade";
import { can } from "./library/gate";
import { firstLibrary, library, type LibraryParts } from "./library/slices";
import { modelStoreClient } from "./model-store/client";
import { ocrClient } from "./ocr-client/client";
import { firstModel, model, startsByItself, type ModelChange, type ModelPart } from "./model-store/slice";
import { pdfClient, type WorkerStatus } from "./pdf-client/client";
import type { ImageCodec, LoadRuler, LockPort, WorkerChannel } from "./ports";
import { restoreClient } from "./restore-client/client";
import { sessionProblems, problems } from "./problems";
import type { SessionChange } from "./session/changes";
import type { OpenSession, SessionHost } from "./session/facade";
import { sessionState } from "./session/selectors";
import { session as sessionParts } from "./session/slices";

/** The engine root's state: the published state's parts, with what stays inside. */
interface Root {
  readonly revision: number;
  readonly worker: EngineState["worker"];
  readonly problems: readonly Problem[];
  readonly library: LibraryParts;
  readonly model: ModelPart;
  readonly session: OpenSession | undefined;
}

type Change =
  | LibraryChange
  | { readonly type: "workerChanged"; readonly worker: EngineState["worker"] }
  | { readonly type: "model"; readonly change: ModelChange }
  /** A change to the Session `from`'s part of the state. */
  | { readonly type: "session"; readonly from: Session; readonly change: SessionChange };

/** A change to the open Session's part of the state, and the problems it raises or clears. */
function reduceSession(root: Root, { from, change }: Extract<Change, { readonly type: "session" }>, revision: number): Root {
  const open = root.session;
  // Work a closed Session started never lands in the project open after it.
  if (open?.session !== from) return root;
  const parts = sessionParts(open.parts, change);
  const raised = sessionProblems(root.problems, change, revision);
  if (parts === open.parts && raised === root.problems) return root;
  return { ...root, revision, problems: raised, session: parts === open.parts ? open : { ...open, parts } };
}

function reduce(root: Root, change: Change): Root {
  const revision = root.revision + 1;
  if (change.type === "session") return reduceSession(root, change, revision);
  if (change.type === "model") return { ...root, revision, model: model(root.model, change) };
  const next =
    change.type === "workerChanged"
      ? { ...root, worker: change.worker }
      : {
          ...root,
          problems: problems(root.problems, change, revision),
          library: library(root.library, change),
          model: model(root.model, change),
          session: change.type === "opened" ? change.session : change.type === "closed" ? undefined : root.session,
        };
  const same =
    next.worker === root.worker && next.problems === root.problems && next.library === root.library && next.model === root.model && next.session === root.session;
  return same ? root : { ...next, revision };
}

function publish(root: Root): EngineState {
  const { list, place, settings } = root.library;
  return {
    revision: root.revision,
    worker: root.worker,
    problems: root.problems,
    library: {
      place: place.place,
      phase: place.phase,
      settings: settings.settings,
      ...(settings.creating === undefined ? {} : { creating: settings.creating }),
      can: can(root),
      ...(list.projects === undefined ? {} : { projects: list.projects }),
    },
    model: root.model.state,
    ...(root.session === undefined
      ? {}
      : { session: sessionState({ worker: root.worker, settings: settings.settings, model: root.session.hasDemoModel ? { is: "ready" } : root.model.state, parts: root.session.parts }, root.session.folder) }),
  };
}

const workerOf = ({ state, error }: WorkerStatus): EngineState["worker"] => (error === undefined ? { status: state } : { status: state, error });

/**
 * Builds the engine root: the PDF-worker client over the worker `startPdfWorker` makes, started
 * when a project opens or a request first needs it, with the host's image `codec` for image files and its `ruler` for texts, the detection client over the
 * workers `startDetectionWorker` makes, the restore client over those `startRestoreWorker` makes,
 * the model client over the workers `startModelWorker` makes, the model-store client over the
 * download worker `startFetchWorker` makes, the OCR client over the workers `startOcrWorker`
 * makes, and the Library over the first store. Intake, adding
 * and importing draw on the account's `allowance`. No Session is open.
 */
export function createEngine(
  start: FirstStore & {
    readonly startPdfWorker: () => WorkerChannel;
    readonly startDetectionWorker: () => WorkerChannel;
    readonly startModelWorker: () => WorkerChannel;
    readonly startRestoreWorker: () => WorkerChannel;
    readonly startFetchWorker: () => WorkerChannel;
    readonly startOcrWorker: () => WorkerChannel;
    readonly lock: LockPort;
    readonly allowance: AllowancePort;
    readonly codec: ImageCodec;
    readonly ruler: LoadRuler;
    /** The build's name, which each version records: its commit id, or "development". */
    readonly build: string;
  },
): Engine {
  const client = pdfClient(start.startPdfWorker);
  const root: Root = { revision: 0, worker: { status: "unstarted" }, problems: [], library: firstLibrary, model: firstModel, session: undefined };
  const dispatcher = createDispatcher(root, reduce);
  const models = modelStoreClient(start.startFetchWorker, {
    state: () => dispatcher.getState().model.state,
    dispatch: (change) => dispatcher.dispatch({ type: "model", change }),
    inUse: () => modelStageRunning(dispatcher.getState().session?.parts.detection.values() ?? []),
  });
  // Once the stored settings have been read, and whenever they, the open project's own choice or the model's state change.
  dispatcher.subscribe(() => {
    const { model: part, library, session: open } = dispatcher.getState();
    // The demo project's choice is answered by its own model.
    const own = open?.hasDemoModel ? undefined : open?.parts.record.present.project.model;
    if (startsByItself(part, [library.settings.settings, own])) models.download(false);
  });
  const { allowance } = start;
  /** Intake over the PDF worker within the allowance's budget; `held`, an open project's removed files, take their old ids. */
  const take = (files: readonly IncomingFile[], held: readonly HeldFile[], onDocument?: OnDocument) =>
    intake(files, { client, codec: start.codec, ruler: start.ruler }, allowance.budget(), dispatcher.getState().library.settings.settings.ocr, held, onDocument);
  const takeOpened: SessionHost["intakeOpened"] = (files, password, held) =>
    intakeOpened(files, password, { client, codec: start.codec, ruler: start.ruler }, allowance.budget(), dispatcher.getState().library.settings.settings.ocr, held);
  // The open Session's reading queue checks the setting `ocr` whenever it changes (docs/designs/ocr-and-images.md, T6).
  let ocrSetting = dispatcher.getState().library.settings.settings.ocr;
  dispatcher.subscribe(() => {
    const { library, session: open } = dispatcher.getState();
    if (library.settings.settings.ocr === ocrSetting) return;
    ocrSetting = library.settings.settings.ocr;
    open?.ocrSettingChanged();
  });
  const session: SessionHost = {
    state() {
      const { worker, library, model: part, session: open } = dispatcher.getState();
      return { worker, settings: library.settings.settings, model: part.state, session: open };
    },
    dispatch: (from, change, ...effects) => dispatcher.dispatch({ type: "session", from, change }, ...effects),
    client,
    codec: start.codec,
    ruler: start.ruler,
    // One client for every Session: one Session is open at a time, and a closing Session stops
    // the client, which ends its worker, so no worker is handed to the next project.
    detection: detectionClient(start.startDetectionWorker),
    // The model client starts a worker for each model stage and ends it with the stage; a closing Session stops it.
    model: modelClient(start.startModelWorker),
    checkModel: () => models.check(),
    // The same for restore: a closing Session stops it, which ends its worker.
    restore: restoreClient(start.startRestoreWorker),
    // The OCR client starts its worker for a reading or a layer step, and the Session ends it when its queue is empty or it closes.
    ocr: ocrClient(start.startOcrWorker),
    intake: take,
    intakeOpened: takeOpened,
    build: start.build,
    allowance,
    addCustomType: (name) => addCustomType(name),
  };
  const { library: facade, addCustomType } = createLibrary(
    { state: dispatcher.getState, dispatch: dispatcher.dispatch, lock: start.lock, allowance, intake: (files, onDocument) => take(files, [], onDocument), session },
    start,
  );
  client.onStatus((status) => dispatcher.dispatch({ type: "workerChanged", worker: workerOf(status) }));
  // The workbench needs the worker; the projects page starts it only to make a project of chosen files.
  dispatcher.subscribe(() => {
    if (dispatcher.getState().session !== undefined) client.start();
  });

  let publishedFrom = dispatcher.getState();
  let published = publish(publishedFrom);
  return {
    getState() {
      const now = dispatcher.getState();
      if (now !== publishedFrom) {
        publishedFrom = now;
        published = publish(now);
      }
      return published;
    },
    subscribe: dispatcher.subscribe,
    library: facade,
    session: () => dispatcher.getState().session?.session,
    model: {
      download: () => models.download(true),
      remove: models.remove,
      progress: models.progress,
      subscribeProgress: models.subscribeProgress,
    },
  };
}
