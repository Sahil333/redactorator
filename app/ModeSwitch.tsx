import type { Mode } from "../engine/model/document";

// A filled bar over a line, and a tag over a line.
const modes: readonly { readonly id: Mode; readonly label: string; readonly icon: string; readonly filled: boolean }[] = [
  { id: "redact", label: "Redact", icon: "M4 7h12v5H4z M4 15h12", filled: true },
  { id: "pseudonymise", label: "Pseudonymise", icon: "M4 6h8l4 3.5-4 3.5H4z M4 16h12", filled: false },
];

/**
 * The switch between the two outputs: two radio buttons, each an icon named on hover and for a
 * screen reader, as the tool icons are. The engine holds the mode; this shows it. It is `held`
 * while a download is saved, whose file name is the mode's, and dimmed where the mode changes
 * nothing.
 */
export function ModeSwitch({ mode, onMode, held }: { readonly mode: Mode; readonly onMode: (mode: Mode) => void; readonly held: "saving" | "dimmed" | undefined }) {
  return (
    <div role="radiogroup" aria-label="Output" data-tour="output" className={`flex gap-0.5 rounded-md border border-rule bg-paper-raised p-0.5 ${held === "dimmed" ? "opacity-40" : ""}`}>
      {modes.map((option) => (
        <label
          key={option.id}
          title={option.label}
          data-tour={option.id}
          className={`grid h-7 w-8 cursor-pointer place-items-center rounded text-ink hover:bg-paper-sunk has-checked:bg-paper-sunk has-checked:shadow-[inset_0_0_0_1px_var(--color-field)] ${held === "saving" ? "has-disabled:cursor-progress" : "has-disabled:cursor-not-allowed"} has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}
        >
          <input type="radio" name="output-mode" aria-label={option.label} checked={mode === option.id} disabled={held !== undefined} onChange={() => onMode(option.id)} className="sr-only" />
          <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-4 stroke-current stroke-[1.5] [stroke-linecap:round] ${option.filled ? "fill-current" : "fill-none"}`}>
            <path d={option.icon} />
          </svg>
        </label>
      ))}
    </div>
  );
}
