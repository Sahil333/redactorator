import { useEffect, useRef, type ChangeEvent, type ReactNode } from "react";
import { formatFiles, imageFormats } from "../engine/model/document";

// The files that can be documents: PDFs, PNG, JPEG and WebP images, and texts (docs/designs/ocr-and-images.md, G22).
const DOCUMENT_TYPES = ["application/pdf", ...imageFormats.map((format) => formatFiles[format].type), ...formatFiles.text.endings].join(",");

/**
 * A file input styled as a button, named `label`. It shows `children`, such as an icon, or else
 * the label. `folder` picks a whole folder instead of files. `describedBy`: the id of the text
 * among `children` that says more than the name.
 */
export function PickFiles({ label, children, describedBy, folder = false, disabled, className, onFiles }: {
  readonly label: string;
  readonly children?: ReactNode;
  readonly describedBy?: string;
  readonly folder?: boolean;
  readonly disabled: boolean;
  readonly className: string;
  readonly onFiles: (files: readonly File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current !== null) inputRef.current.webkitdirectory = folder;
  }, [folder]);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length > 0) onFiles(files);
  }

  return (
    <label className={className} title={children === undefined ? undefined : label}>
      {children ?? label}
      <input
        ref={inputRef}
        type="file"
        aria-label={label}
        aria-describedby={describedBy}
        accept={folder ? undefined : DOCUMENT_TYPES}
        multiple
        disabled={disabled}
        onChange={onChange}
        className="sr-only"
      />
    </label>
  );
}
