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
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <circle cx="10" cy="10" r="2.5" />
          <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
          <circle cx="10" cy="10" r="5" />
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

/** How the boxes in the output look; read-only while the cleaned pages show. */
function AppearanceSection({ appearance, onAppearance }: Pick<SettingsPanelProps, "appearance" | "onAppearance">) {
  const custom = !presets.some((preset) => preset.colour === appearance.colour);
  const noteId = useId();
  const set = (changed: Partial<Appearance>) => onAppearance?.({ ...appearance, ...changed });
  return (
    <>
      {onAppearance === undefined && (
        <p id={noteId} className="mb-3 text-ink-muted">
          The appearance can be changed on the original pages.
        </p>
      )}
      <fieldset disabled={onAppearance === undefined} aria-describedby={onAppearance === undefined ? noteId : undefined} className="min-w-0 disabled:opacity-40">
        <div role="radiogroup" aria-label="Box colour" className="flex flex-wrap items-center gap-2">
          {presets.map((preset) => (
            <label
              key={preset.colour}
              className="flex cursor-pointer items-center gap-1.5 rounded border border-rule px-2 py-1 has-checked:border-accent has-checked:bg-accent-wash has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:cursor-not-allowed"
            >
              <input
                type="radio"
                name="box-colour"
                checked={appearance.colour === preset.colour}
                onChange={() => set({ colour: preset.colour })}
                className="sr-only"
              />
              <span className="size-3.5 rounded-sm border border-ink-muted" style={{ background: preset.colour }} />
              {preset.label}
            </label>
          ))}
          <label className={`flex items-center gap-1.5 rounded border px-2 py-1 ${custom ? "border-accent bg-accent-wash" : "border-rule"}`}>
            <input
              type="color"
              aria-label="Custom colour"
              value={appearance.colour}
              onChange={(event) => set({ colour: event.target.value })}
              className="size-4 cursor-pointer border-0 bg-transparent p-0 disabled:cursor-not-allowed"
            />
            Custom
          </label>
        </div>
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" checked={appearance.label} onChange={(event) => set({ label: event.target.checked })} className="size-4 shrink-0 accent-accent" />
          Print the type in each box, like [PERSON]
        </label>
      </fieldset>
    </>
  );
}
