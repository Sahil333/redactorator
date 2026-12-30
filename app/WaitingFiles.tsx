import { useId, type ReactNode } from "react";
import type { WaitingFile } from "../engine/api/state";
import { FileName, RemoveButton } from "./Explorer";

interface GroupProps {
  readonly title: string;
  readonly files: readonly WaitingFile[];
  readonly onRemove: (file: WaitingFile) => void;
  /** Why each file can't be used, on its row. */
  readonly reason?: string;
  /** What the user can do with these files. */
  readonly children?: ReactNode;
}

function Group({ title, files, onRemove, reason, children }: GroupProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="border-b border-rule">
      <h2 id={titleId} className="px-3 pt-3 pb-1 font-display font-semibold text-base">
        {title}
      </h2>
      {children}
      <ul>
        {files.map((waiting) => (
          <li key={waiting.id} className="group relative flex flex-col gap-0.5 border-t border-rule py-2 pr-8 pl-3">
            <FileName file={waiting.file} />
            {waiting.from !== undefined && (
              <span title={waiting.from} className="w-full truncate text-xs text-ink-muted">
                {waiting.from}
              </span>
            )}
            {reason !== undefined && <span className="text-xs text-mark">{reason}</span>}
            <RemoveButton file={waiting.file} onRemove={() => onRemove(waiting)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The project's files that are not documents, above them: those that need a password, and those whose stored copy can't be used (docs/designs/password-protected-pdfs.md, section 10). */
export function WaitingFiles({ files, onRemove }: { readonly files: readonly WaitingFile[]; readonly onRemove: (file: WaitingFile) => void }) {
  const locked = files.filter(({ state }) => state === "needs-password");
  const unusable = files.filter(({ state }) => state === "unusable");
  return (
    <>
      {locked.length > 0 && (
        <Group title={`${locked.length === 1 ? "Needs" : "Need"} a password (${locked.length})`} files={locked} onRemove={onRemove}>
          <p className="px-3 pb-2 text-xs text-ink-muted">
            To use {locked.length === 1 ? "this file" : "one of these files"}, save a copy without its password in another app and add that copy. Then remove the file here.
          </p>
        </Group>
      )}
      {unusable.length > 0 && (
        <Group title={`Can't be used (${unusable.length})`} files={unusable} onRemove={onRemove} reason="The project's copy of this file is damaged or missing. Remove it here, then add the file again." />
      )}
    </>
  );
}
