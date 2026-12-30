import { useId, type ReactNode } from "react";
import type { WaitingFile } from "../engine/api/state";
import { PlanNotice } from "./account/PlanNotice";
import { waitingFileText } from "./errors";
import { FileName, RemoveButton } from "./Explorer";
import { PasswordField, type PasswordFieldProps, type PasswordPlace } from "./PasswordField";

interface GroupProps {
  readonly title: string;
  readonly files: readonly WaitingFile[];
  readonly onRemove: (file: WaitingFile) => void;
  /** What the user can do with these files. */
  readonly children?: ReactNode;
}

function Group({ title, files, onRemove, children }: GroupProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="border-b border-rule">
      <h2 id={titleId} className="px-3 pt-3 pb-1 font-display font-semibold text-base">
        {title}
      </h2>
      {children}
      <ul>
        {files.map((waiting) => {
          const reason = waitingFileText(waiting);
          return (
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
          );
        })}
      </ul>
    </section>
  );
}

interface WaitingFilesProps extends PasswordFieldProps {
  readonly files: readonly WaitingFile[];
  readonly place: PasswordPlace;
  /** What the last password came to. */
  readonly result: string | undefined;
  readonly onRemove: (file: WaitingFile) => void;
}

/** The project's files that are not documents, above them: those that need a password, with the field for it, and those that can't be used (docs/designs/password-protected-pdfs.md, section 10). */
export function WaitingFiles({ files, place, result, onRemove, ...password }: WaitingFilesProps) {
  const locked = files.filter(({ state }) => state === "needs-password");
  const unusable = files.filter(({ state }) => state !== "needs-password");
  return (
    <>
      {/* Outside the group, which goes with its last file, and mounted before any password, so that the result is read out. */}
      <p aria-live="polite" className={result === undefined ? "sr-only" : "border-b border-rule px-3 py-2"}>
        {result}
      </p>
      {locked.length > 0 && (
        <Group title={`${locked.length === 1 ? "Needs" : "Need"} a password (${locked.length})`} files={locked} onRemove={onRemove}>
          {place.limit && <PlanNotice className="px-3 pb-2 text-xs text-ink-muted" />}
          {place.field && <PasswordField {...password} />}
        </Group>
      )}
      {unusable.length > 0 && <Group title={`Can't be used (${unusable.length})`} files={unusable} onRemove={onRemove} />}
    </>
  );
}
