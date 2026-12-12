import { useId, type ReactNode } from "react";
import type { ErrorCode, Refusal } from "../engine/api/errors";
import { checkoutAddress } from "./account/client";
import { TripLink } from "./account/TripLink";
import { errorText } from "./errors";

interface NotAddedProps {
  readonly refused: readonly Refusal[];
  readonly onDismiss: () => void;
}

/** The reasons a free account's allowance gives for leaving a file out: not faults, so shown apart from them. */
const allowanceCodes: readonly ErrorCode[] = ["free-limit", "count-unreachable"];

const filesNotAdded = (count: number) => (count === 1 ? "1 file not added" : `${count} files not added`);

/** A block's colours: a fault's, or a notice's. */
const tones = {
  fault: { block: "border-mark/40 bg-fail-wash", heading: "text-mark" },
  notice: { block: "border-accent/25 bg-accent-wash", heading: "" },
} as const;

/** One block of the notice: a heading, Dismiss, and what it says of its files. */
function Block({ heading, tone, onDismiss, children }: {
  readonly heading: string;
  readonly tone: keyof typeof tones;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={`m-4 mb-0 flex flex-col gap-1.5 rounded-md border px-4 py-3 text-ink ${tones[tone].block}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className={`font-semibold ${tones[tone].heading}`}>
          {heading}
        </h2>
        <button type="button" onClick={onDismiss} className="min-h-6 rounded px-2 text-ink-muted hover:bg-paper-raised hover:text-ink">
          Dismiss
        </button>
      </div>
      {children}
    </section>
  );
}

/**
 * DOC-4: the files the user chose that were not added, each with the reason. Files the allowance
 * left out are listed under their reason, in a block of their own with the colours of a notice.
 */
export function NotAdded({ refused, onDismiss }: NotAddedProps) {
  if (refused.length === 0) return null;
  const faults: Refusal[] = [];
  const leftOut = new Map<ErrorCode, string[]>();
  for (const each of refused) {
    if (allowanceCodes.includes(each.error.code)) leftOut.set(each.error.code, [...(leftOut.get(each.error.code) ?? []), each.file]);
    else faults.push(each);
  }
  return (
    <>
      {faults.length > 0 && (
        <Block heading={filesNotAdded(faults.length)} tone="fault" onDismiss={onDismiss}>
          <ul className="flex flex-col gap-0.5">
            {faults.map(({ file, error }, index) => (
              <li key={index}>
                <span className="font-medium">{file}</span>: {errorText(error)}
              </li>
            ))}
          </ul>
        </Block>
      )}
      {[...leftOut].map(([code, files]) => (
        <Block key={code} heading={filesNotAdded(files.length)} tone="notice" onDismiss={onDismiss}>
          <p>
            {errorText({ code })}
            {code === "free-limit" && (
              <>
                {" "}
                <TripLink address={checkoutAddress} className="underline hover:text-ink-muted">
                  Upgrade
                </TripLink>
              </>
            )}
          </p>
          <ul className="flex flex-col gap-0.5">
            {files.map((file, index) => (
              <li key={index} className="font-medium">
                {file}
              </li>
            ))}
          </ul>
        </Block>
      ))}
    </>
  );
}
