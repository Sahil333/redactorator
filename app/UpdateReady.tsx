import { useSignedIn } from "./account/AccountGate";
import { useNewVersionReady } from "./serviceWorker";

/**
 * Says a new release is fetched, with the button that loads it; the app never reloads by itself,
 * so nothing in progress is cut short.
 */
export function UpdateReady() {
  const { loadNewVersion } = useSignedIn();
  if (!useNewVersionReady()) return null;
  return (
    <section
      aria-label="New version"
      className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-md border border-rule bg-paper-raised px-3 py-2.5 text-ink shadow-[0_2px_8px_rgb(31_27_22/0.12)]"
    >
      <p role="status">A new version is ready</p>
      <button type="button" onClick={loadNewVersion} className="min-h-6 shrink-0 rounded border border-rule bg-paper-raised px-2 hover:bg-paper-sunk">
        Update
      </button>
    </section>
  );
}
