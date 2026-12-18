import { AskDialog } from "./AskDialog";
import { downloadQuestion } from "./errors";
import { keepStorage } from "./useProjectsFolder";

interface DownloadModelDialogProps {
  /** Agrees to the download and starts it. */
  readonly onDownload: () => void;
  /** Sets Auto to run the pattern stage alone, and runs it. */
  readonly onPatternsOnly: () => void;
  readonly onClose: () => void;
}

/**
 * What pressing Auto asks while the model is not stored (docs/designs/model-stage.md, CUJ 1):
 * whether to download it. The browser is asked to keep the site's storage first, as it is for
 * projects kept in the browser. After a download failed, the download's popover offers to download
 * again (appendix D).
 */
export function DownloadModelDialog({ onDownload, onPatternsOnly, onClose }: DownloadModelDialogProps) {
  const download = () => {
    keepStorage();
    onDownload();
    onClose();
  };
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
