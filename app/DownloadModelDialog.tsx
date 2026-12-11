import type { DownloadErrorCode } from "../engine/model/errors";
import { AskDialog } from "./AskDialog";
import { downloadFailedText, downloadQuestion } from "./errors";
import { keepStorage } from "./useProjectsFolder";

interface DownloadModelDialogProps {
  /** Why the last download failed; undefined when the model was never asked for. */
  readonly failed: DownloadErrorCode | undefined;
  /** Agrees to the download and starts it. */
  readonly onDownload: () => void;
  /** Sets Auto to run the pattern stage alone, and runs it. */
  readonly onPatternsOnly: () => void;
  readonly onClose: () => void;
}

/**
 * What pressing Auto asks while the model is not stored (docs/designs/model-stage.md, CUJ 1 and 14):
 * whether to download it, or, after a download failed, whether to download again. Either way the
 * browser is asked to keep the site's storage first, as it is for projects kept in the browser.
 */
export function DownloadModelDialog({ failed, onDownload, onPatternsOnly, onClose }: DownloadModelDialogProps) {
  const download = () => {
    keepStorage();
    onDownload();
    onClose();
  };
  if (failed !== undefined) {
    const { title, text } = downloadFailedText(failed);
    return (
      <AskDialog title={title} action="Download again" onAgree={download} onCancel={onClose}>
        <p>{text}</p>
      </AskDialog>
    );
  }
  const withoutTheModel = (
    <button
      type="button"
      onClick={() => {
        onClose();
        onPatternsOnly();
      }}
      className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk"
    >
      Run without the model
    </button>
  );
  return (
    <AskDialog title={downloadQuestion.title} action="Download" otherAnswer={withoutTheModel} onAgree={download} onCancel={onClose}>
      <p>{downloadQuestion.text}</p>
    </AskDialog>
  );
}
