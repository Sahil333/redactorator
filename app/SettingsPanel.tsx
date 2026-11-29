import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Result } from "../engine/api/errors";
import type { Profile } from "../engine/model/detection";
import type { Appearance } from "../engine/model/document";
import { PatternsSection } from "./Patterns";

interface SettingsPanelProps {
  readonly appearance: Appearance;
  /** Absent while the cleaned pages show: the Appearance section shows its settings disabled, and says where they can be changed. */
  readonly onAppearance?: (appearance: Appearance) => void;
  readonly profile: Profile | undefined;
  readonly onSetProfile: (profile: Profile) => Result<void>;
}

const sections = ["Appearance", "Patterns"] as const;
type Section = (typeof sections)[number];

// Six rounded teeth on a ring, drawn at the top bar's stroke width.
const gear =
  "M7.99 4.77L8.34 3.82Q8.19 2.72 8.83 2.59A7.5 7.5 0 0 1 11.17 2.59Q11.81 2.72 11.66 3.82L12.01 4.77A5.6 5.6 0 0 1 13.52 5.65L14.53 5.47Q15.4 4.79 15.83 5.28A7.5 7.5 0 0 1 17 7.31Q17.21 7.93 16.18 8.34L15.53 9.12A5.6 5.6 0 0 1 15.53 10.88L16.18 11.66Q17.21 12.07 17 12.69A7.5 7.5 0 0 1 15.83 14.72Q15.4 15.21 14.53 14.53L13.52 14.35A5.6 5.6 0 0 1 12.01 15.23L11.66 16.18Q11.81 17.28 11.17 17.41A7.5 7.5 0 0 1 8.83 17.41Q8.19 17.28 8.34 16.18L7.99 15.23A5.6 5.6 0 0 1 6.48 14.35L5.47 14.53Q4.6 15.21 4.17 14.72A7.5 7.5 0 0 1 3 12.69Q2.79 12.07 3.82 11.66L4.47 10.88A5.6 5.6 0 0 1 4.47 9.12L3.82 8.34Q2.79 7.93 3 7.31A7.5 7.5 0 0 1 4.17 5.28Q4.6 4.79 5.47 5.47L6.48 5.65A5.6 5.6 0 0 1 7.99 4.77Z";

const sectionSteps: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

