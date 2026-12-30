import type { ReactNode } from "react";

const tones = {
  warning: { box: "bg-warn-wash text-warn", icon: "M10 3 18 16.5H2z M10 8v4 M10 14.2v.1" },
  success: { box: "bg-pass-wash text-pass", icon: "M4 10.5l4 4 8-9" },
};

/** A message inside a section of the documents list. A live region of the list reads it out. */
export const Notice = ({ tone, children }: { readonly tone: keyof typeof tones; readonly children: ReactNode }) => (
  <p className={`mt-1.5 flex gap-1.5 rounded px-2 py-1 text-xs ${tones[tone].box}`}>
    <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-px size-3.5 shrink-0 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={tones[tone].icon} />
    </svg>
    <span>{children}</span>
  </p>
);
