import { useEffect, useState } from "react";
import { clearVisitor, deleteVisitor, listVisitor, takeOver, visitorFolder, type VisitorProject } from "../../engine/host-browser/visitorFolder";
import type { AccountId } from "./client";
import { rememberOpenProject, takeOpenProject } from "./reopen";
import { forgetDemo, handDemoTo, keptDemo } from "./tourKept";

/** What a person may answer about a visitor's projects. */
export type Answer = "move" | "delete";

/**
 * The question about a visitor's projects, while it shows: not answered yet, the list having
 * `changed` since it was; or `answer` given, and being carried out, held up by a visitor's app open in
 * another tab, or failed.
 */
export type Question = { readonly projects: readonly VisitorProject[] } & (
  | { readonly state: "asking" | "changed" }
  | { readonly state: "working" | "open" | "failed"; readonly answer: Answer }
);

/**
 * What to do about a visitor's projects as an account's app is about to open. A fault in the visitor's
 * folder keeps nobody from their account: the app opens, and the question comes back the next time.
 * A demo that a closed tab left of the tour is no project of theirs: with nothing else there it is deleted unasked.
 */
async function look(): Promise<Question | "over"> {
  try {
    if ((await visitorFolder()) !== "none") return "over";
    const demo = keptDemo("visitor");
    const projects = await listVisitor(demo);
    if (projects.length > 0) return { state: "asking", projects };
    if (await clearVisitor(demo)) forgetDemo("visitor");
  } catch {
    // Said in the summary above.
  }
  return "over";
}

/** What becomes of the note of the tour's demo once the folder it was in is moved or deleted. */
function settleDemo(answer: Answer, accountId: AccountId): void {
  if (answer === "move") handDemoTo(accountId);
  else forgetDemo("visitor");
}

/**
 * The step between the gate and the app of `accountId` (docs/designs/try-before-sign-in.md, section 5):
 * the question to ask about a visitor's projects; "over" once the app may open; undefined until that is known.
 */
export function useVisitorProjects(accountId: AccountId) {
  const [question, setQuestion] = useState<Question | "over" | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void look().then((found) => {
      if (live) setQuestion(found);
    });
    return () => {
      live = false;
    };
  }, []);

  async function give(answer: Answer, projects: readonly VisitorProject[]) {
    setQuestion({ state: "working", answer, projects });
    const demo = keptDemo("visitor");
    const answered = await (answer === "move" ? takeOver(accountId, projects, demo) : deleteVisitor(projects, demo));
    if (answered === "open" || answered === "failed") setQuestion({ state: answered, answer, projects });
    else if (answered === "done" || answered === "answered") {
      if (answered === "done") settleDemo(answer, accountId);
      const open = takeOpenProject("visitor");
      if (answer === "move" && open !== undefined) rememberOpenProject(accountId, open);
      // Answered elsewhere, or with every project gone, there may still be a demo to delete.
      setQuestion(answered === "done" ? "over" : await look());
    } else setQuestion({ state: "changed", projects: answered });
  }

  return { question, give };
}
