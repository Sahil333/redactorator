import { useSignedIn } from "./AccountGate";
import { countStep } from "./steps";
import { keptDemo } from "./tourKept";

const offerKey = "visitor-offer-shown";

/** Notes that sign-in is offered; false when it was before, or cannot be noted. */
function noteOffer(): boolean {
  try {
    if (localStorage.getItem(offerKey) !== null) return false;
    localStorage.setItem(offerKey, "1");
    return true;
  } catch {
    return false;
  }
}

/** What follows a visitor's cleaned file saved or cleaned text copied from the project `projectId`, unless it is the tour's demo: it is counted, and sign-in is offered, each once per browser (docs/designs/try-before-sign-in.md, section 4). */
export function useCleanedResult(projectId: string): () => void {
  const { user, openSignIn } = useSignedIn();
  return () => {
    if (user.state !== "visitor" || projectId === keptDemo("visitor")) return;
    countStep("visitor-downloaded");
    if (noteOffer()) openSignIn();
  };
}
