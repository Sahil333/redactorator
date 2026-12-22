import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Result } from "../engine/api/errors";
import type { SettingsChange } from "../engine/api/facade";
import type { ModelState } from "../engine/api/state";
import type { Profile } from "../engine/model/detection";
import type { Appearance } from "../engine/model/document";
import { isOn, kindsOn } from "../engine/model/kinds";
import { modelSpec } from "../engine/model/modelSpec";
import type { OcrSetting, Settings } from "../engine/model/project";
import { AskDialog } from "./AskDialog";
import type { ModelControls } from "./AutoControls";
import { modelMegabytes, removeRefusals } from "./errors";
import { InfoHint } from "./InfoHint";
import { PatternsSection } from "./Patterns";

interface SettingsPanelProps {
  readonly appearance: Appearance;
  /** Absent while the cleaned pages show: the Appearance section shows its settings disabled, and says where they can be changed. */
  readonly onAppearance?: (appearance: Appearance) => void;
  readonly profile: Profile | undefined;
  readonly onSetProfile: (profile: Profile) => Result<void>;
  readonly auto: AutoSettings;
  readonly model: ModelControls;
  readonly reading: ReadingSetting;
}

/** Whether scanned pages and pictures are read, and how to change it (docs/designs/ocr-and-images.md, T6). */
export interface ReadingSetting {
  readonly ocr: OcrSetting;
  readonly onChange: (ocr: OcrSetting) => void;
}

/** What Auto runs and what the model looks for, as the settings hold them, and how to change them. */
export interface AutoSettings {
  readonly runs: Settings["auto"];
  readonly kinds: Settings["kinds"];
  readonly onChange: (change: Pick<SettingsChange, "auto" | "kinds">) => void;
  /** Whether a run that has a model stage is going, during which the model cannot be removed. */
  readonly modelInUse: boolean;
}

const sections = ["Appearance", "Auto", "Reading"] as const;
type Section = (typeof sections)[number];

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
      className="m-auto h-[max(26rem,50vh)] max-h-[calc(100vh-2rem)] w-[max(40rem,50vw)] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-rule bg-paper-raised text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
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
          {section === "Appearance" && (
            <AppearanceSection appearance={settings.appearance} {...(settings.onAppearance && { onAppearance: settings.onAppearance })} />
          )}
          {section === "Auto" && <AutoSection {...settings} />}
          {section === "Reading" && <ReadingSection reading={settings.reading} />}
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
        <Switch id={printId} on={appearance.label} onSwitch={(label) => set({ label })} />
      </fieldset>
    </>
  );
}

/** A switch, named by the label that points at `id`, in a click area 24 pixels high. */
function Switch({ id, on, onSwitch }: { readonly id: string; readonly on: boolean; readonly onSwitch: (on: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onSwitch(!on)}
      className="group grid h-6 w-10 shrink-0 place-items-center justify-self-end rounded-full disabled:cursor-not-allowed"
    >
      <span
        aria-hidden="true"
        className="relative h-5 w-9 rounded-full border border-field bg-paper-sunk group-aria-checked:border-accent group-aria-checked:bg-accent"
      >
        <span className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-field transition-transform group-aria-checked:translate-x-4 group-aria-checked:bg-paper-raised motion-reduce:transition-none" />
      </span>
    </button>
  );
}

/**
 * "Read scanned pages and pictures", on by default. Off, a file with pictures joins at once
 * unread, and its pictures take boxes drawn by hand; a reading under way finishes its page.
 */
function ReadingSection({ reading }: Pick<SettingsPanelProps, "reading">) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
      <span className="flex items-center gap-1">
        <label htmlFor={id}>Read scanned pages and pictures</label>
        <InfoHint text="Documents added while it is off are not read: draw boxes on their pictures by hand. Documents already read keep what was read." />
      </span>
      <Switch id={id} on={reading.ocr === "on"} onSwitch={(on) => reading.onChange(on ? "on" : "off")} />
    </div>
  );
}

const runChoices: readonly { readonly runs: Settings["auto"]; readonly label: string }[] = [
  { runs: "patterns", label: "Patterns only" },
  { runs: "patterns-and-model", label: "Patterns and the model" },
];

