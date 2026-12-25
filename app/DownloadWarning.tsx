import { useEffect, useEffectEvent, useState } from "react";
import type { DocumentProposals } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { AskDialog } from "./AskDialog";
import { listed } from "./errors";
import { plural } from "./marks";

/** What the warning says: that the file shows values hidden elsewhere, naming them, or that it was not checked. */
function warningOf({ search, values }: DocumentProposals): { readonly title: string; readonly text: string } | undefined {
  if (search === "failed") return { title: "Not checked against your other documents", text: "This file may show values you hid in other documents." };
  if (values.length === 0) return undefined;
  const names = values.map((value) => (value.image === undefined ? value.text : "part of an image"));
  return { title: `This file shows ${plural(values.length, "value")} you hid in other documents`, text: `It shows ${listed(names)}.` };
}

/**
 * The click before a download, the preview's too, of a file that shows a value hidden in another
 * document (docs/designs/phased-workbench.md, section 8, its first row): Download anyway, or
 * Review, which opens the gate. While the document is still searched, the download waits for the
 * search, then warns or goes on, unless another document comes in front first; one whose search
 * failed says it was not checked. The values are named here, in the app, only.
 */
export function useDownloadWarning(document: DocumentId | undefined, proposals: DocumentProposals | undefined, download: () => void, onReview: () => void) {
  const [asking, setAsking] = useState(false);
  // The document whose Download waits: a wait ends when another document comes in front, so no
  // other document's file is saved.
  const [waitingFor, setWaitingFor] = useState<DocumentId | undefined>(undefined);
  if (waitingFor !== undefined && waitingFor !== document) setWaitingFor(undefined);
  const waiting = waitingFor !== undefined && waitingFor === document;
  const searching = proposals === undefined || proposals.search === "searching";
  const warning = proposals === undefined ? undefined : warningOf(proposals);
  const goOn = useEffectEvent(() => {
    if (warning === undefined) download();
    else setAsking(true);
  });
  useEffect(() => {
    if (!waiting || searching) return;
    setWaitingFor(undefined);
    goOn();
  }, [waiting, searching]);
  const dialog = asking && warning !== undefined && (
    <AskDialog
      title={warning.title}
      action="Download anyway"
      decline="Review"
      onAgree={() => {
        setAsking(false);
        download();
      }}
      onCancel={() => {
        setAsking(false);
        onReview();
      }}
    >
      <p className="wrap-anywhere">{warning.text}</p>
    </AskDialog>
  );
  return {
    /** Whether a download waits for the document's search. */
    waiting,
    onDownload: () => (searching ? setWaitingFor(document) : goOn()),
    dialog,
  };
}
