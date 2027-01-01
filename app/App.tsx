import { useEffect, useEffectEvent, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";
import type { EngineError, Refusal } from "../engine/api/errors";
import type { Engine, IncomingFile, Library, Session } from "../engine/api/facade";
import type { EngineState, ProjectSummary } from "../engine/api/state";
import { joined } from "../engine/model/project";
import { createBrowserEngine } from "../engine/host-browser/createBrowserEngine";
import type { Store } from "../engine/storage/store";
import { useLeaveStep, useSignedIn } from "./account/AccountGate";
import { rememberOpenProject, takeOpenProject } from "./account/reopen";
import type { User } from "./account/state";
import { countLimit } from "./account/steps";
import type { LeaveStep } from "./account/useAccount";
import { errorText, folderProblemText } from "./errors";
import { focusHome, Home } from "./Home";
import { incomingFiles, pastedFile, type ChosenFile } from "./incomingFiles";
import { ProjectView } from "./ProjectView";
import { TourOffer, TourPlayer, TourStart, type TourEnd } from "./Tour";
import { demoChoices, demoFiles, demoName, demoPages, TourStopped, type Demo } from "./tourSteps";
import { UpdateReady } from "./UpdateReady";
import { engineStatus } from "./engineStatus";
import { useEngineError } from "./useEngineError";
import { useEngineState } from "./useEngineState";
import { useProblem } from "./useProblem";
import { useProjectsFolder } from "./useProjectsFolder";
import { pageFailures } from "./useMessages";

/** The build's name, which each version records: `deploy/release` hands the commit id as `VITE_BUILD`. */
const build: string = import.meta.env.VITE_BUILD ?? "development";

// Labelling mode, for building the evaluation dataset: open the app with ?label.
const labelling = new URLSearchParams(window.location.search).has("label");

// The open project is in the address, so Back and Forward move between it and the projects.
const PROJECT_HASH = "#project=";
/** The project id the address names, "" for an address that names one badly, or undefined for none. */
function projectInAddress(): string | undefined {
  if (!location.hash.startsWith(PROJECT_HASH)) return undefined;
  try {
    return decodeURIComponent(location.hash.slice(PROJECT_HASH.length));
  } catch {
    return "";
  }
}
const projectAddress = (id: string) => `${location.pathname}${location.search}${PROJECT_HASH}${encodeURIComponent(id)}`;
const homeAddress = () => `${location.pathname}${location.search}`;

/** How opening or leaving a project changes the browser's history. */
type Navigation = "push" | "replace" | "none";

function navigate(how: Navigation, address: string) {
  if (how === "push") history.pushState(null, "", address);
  if (how === "replace") history.replaceState(null, "", address);
}

/** Runs `onChange` when the user moves through history with Back or Forward. */
function useHistoryMoves(onChange: () => void) {
  const changed = useEffectEvent(onChange);
  useEffect(() => {
    const listener = () => changed();
    addEventListener("popstate", listener);
    return () => removeEventListener("popstate", listener);
  }, []);
}

/** A project to open once the projects are listed, and how opening it changes the address: "none" for the one the address names. */
interface Waiting {
  readonly id: string;
  readonly how: Navigation;
}

/**
 * Opens the project the address names, or else `remembered`, once the projects are listed and
 * none are moving into a folder; a project the list doesn't hold sends the address back to the
 * projects. Returns the function that reads the address, which only sets state, and whether a project
 * it found is still to open.
 */
function useAddressedProject(projects: readonly ProjectSummary[] | undefined, ready: boolean, open: (projectId: string, how: Navigation) => Promise<void>, isDemo: (projectId: string) => boolean) {
  const [waitingFor, setWaitingFor] = useState<Waiting | undefined>(undefined);
  const [opening, setOpening] = useState(false);
  const openWaiting = useEffectEvent(({ id, how }: Waiting, listed: readonly ProjectSummary[]) => {
    setWaitingFor(undefined);
    if (listed.some((entry) => "id" in entry && entry.id === id)) {
      setOpening(true);
      void open(id, how).finally(() => setOpening(false));
    } else navigate("replace", homeAddress());
  });
  useEffect(() => {
    if (waitingFor !== undefined && projects !== undefined && ready) openWaiting(waitingFor, projects);
  }, [waitingFor, projects, ready]);
  const openFromAddress = (remembered?: string) => {
    const id = projectInAddress();
    // The tour's demo is never opened as an ordinary project: one still there waits to be deleted.
    if (id !== undefined && isDemo(id)) navigate("replace", homeAddress());
    else if (id !== undefined) setWaitingFor({ id, how: "none" });
    // The address is made to name it, as if the person had opened it.
    else if (remembered !== undefined) setWaitingFor({ id: remembered, how: "replace" });
  };
  return { openFromAddress, isOpening: waitingFor !== undefined || opening };
}

/** The open project the app shows, with the files chosen with the ones that made it, which could not be added. */
interface Shown {
  readonly session: Session;
  readonly carried: readonly Refusal[];
}

/**
 * Opening a project, as a Session, and leaving it, kept in step with the address. `onOpened` runs
 * once a project opens. The address opens no project that `isDemo` says is the tour's.
 */
function useOpenProject(facade: Engine | undefined, state: EngineState | undefined, onOpened: () => void, isDemo: (projectId: string) => boolean) {
  const library = state?.library;
  const { openFromAddress, isOpening } = useAddressedProject(library?.projects, library?.phase === "ready", open, isDemo);
  // Set together with what the project takes as it starts, so it never starts without them.
  const [shown, setShown] = useState<Shown | undefined>(undefined);
  const session = state?.session !== undefined && facade?.session() === shown?.session ? shown?.session : undefined;

  function show(opened: Session, how: Navigation, carried: readonly Refusal[]) {
    setShown({ session: opened, carried });
    onOpened();
    navigate(how, projectAddress(opened.projectId));
  }

  async function open(projectId: string, how: Navigation) {
    if (facade === undefined) return;
    const result = await facade.library.projects.open(projectId);
    if (result.ok) show(result.value, how, []);
    else if (how !== "push") navigate("replace", homeAddress());
  }

  const leaving = useRef<Promise<boolean>>(undefined);

  async function close(opened: Session, how: Navigation): Promise<boolean> {
    if (!(await opened.close()).ok) return false;
    navigate(how, homeAddress());
    return true;
  }

  /** False, and the project stays open, when its changes could not be saved. A second leave waits for the one under way. */
  function leave(how: Navigation): Promise<boolean> {
    if (session === undefined) return Promise.resolve(true);
    leaving.current ??= close(session, how).finally(() => (leaving.current = undefined));
    return leaving.current;
  }

  /** Back or Forward: leave the open project if the address no longer names it, then open the one it names. */
  async function followAddress() {
    if (session !== undefined && projectInAddress() === session.projectId) return;
    if (session !== undefined && !(await leave("none"))) {
      navigate("push", projectAddress(session.projectId));
      return;
    }
    openFromAddress();
  }
  useHistoryMoves(() => void followAddress());

  return { session, carried: shown?.carried ?? [], openFromAddress, isOpening, open, show, leave };
}

/**
 * The projects being made or imported, which every way of leaving the app waits for, so none is cut
 * short. `track` follows one until it is over, and `over` waits for all followed so far.
 */
function useMaking() {
  const all = useRef<Promise<unknown>>(Promise.resolve());
  return {
    track<T>(work: Promise<T>): Promise<T> {
      all.current = Promise.all([all.current, work.catch(() => undefined)]);
      return work;
    },
    over: () => all.current,
  };
}

/** Makes chosen files into a project and opens it; the files that could not be added are listed on Home, or carried into the project. */
async function createProject(library: Library, files: readonly ChosenFile[], project: ReturnType<typeof useOpenProject>, user: User, onRefused: (refused: readonly Refusal[]) => void) {
  const result = await library.projects.create(incomingFiles(files));
  if (!result.ok) return;
  const { session, refused } = result.value;
  countLimit(user, refused.map(({ error }) => error));
  if (session === undefined) onRefused(refused);
  // Drawn at once, so that a leave that waited for the project finds it open.
  else flushSync(() => project.show(session, "push", refused));
}

/** Starts a project with a pasted text and opens it; or gives why it did not, and no project is made. */
async function startWithText(library: Library, text: string, name: string, project: ReturnType<typeof useOpenProject>, user: User): Promise<EngineError | undefined> {
  const result = await library.projects.create([pastedFile(text, name)]);
  if (!result.ok) return result.error;
  const { session, refused } = result.value;
  countLimit(user, refused.map(({ error }) => error));
  // Making or opening a project can fail with no word of the file.
  if (session === undefined) return refused[0]?.error ?? { code: "add-save-failed" };
  flushSync(() => project.show(session, "push", refused));
  return undefined;
}

/** Asks for one project's folder, say one copied from another computer, and copies it in. What went wrong is the app's problem, said as `user` is told it. */
async function importProject(library: Library, pick: () => Promise<Store | undefined>, problem: ReturnType<typeof useProblem>, making: ReturnType<typeof useMaking>, user: User) {
  let error: EngineError | undefined;
  try {
    const from = await pick();
    if (from === undefined) return;
    const result = await making.track(library.folders.importFrom(from));
    if (!result.ok) error = result.error;
  } catch {
    error = { code: "import-failed" };
  }
  if (error === undefined) return problem.drop();
  countLimit(user, [error]);
  const text = errorText(error, user.state === "visitor");
  if (text !== undefined) problem.raise(text);
}

/**
 * Registers the app's leave step, which first waits for a project being made or imported. Before a
 * visitor signs in, the open project is saved and stays open. Before the gate shows a page or
 * somebody else's app in place of the app, the open project is saved and closed, and the address no longer names it, so another
 * account's app does not open it. Left for anything but a sign-out, it opens again when this
 * account's app comes back. On a trip to payment, to Google or to a new release, `openProject` as last shown
 * stays on screen, unchanging and inert, while it is saved and closed and until the browser goes:
 * no projects page shows in between. It is held as the same element, so React does not render it
 * again. Returns the project to show, and whether it is held.
 */
function useLeaveStepHolding(project: ReturnType<typeof useOpenProject>, userId: User["id"], openProject: ReactElement | undefined, making: ReturnType<typeof useMaking>) {
  const [held, setHeld] = useState<ReactElement | undefined>(undefined);
  const leave: LeaveStep = async (why) => {
    if (why === "sign-in") return project.session?.flush() ?? true;
    if (why !== "sign-out" && project.session !== undefined) rememberOpenProject(userId, project.session.projectId);
    if (why === "trip") setHeld((current) => current ?? openProject);
    const left = await project.leave("replace");
    // Not saved, the project stays open, and shows its save problem.
    if (!left) setHeld(undefined);
    return left;
  };
  // The project waited for is open only in a later render than the one the step was asked in.
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useLeaveStep(async (why) => {
    await making.over();
    return latest.current(why);
  });
  return { shown: held ?? openProject, held: held !== undefined };
}

// The demo project of a tour under way, by user, kept while it lives: a project id, never
// anything from a document. A demo left by a closed tab is deleted at the next start.
const demoKey = (userId: User["id"]) => `tour-demo/${userId}`;

/** The tour's demo files, read once from the app's own built files, which the service worker keeps. */
const demoIncoming = demoFiles.map(({ name, address }, index): IncomingFile => {
  let kept: ArrayBuffer | undefined;
  return {
    name,
    // The app adds files in the order of their paths; the letter comes first.
    path: `${index}/${name}`,
    type: "application/pdf",
    async read() {
      if (kept === undefined) {
        const response = await fetch(address);
        if (!response.ok) throw new Error("A demo file could not be read");
        kept = await response.arrayBuffer();
      }
      // The engine takes the bytes it is given.
      return new Uint8Array(kept.slice());
    },
  };
});

const tourStopped = "The tour stopped. You can take it again from your account menu.";

/**
 * The tour (docs/designs/walkthrough.md): its offer, shown once on the projects page while an
 * account has not answered it, and never to a visitor; its start, from the offer or the account menu, which first leaves
 * an open project; its demo project, made with no claim on the allowance and deleted when the
 * tour ends or, left by a closed tab, at the next start; and its player.
 */
function useTour(
  facade: Engine | undefined,
  state: EngineState | undefined,
  project: ReturnType<typeof useOpenProject>,
  folderReady: boolean,
  { onStopped, onEnded }: { readonly onStopped: () => void; readonly onEnded: () => void },
) {
  const { user, allowance, setTour } = useSignedIn();
  const [touring, setTouring] = useState(false);
  // Whether the tour is still on as an await ends: one left meanwhile must not open its demo.
  const on = useRef(false);
  // The demo being made: a tour started again meanwhile waits until the one left has been removed.
  const making = useRef<Promise<void>>(undefined);
  const [demoShown, setDemoShown] = useState(false);

  async function removeDemo() {
    const demo = localStorage.getItem(demoKey(user.id));
    if (demo === null || facade === undefined) return;
    if (project.session?.projectId === demo && !(await project.leave("push"))) return;
    const removed = await facade.library.projects.remove(demo);
    if (removed.ok || !facade.getState().library.projects?.some((listed) => "id" in listed && listed.id === demo)) localStorage.removeItem(demoKey(user.id));
  }

  async function makeDemo() {
    if (facade === undefined) throw new TourStopped();
    const made = await allowance.granting(() => facade.library.projects.create(demoIncoming, demoPages));
    if (!made.ok || made.value.session === undefined) throw new TourStopped();
    const { session, refused } = made.value;
    // One of the files could not be read, or the tour was left meanwhile.
    if (refused.length > 0 || !on.current) {
      if ((await session.close()).ok) await facade.library.projects.remove(session.projectId);
      throw new TourStopped();
    }
    localStorage.setItem(demoKey(user.id), session.projectId);
    session.project.rename(demoName);
    session.choices.save(demoChoices);
    project.show(session, "push", []);
    setDemoShown(true);
  }

  const isDemoOpen = project.session !== undefined && project.session.projectId === localStorage.getItem(demoKey(user.id));

  function demo(): Demo | undefined {
    const session = project.session;
    const open = state?.session;
    const [letter, invoice] = open === undefined ? [] : joined(open.project);
    if (session === undefined || letter === undefined || invoice === undefined || localStorage.getItem(demoKey(user.id)) !== session.projectId) return undefined;
    return { session, letter: letter.id, invoice: invoice.id, isRunning: (document) => open?.detection.get(document)?.run.state === "running" };
  }

  /** Puts both documents back as they were when the demo was made: taken out and added again, under their old ids, with no claim. */
  async function resetDemo() {
    const now = demo();
    if (now === undefined) throw new TourStopped();
    const { session, letter, invoice } = now;
    const added = await allowance.granting(async () => {
      for (const document of [letter, invoice]) if (!(await session.documents.remove(document)).ok) throw new TourStopped();
      return session.documents.add(demoIncoming);
    });
    if (!added.ok || added.value.added.length < demoIncoming.length || !session.choices.save(demoChoices).ok) throw new TourStopped();
  }

  async function end(how: TourEnd) {
    on.current = false;
    await removeDemo();
    // Drawn at once: the page takes no focus while it is still inert.
    flushSync(() => setTouring(false));
    if (how === "failed") onStopped();
    onEnded();
  }

  const leftover = useEffectEvent(() => void removeDemo());
  const ready = state?.library.phase === "ready";
  useEffect(() => {
    if (ready && !touring) leftover();
  }, [ready, touring]);

  const start = () =>
    void (async () => {
      if (touring || (project.session !== undefined && !(await project.leave("push")))) return;
      await making.current?.catch(() => undefined);
      on.current = true;
      setDemoShown(false);
      setTouring(true);
    })();
  const offered = user.state !== "visitor" && user.tour === "new" && !touring && ready && folderReady && project.session === undefined && !project.isOpening;
  return {
    touring,
    start,
    offer: offered && (
      <TourOffer
        onStart={() => {
          setTour("answered");
          start();
        }}
        onDecline={() => setTour("answered")}
      />
    ),
    player: touring && <TourPlayer makeDemo={() => (making.current = makeDemo())} demo={demo} resetDemo={resetDemo} isGone={demoShown && !isDemoOpen} onEnd={(how) => void end(how)} />,
  };
}

/** The open project as shown; undefined while none is open. */
function openProjectOf(facade: Engine | undefined, state: EngineState | undefined, project: ReturnType<typeof useOpenProject>, failure: ReturnType<typeof useEngineError>, problem: ReturnType<typeof useProblem>) {
  if (project.session === undefined || state?.session === undefined) return undefined;
  return (
    <ProjectView
      key={state.session.folder}
      session={project.session}
      opened={state.session}
      initialRefused={project.carried}
      worker={state.worker}
      failure={failure}
      settings={state.library.settings}
      onAppearance={(appearance) => facade?.library.settings.update({ appearance })}
      onAutoSettings={(change) => facade?.library.settings.update(change)}
      onOcrSetting={(ocr) => facade?.library.settings.update({ ocr })}
      model={{
        state: state.model,
        progress: facade?.model,
        onDownload: () => facade?.model.download(),
        onRemove: () => facade?.model.remove(),
      }}
      labelling={labelling}
      problem={problem.shown(state)}
      problemUnreadable={problem.shows(state, "stand-ins-unreadable")}
      onClose={() => void project.leave("push")}
    />
  );
}

export function App() {
  const [facade, setFacade] = useState<Engine | undefined>(undefined);
  const state = useEngineState(facade);
  const library = state?.library;
  const failure = useEngineError(state?.worker);
  const problem = useProblem(facade);
  const { user, allowance } = useSignedIn();
  const making = useMaking();
  const projectsFolder = useProjectsFolder(
    user.id,
    library,
    (first) => {
      setFacade(createBrowserEngine(first, allowance, build));
      project.openFromAddress(takeOpenProject(user.id));
    },
    (error) => (error === undefined ? problem.drop() : problem.raise(folderProblemText(error))),
  );
  // "Later" on the folder card holds until the next visit.
  const [later, setLater] = useState(false);
  // Chosen files that were not made into a project, shown on Home.
  const [refused, setRefused] = useState<readonly Refusal[]>([]);
  const project = useOpenProject(facade, state, () => {
    problem.drop();
    setRefused([]);
  }, (projectId) => projectId === localStorage.getItem(demoKey(user.id)));
  const withLibrary = (act: (library: Library) => Promise<void>) => () => {
    if (facade !== undefined) void act(facade.library);
  };
  const projects = facade?.library.projects;
  // A change that went through clears the app's own problem too; one that failed has a newer problem of the engine's.
  const changed = (change: Promise<unknown> | undefined) => void change?.then(problem.drop);

  const openProject = openProjectOf(facade, state, project, failure, problem);
  const { shown: shownProject, held } = useLeaveStepHolding(project, user.id, openProject, making);
  const tour = useTour(facade, state, project, projectsFolder.waiting === undefined, { onStopped: () => problem.raise(tourStopped), onEnded: focusHome });

  // The player keeps its place in the tree as the projects page gives way to the demo project.
  return (
    <TourStart value={tour.start}>
      <div inert={held || tour.touring} className="contents">
        {shownProject ?? (
          <Home
        library={library}
        waiting={projectsFolder.waiting}
        otherAccounts={projectsFolder.others}
        onDismissOthers={projectsFolder.dismissOthers}
        status={engineStatus(state?.worker ?? { status: "unstarted" }) ?? ""}
        failures={pageFailures(failure, problem.shown(state), problem.occurrence(state))}
        refused={refused}
        onForget={(dismissed) => {
          const gone = new Set(dismissed);
          setRefused((current) => current.filter((each) => !gone.has(each)));
        }}
        onFiles={(files) => withLibrary((library) => making.track(createProject(library, files, project, user, setRefused)))()}
        onPasted={(text, name) => (facade === undefined ? Promise.resolve({ code: "add-save-failed" }) : making.track(startWithText(facade.library, text, name, project, user)))}
        later={later}
        folder={{
          onChoose: withLibrary(projectsFolder.chooseFolder),
          onReopen: withLibrary(projectsFolder.reopenFolder),
          onLater: () => setLater(true),
          onImport: withLibrary((library) => importProject(library, projectsFolder.pickProjectToImport, problem, making, user)),
        }}
        onOpen={(listed) => void project.open(listed.id, "push")}
        onRename={(listed, name) => changed(projects?.rename(listed.id, name))}
        onDuplicate={(listed) => changed(projects?.duplicate(listed.id))}
        onArchive={(listed, archived) => changed(projects?.archive(listed.id, archived))}
        onDelete={(listed) => changed(projects?.remove(listed.id))}
          />
        )}
      </div>
      {tour.offer}
      {tour.player}
      <UpdateReady />
    </TourStart>
  );
}