/**
 * What Auto runs, the project's patterns, a switch per kind of the model's in the spec's order,
 * and "Remove the model" (docs/designs/model-stage.md, Technical Plan, section 13, and P4). A
 * change takes effect at the next press of Auto: a run reads the settings once, when it starts.
 * Choosing the model again starts its download when the user agreed to it before; the engine
 * decides that.
 */
function AutoSection({ auto, model, profile, onSetProfile }: Pick<SettingsPanelProps, "auto" | "model" | "profile" | "onSetProfile">) {
  const kindsId = useId();
  return (
    <>
      <h4 className="mb-2 text-xs font-semibold text-ink-muted">What Auto runs</h4>
      <div role="radiogroup" aria-label="What Auto runs" className="mb-5 flex flex-col gap-1.5">
        {runChoices.map((choice) => (
          <label key={choice.runs} className="flex min-h-6 cursor-pointer items-center gap-2">
            <input
              type="radio"
              name="auto-runs"
              checked={auto.runs === choice.runs}
              onChange={() => auto.onChange({ auto: choice.runs })}
              className="size-4 accent-accent"
            />
            {choice.label}
          </label>
        ))}
      </div>
      <h4 className="mb-2 text-xs font-semibold text-ink-muted">Patterns</h4>
      <div className="mb-5">
        <PatternsSection profile={profile} onSetProfile={onSetProfile} />
      </div>
      <h4 className="mb-2 text-xs font-semibold text-ink-muted">What the model looks for</h4>
      <fieldset aria-label="What the model looks for" className="mr-4 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1">
        {modelSpec.kinds.map((kind) => (
          <Fragment key={kind.id}>
            <label htmlFor={`${kindsId}-${kind.id}`}>{kind.name}</label>
            <Switch
              id={`${kindsId}-${kind.id}`}
              on={isOn(kind, auto.kinds)}
              onSwitch={(on) => auto.onChange({ kinds: { ...auto.kinds, [kind.id]: on } })}
            />
          </Fragment>
        ))}
      </fieldset>
      {kindsOn(modelSpec, auto.kinds).length === 0 && <p className="mt-3">No kind is switched on, so Auto runs patterns only.</p>}
      <p className="mt-4 text-ink-muted">A change takes effect the next time you press Auto. Choosing the model again may start its download. Later versions of the model download by themselves.</p>
      <RemoveModel state={model.state} inUse={auto.modelInUse} onRemove={model.onRemove} />
    </>
  );
}

/** Whether something of the model is stored to remove: its pieces, or the agreement to download it. */
const stored = (state: ModelState): boolean => state.is === "ready" || state.is === "failed" || (state.is === "absent" && state.agreed);

/**
 * "Remove the model", which asks first (CUJ 19). It stays focusable while disabled, so that the
 * reason, its description and a line under it, can be reached: while the model downloads or a run
 * that has a model stage is going (T23, T25). With nothing stored it is disabled with no reason.
 */
function RemoveModel({ state, inUse, onRemove }: { readonly state: ModelState; readonly inUse: boolean; readonly onRemove: () => void }) {
  const reasonId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  // The question goes from the page as it closes, so focus is given back to the button once it has gone.
  const asked = useRef(false);
  useEffect(() => {
    if (asking || !asked.current) return;
    asked.current = false;
    buttonRef.current?.focus();
  }, [asking]);
  const ask = () => {
    asked.current = true;
    setAsking(true);
  };
  const closeQuestion = () => setAsking(false);
  const reason = inUse ? removeRefusals.inUse : state.is === "downloading" ? removeRefusals.downloading : undefined;
  const disabled = reason !== undefined || !stored(state);
  return (
    <div className="mt-5 flex flex-col items-start gap-1.5 border-t border-rule pt-4">
      <button
        ref={buttonRef}
        type="button"
        aria-disabled={disabled}
        aria-describedby={reason === undefined ? undefined : reasonId}
        onClick={disabled ? undefined : ask}
        className="rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
      >
        Remove the model ({modelMegabytes})
      </button>
      {reason !== undefined && (
        <p id={reasonId} className="text-ink-muted">
          {reason}
        </p>
      )}
      {asking && (
        <AskDialog
          title="Remove the model from this browser?"
          action="Remove"
          onAgree={() => {
            closeQuestion();
            onRemove();
          }}
          onCancel={closeQuestion}
        >
          <p>Auto will ask before it downloads it again.</p>
        </AskDialog>
      )}
    </div>
  );
}
