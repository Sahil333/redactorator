import type { Mode } from "../engine/model/document";

const modes: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: "redact", label: "Redact" },
  { id: "pseudonymise", label: "Pseudonymise" },
];

/**
 * The switch between the two outputs: a group of two radio buttons, each named by its word, drawn
 * as one toggle. The engine holds the mode; this shows it. It is `held` while a download is saved,
 * whose file name is the mode's.
 */
export function ModeSwitch({ mode, onMode, held }: { readonly mode: Mode; readonly onMode: (mode: Mode) => void; readonly held: boolean }) {
  return (
    <div role="radiogroup" aria-label="Output" className="flex h-8 gap-0.5 rounded-md border border-rule bg-paper-raised p-0.5 text-xs">
      {modes.map((option) => (
        <label
          key={option.id}
          className="grid cursor-pointer place-items-center rounded px-1.5 text-ink hover:bg-paper-sunk has-disabled:cursor-progress has-checked:bg-paper-sunk has-checked:shadow-[inset_0_0_0_1px_var(--color-field)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <input type="radio" name="output-mode" checked={mode === option.id} disabled={held} onChange={() => onMode(option.id)} className="sr-only" />
          {option.label}
        </label>
      ))}
    </div>
  );
}