/** The settings button, and the panel it opens in the middle of the window. */
export function SettingsPanel(props: SettingsPanelProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Settings"
        title="Settings"
        onClick={() => setOpen(true)}
        className="grid size-8 place-items-center rounded-md border border-rule hover:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linejoin:round]">
          <circle cx="10" cy="10" r="2.5" />
          <path d={gear} />
        </svg>
      </button>
      {open && <SettingsDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * About half the window: the sections in a menu on the left, the chosen one on the right. Escape
 * closes it, and focus goes back to the settings button.
 */
function SettingsDialog({ onClose, ...settings }: SettingsPanelProps & { readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tabsId = useId();
  const [section, setSection] = useState<Section>("Appearance");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = sectionSteps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = sections[(sections.indexOf(section) + step + sections.length) % sections.length] ?? section;
    setSection(next);
    document.getElementById(`${tabsId}-${next}`)?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto h-[max(26rem,50vh)] max-h-[calc(100vh-2rem)] w-[max(40rem,50vw)] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-rule bg-paper-raised text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-ink/30"
    >
      <div className="grid h-full grid-cols-[10rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1 border-r border-rule p-3">
          <h2 id={titleId} className="mb-3 px-2 pt-1 font-display font-semibold text-base">
            Settings
          </h2>
          <div role="tablist" aria-orientation="vertical" aria-label="Sections" onKeyDown={onKeyDown} className="flex flex-col gap-1">
            {sections.map((each) => (
              <button
                key={each}
                id={`${tabsId}-${each}`}
                type="button"
                role="tab"
                aria-selected={section === each}
                aria-controls={`${tabsId}-${each}-panel`}
                tabIndex={section === each ? 0 : -1}
                onClick={() => setSection(each)}
                className="rounded-md px-2 py-1.5 text-left hover:bg-paper-sunk aria-selected:bg-paper-sunk aria-selected:font-semibold"
              >
                {each}
              </button>
            ))}
          </div>
        </div>
        <div
          id={`${tabsId}-${section}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-${section}`}
          className="relative flex min-h-0 flex-col overflow-y-auto px-5 pt-4 pb-5"
        >
          <h3 className="mb-3 font-display font-semibold text-base">{section}</h3>
          {section === "Appearance" ? (
            <AppearanceSection appearance={settings.appearance} {...(settings.onAppearance && { onAppearance: settings.onAppearance })} />
          ) : (
            <PatternsSection profile={settings.profile} onSetProfile={settings.onSetProfile} />
          )}
          {/* Last in the panel, so Tab from the menu reaches the section first. */}
          <button
            type="button"
            aria-label="Close settings"
            title="Close settings"
            onClick={() => dialogRef.current?.close()}
            className="absolute top-3 right-3 grid size-7 place-items-center rounded text-ink-muted hover:bg-paper-sunk hover:text-ink"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          </button>
        </div>
      </div>
    </dialog>
  );
}

const presets = [
  { label: "Black", colour: "#000000" },
  { label: "White", colour: "#ffffff" },
] as const;

/**
 * Black, White or Custom, as one switch of words, then a swatch of the colour in use. Custom and the
 * swatch open the colour picker.
 */
function ColourChoice({ colour, onColour }: { readonly colour: string; readonly onColour: (colour: string) => void }) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const preset = presets.find((each) => each.colour === colour);
  const choices = [...presets, { label: "Custom", colour: undefined }];
  return (
    <div className="flex items-center gap-2 justify-self-end">
      <div role="radiogroup" aria-label="Redaction box colour" className="flex gap-0.5 rounded-md border border-rule bg-paper-raised p-0.5">
        {choices.map((choice) => (
          <label
            key={choice.label}
            className="cursor-pointer rounded px-2.5 py-0.5 has-checked:bg-paper-sunk has-checked:shadow-[inset_0_0_0_1px_var(--color-field)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:cursor-not-allowed"
          >
            <input
              type="radio"
              name="box-colour"
              checked={choice.colour === undefined ? preset === undefined : choice.colour === colour}
              // A click, Space or an arrow key choosing Custom opens the picker; the colour changes only when one is picked.
              onClick={choice.colour === undefined ? () => pickerRef.current?.showPicker() : undefined}
              onChange={() => {
                if (choice.colour !== undefined) onColour(choice.colour);
              }}
              className="sr-only"
            />
            {choice.label}
          </label>
        ))}
      </div>
      <input
        ref={pickerRef}
        type="color"
        aria-label={`Colour in use: ${preset?.label ?? colour}. Opens the colour picker`}
        value={colour}
        onChange={(event) => onColour(event.target.value)}
        className="h-6 w-8 cursor-pointer rounded border border-field bg-transparent p-0 disabled:cursor-not-allowed [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
      />
    </div>
  );
}

/** How the redaction boxes in the output look; read-only while the cleaned pages show. */
function AppearanceSection({ appearance, onAppearance }: Pick<SettingsPanelProps, "appearance" | "onAppearance">) {
  const noteId = useId();
  const printId = useId();
  const set = (changed: Partial<Appearance>) => onAppearance?.({ ...appearance, ...changed });
  return (
    <>
      {onAppearance === undefined && (
        <p id={noteId} className="mb-3 text-ink-muted">
          The appearance can be changed on the original pages.
        </p>
      )}
      <h4 className="mb-2 text-xs font-semibold text-ink-muted">Redaction boxes</h4>
      <fieldset
        disabled={onAppearance === undefined}
        aria-describedby={onAppearance === undefined ? noteId : undefined}
        className="mr-4 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 disabled:opacity-40"
      >
        <span>Colour</span>
        <ColourChoice colour={appearance.colour} onColour={(colour) => set({ colour })} />
        <label htmlFor={printId}>Print type in the redaction box</label>
        <button
          id={printId}
          type="button"
          role="switch"
          aria-checked={appearance.label}
          onClick={() => set({ label: !appearance.label })}
          className="group relative h-5 w-9 shrink-0 justify-self-end rounded-full border border-field bg-paper-sunk aria-checked:border-accent aria-checked:bg-accent disabled:cursor-not-allowed"
        >
          <span
            aria-hidden="true"
            className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-field transition-transform group-aria-checked:translate-x-4 group-aria-checked:bg-white motion-reduce:transition-none"
          />
        </button>
      </fieldset>
    </>
  );
}
