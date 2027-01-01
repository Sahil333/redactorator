import { useState } from "react";
import { ScreenFrame } from "./ScreenFrame";

// What Chrome says of the device it runs on, which TypeScript's DOM types leave out.
declare global {
  interface Navigator {
    readonly userAgentData?: { readonly mobile: boolean };
  }
}

/**
 * Whether the app can work here: it needs Chrome's save dialog and its private storage, and more
 * room than a phone has, where recent Chrome may have both (docs/designs/try-before-sign-in.md, section 8).
 */
export const canRunHere = (): boolean =>
  "showSaveFilePicker" in window && "storage" in navigator && "getDirectory" in navigator.storage && navigator.userAgentData?.mobile !== true;

/** What shows in place of the app, for everybody, where `canRunHere` is false. */
export function UnsupportedBrowser() {
  const [copied, setCopied] = useState<"copied" | "failed" | undefined>(undefined);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.origin);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <ScreenFrame>
      <main className="flex items-start justify-center overflow-auto px-4 py-16">
        <section aria-labelledby="unsupported-heading" className="flex w-full max-w-md flex-col gap-3 rounded-md border border-rule bg-paper-raised px-6 py-5 text-ink">
          <h2 id="unsupported-heading" className="font-semibold text-lg">
            Open LocalGuard AI in Chrome on a computer
          </h2>
          <p>This browser can't save the cleaned files.</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void copyLink()} className="rounded-md bg-primary px-4 py-2 text-white hover:bg-primary/85">
              Copy the link
            </button>
            <p role="status" className="min-w-0 break-words text-ink-muted">
              {copied === "copied" && "Link copied."}
              {copied === "failed" && `The link could not be copied. It is ${location.origin}`}
            </p>
          </div>
        </section>
      </main>
    </ScreenFrame>
  );
}
