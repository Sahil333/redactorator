import { useRef, useState } from "react";
import type { EngineError } from "../engine/api/errors";
import type { RestoredPdf as Restored, Session } from "../engine/api/facade";
import type { PageModel } from "../engine/model/document";
import { errorText } from "./errors";
import { CSS_PIXELS_PER_POINT } from "./pageGeometry";
import { PageImage } from "./PageView";
import { useWhenVisible } from "./useWhenVisible";

interface RestoredPageProps {
  readonly session: Session;
  readonly id: Restored["id"];
  readonly page: PageModel;
  readonly onFailure: (error: EngineError) => void;
}

/** One page of a restored PDF, drawn by the restore worker once it nears the screen. */
function RestoredPage({ session, id, page, onFailure }: RestoredPageProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const [image, setImage] = useState<ImageData | undefined>(undefined);
  useWhenVisible(frameRef, image === undefined ? "image" : undefined, () => {
    if (asked.current) return;
    asked.current = true;
    void session.restore.page(id, page.index, CSS_PIXELS_PER_POINT * window.devicePixelRatio).then((pixels) => {
      if (pixels.ok) setImage(new ImageData(pixels.value.rgba, pixels.value.width, pixels.value.height));
      else onFailure(pixels.error);
    });
  });
  return (
    <div
      ref={frameRef}
      className="page-sheet relative mx-auto max-w-full shadow-[0_1px_4px_rgb(31_27_22/0.2)]"
      style={{ width: page.width * CSS_PIXELS_PER_POINT, aspectRatio: `${page.width} / ${page.height}` }}
    >
      {image !== undefined && <PageImage image={image} label={`Page ${page.index + 1}`} />}
    </div>
  );
}

/** A restored PDF's pages, one under another; why they can't be drawn, if the restore worker stopped. */
export function RestoredPdf({ session, pdf }: { readonly session: Session; readonly pdf: Restored }) {
  const [failure, setFailure] = useState<EngineError | undefined>(undefined);
  const failureText = errorText(failure);
  return (
    <div className="flex flex-col gap-4">
      {failureText !== undefined && (
        <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2">
          {failureText}
        </p>
      )}
      {pdf.pages.pages.map((page) => (
        <RestoredPage key={page.index} session={session} id={pdf.id} page={page} onFailure={setFailure} />
      ))}
    </div>
  );
}
