import { useId, useState, type ReactNode } from "react";
import type { WaitingFile } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { PlanNotice } from "./account/PlanNotice";
import { addedText, waitingFileText } from "./errors";
import { FileName, RemoveButton } from "./Explorer";
import { PasswordField } from "./PasswordField";
import { Notice } from "./SectionNotice";
import type { Passwords } from "./usePasswords";

interface RowProps {
  readonly waiting: WaitingFile;
  readonly onRemove: (file: WaitingFile) => void;
  /** Why the file can't be used, or its password field, or what opens it. */
  readonly children: ReactNode;
}

const Row = ({ waiting, onRemove, children }: RowProps) => (
  <li className="group relative border-t border-rule px-3 py-2">
    <div className="flex flex-col gap-0.5 pr-5">
      <FileName file={waiting.file} />
      {waiting.from !== undefined && (
        <span title={waiting.from} className="w-full truncate text-xs text-ink-muted">
          {waiting.from}
        </span>
      )}
    </div>
    {children}
    <RemoveButton file={waiting.file} onRemove={() => onRemove(waiting)} />
  </li>
);

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="border-b border-rule">
      <h2 id={titleId} className="px-3 pt-3 pb-1 font-display font-semibold text-base">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface WaitingFilesProps {
  readonly files: readonly WaitingFile[];
  readonly passwords: Passwords;
  /** Why no password can be tried now. */
  readonly waits: string | undefined;
  readonly onRemove: (file: WaitingFile) => void;
}

/** What a password came to: how many files it added, and the warnings but those shown under the field of `open`. */
function Outcome({ outcome, open }: { readonly outcome: Passwords["outcome"]; readonly open?: DocumentId | undefined }) {
  if (outcome === undefined) return null;
  const isUnderField = open !== undefined && open === outcome.file;
  return (
    <>
      {outcome.added > 0 && <Notice tone="success">{addedText(outcome.added)}</Notice>}
      {!isUnderField &&
        outcome.warnings.map((warning) => (
          <Notice key={warning} tone="warning">
            {warning}
          </Notice>
        ))}
    </>
  );
}

/** The files that need a password, each with its field in its row, one open at a time: the first, or the one the user chose. */
function LockedFiles({ files, passwords, waits, onRemove }: WaitingFilesProps) {
  const { outcome, limit } = passwords;
  // Shown again after the list was hidden, it opens the row the last password's message is about.
  const [chosen, setChosen] = useState(outcome?.file);
  const [every, setEvery] = useState(false);
  const open = files.find((file) => file.id === chosen && passwords.isOpen(file)) ?? files.find(passwords.isOpen);
  // Past the free limit a password is typed for one file at a time, as only one added before can join.
  const hasTick = files.length > 1 && !limit;
  // Off again for the next files.
  if (every && !hasTick) setEvery(false);
  const noteId = useId();
  return (
    <Section title={`${files.length === 1 ? "Needs" : "Need"} a password (${files.length})`}>
      <div className="flex flex-col px-3 pb-2">
        {open !== undefined && <p id={noteId} className="text-xs text-ink-muted">{`This project keeps a non-encrypted copy of the original ${files.length === 1 ? "file" : "files"}.`}</p>}
        {limit && <PlanNotice className="text-xs text-ink-muted" />}
        <Outcome outcome={outcome} open={open?.id} />
      </div>
      <ul>
        {files.map((waiting) => (
          <Row key={waiting.id} waiting={waiting} onRemove={onRemove}>
            {waiting === open ? (
              <>
                <PasswordField
                  file={waiting.file}
                  noteId={noteId}
                  waits={waits}
                  trying={passwords.trying}
                  warnings={outcome?.file === waiting.id ? outcome.warnings : []}
                  takesFocus={chosen !== undefined}
                  onPassword={(password) => {
                    // From here the next field takes the focus as this one goes with its file.
                    setChosen(waiting.id);
                    return passwords.tryPassword(password, waiting.id, every);
                  }}
                />
                {hasTick && (
                  <label className="mt-1.5 flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={every} onChange={() => setEvery(!every)} className="accent-accent" />
                    {`Use for all ${files.length} files`}
                  </label>
                )}
              </>
            ) : (
              passwords.isOpen(waiting) && (
                <button
                  type="button"
                  disabled={passwords.trying}
                  onClick={() => {
                    passwords.clear();
                    setChosen(waiting.id);
                  }}
                  className="text-xs text-accent underline hover:text-ink"
                >
                  Enter password<span className="sr-only"> for {waiting.file}</span>
                </button>
              )
            )}
          </Row>
        ))}
      </ul>
    </Section>
  );
}

/** The project's files that are not documents, above them: those that need a password, and those that can't be used (docs/designs/password-protected-pdfs.md, section 10). */
export function WaitingFiles(props: WaitingFilesProps) {
  const { files, passwords, onRemove } = props;
  const locked = files.filter(({ state }) => state === "needs-password");
  const unusable = files.filter(({ state }) => state !== "needs-password");
  const { outcome } = passwords;
  return (
    <>
      {/* Mounted before any password, so that what each comes to is read out. */}
      <p aria-live="polite" className="sr-only">
        {outcome && [...(outcome.added > 0 ? [addedText(outcome.added)] : []), ...outcome.warnings].join(" ")}
      </p>
      {locked.length > 0 ? (
        <LockedFiles {...props} files={locked} />
      ) : (
        outcome !== undefined && (
          <div className="border-b border-rule px-3 pt-1 pb-2">
            <Outcome outcome={outcome} />
          </div>
        )
      )}
      {unusable.length > 0 && (
        <Section title={`Can't be used (${unusable.length})`}>
          <ul>
            {unusable.map((waiting) => (
              <Row key={waiting.id} waiting={waiting} onRemove={onRemove}>
                <span className="text-xs text-mark">{waitingFileText(waiting)}</span>
              </Row>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
