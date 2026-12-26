import { useId, useRef, useState, type RefObject } from "react";
import { countries, industries, packNames, type Country, type Industry, type PackId, type Profile } from "../engine/model/detection";
import { identifierPacks } from "../engine/model/identifiers";
import { isOn, kindsOn, modelKinds } from "../engine/model/kinds";
import { markTypeLabel } from "../engine/model/markTypes";
import { modelSpec } from "../engine/model/modelSpec";
import type { AutoChoices } from "../engine/model/project";
import { plural } from "./marks";
import { SwitchTrack } from "./SwitchTrack";

// What Auto looks for (docs/designs/phased-workbench.md, section 2): its patterns and the model's
// kinds, in one card that opens from the top bar, and in Settings as the user's for all projects.

/** The names of the identifiers each pack adds, in the design's order. */
const addedNames = new Map<PackId, string[]>();
for (const [type, pack] of Object.entries(identifierPacks)) addedNames.set(pack, [...(addedNames.get(pack) ?? []), markTypeLabel(type)]);

const namesOf = (pack: PackId) => (addedNames.get(pack) ?? []).join(", ");

const shortNames: Readonly<Record<Country | Industry, string>> = {
  us: "US",
  uk: "UK",
  in: "India",
  ca: "Canada",
  au: "Australia",
  finance: "Finance",
  legal: "Legal",
  medical: "Medical",
};

/** The patterns chosen, in few words: up to two short names in the card's order, then a count. */
function patternsText({ countries: chosenCountries, industries: chosenIndustries }: Profile): string {
  const chosen = [...chosenCountries, ...chosenIndustries].map((pack) => shortNames[pack]);
  if (chosen.length === 0) return "Everywhere only";
  const named = chosen.slice(0, 2).join(", ");
  return chosen.length > 2 ? `${named} +${chosen.length - 2}` : named;
}

/** "India, Finance +1 · 7 kinds", or "· Model off" while the model does not run. */
function choicesText(choices: AutoChoices): string {
  const kinds = modelKinds(modelSpec, choices);
  return `${patternsText(choices.profile)} · ${kinds === undefined ? "Model off" : plural(kinds.length, "kind")}`;
}

const isChosen = ({ profile }: AutoChoices, pack: Country | Industry) => [...profile.countries, ...profile.industries].some((each) => each === pack);

/** `profile` with `pack` chosen or not, each list in the card's order. */
function withPack(profile: Profile, pack: Country | Industry, on: boolean): Profile {
  const keep = <T extends PackId>(all: readonly T[], chosen: readonly T[]) => all.filter((each) => (each === pack ? on : chosen.includes(each)));
  return { countries: keep(countries, profile.countries), industries: keep(industries, profile.industries) };
}

/** Every kind of the model, on or off, so a project's own choice stays as it was saved whatever the defaults become. */
const everyKind = (kinds: AutoChoices["kinds"]): AutoChoices["kinds"] => Object.fromEntries(modelSpec.kinds.map((kind) => [kind.id, isOn(kind, kinds)]));

// Those on by default first, each half in the spec's order.
const kindsInOrder = [...modelSpec.kinds].sort((a, b) => Number(b.onByDefault) - Number(a.onByDefault));

function Choice({ label, title, checked, disabled = false, onChange }: { readonly label: string; readonly title?: string; readonly checked: boolean; readonly disabled?: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <label title={title} className={`flex min-h-6.5 items-center gap-2 text-[13px] ${disabled ? "text-ink-muted" : ""}`}>
      <input type="checkbox" aria-description={title} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="size-4 shrink-0 accent-accent" />
      {label}
    </label>
  );
}

function PackChoices<T extends Country | Industry>({ legend, packs, choices, onChange }: ColumnsProps & { readonly legend: string; readonly packs: readonly T[] }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-semibold text-ink-muted">{legend}</legend>
      {packs.map((pack) => (
        <Choice key={pack} label={packNames[pack]} title={`Adds: ${namesOf(pack)}`} checked={isChosen(choices, pack)} onChange={(on) => onChange({ profile: withPack(choices.profile, pack, on) })} />
      ))}
    </fieldset>
  );
}

const headingStyle = "flex min-h-6 items-center justify-between font-bold";
const noteStyle = "mt-0.5 text-xs text-ink-muted";

interface ColumnsProps {
  readonly choices: AutoChoices;
  readonly onChange: (change: Partial<AutoChoices>) => void;
}

/** The patterns on the left, the model with its switch and its kinds on the right. */
export function ChoiceColumns({ choices, onChange }: ColumnsProps) {
  const patternsId = useId();
  const modelId = useId();
  const isModelOn = choices.auto === "patterns-and-model";
  return (
    <div className="grid grid-cols-2">
      <section aria-labelledby={patternsId} className="pr-4">
        <h3 id={patternsId} className={headingStyle}>
          Patterns
        </h3>
        <p className={noteStyle}>Always: {namesOf("universal")}</p>
        <div className="mt-2.5 grid grid-cols-2 gap-x-3.5">
          <PackChoices legend="Countries" packs={countries} choices={choices} onChange={onChange} />
          <PackChoices legend="Industries" packs={industries} choices={choices} onChange={onChange} />
        </div>
      </section>
      <section aria-labelledby={modelId} className="border-l border-rule pl-4">
        <h3 className={headingStyle}>
          <span id={modelId}>Model</span>
          <button
            type="button"
            role="switch"
            aria-labelledby={modelId}
            aria-checked={isModelOn}
            onClick={() => onChange({ auto: isModelOn ? "patterns" : "patterns-and-model" })}
            className="grid h-6 w-10 place-items-center rounded-full"
          >
            <SwitchTrack on={isModelOn} />
          </button>
        </h3>
        <p className={noteStyle}>Names and other values with no fixed format</p>
        <div role="group" aria-label="What the model looks for" className="mt-2.5 grid grid-cols-2 gap-x-3.5">
          {kindsInOrder.map((kind) => (
            <Choice key={kind.id} label={kind.name} disabled={!isModelOn} checked={isOn(kind, choices.kinds)} onChange={(on) => onChange({ kinds: { ...choices.kinds, [kind.id]: on } })} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** Whether two choices have Auto look for the same. */
const areSame = (a: AutoChoices, b: AutoChoices): boolean =>
  a.auto === b.auto && JSON.stringify([a.profile, kindsOn(modelSpec, a.kinds)]) === JSON.stringify([b.profile, kindsOn(modelSpec, b.kinds)]);

/**
 * The card's boxes while it is open, and what a press of Run Auto takes from them. The press closes
 * the card first, as any press outside it does, and closing drops what was changed: so the changed
 * boxes are kept as the press begins, for the click that ends it, to run once with them.
 */
export function useChoicesCard(saved: AutoChoices) {
  const [edited, setEdited] = useState<AutoChoices | undefined>(undefined);
  const pressed = useRef<AutoChoices | undefined>(undefined);
  const popoverRef = useRef<HTMLDivElement>(null);
  const changed = edited === undefined || areSame(edited, saved) ? undefined : edited;
  return {
    popoverRef,
    close: () => popoverRef.current?.hidePopover(),
    /** The boxes as the user has them; undefined while the card is closed. */
    edited,
    onOpen: () => setEdited(saved),
    onChange: (change: Partial<AutoChoices>) => setEdited((was) => ({ ...(was ?? saved), ...change })),
    onClose: () => setEdited(undefined),
    /** The pointer goes down on Run Auto. */
    onRunPressed: () => {
      pressed.current = changed;
    },
    /** Run Auto is clicked: what to run once with, if a box was changed: as the press began, or from the keyboard in the card still open. */
    takeOnce: (byPointer: boolean): AutoChoices | undefined => {
      const once = byPointer ? pressed.current : popoverRef.current?.matches(":popover-open") ? changed : undefined;
      pressed.current = undefined;
      return once;
    },
  };
}

export type ChoicesCard = ReturnType<typeof useChoicesCard>;

interface ChoicesButtonProps {
  readonly saved: AutoChoices;
  readonly card: ChoicesCard;
  /** Whether the card opens under the phase band, clear of the band's Run Auto. */
  readonly belowBand: boolean;
  /** Saves the choices for the project; what to say when that is refused. */
  readonly onSave: (choices: AutoChoices) => string | undefined;
  readonly canRun: boolean;
  /** Runs Auto once with the choices, storing nothing. */
  readonly onRunOnce: (choices: AutoChoices) => void;
}

/**
 * The top bar's one button for what Auto looks for, and the card it opens: Save for this project,
 * which stores every box, and Run once with these, which stores none. Escape or a press outside
 * closes it and drops what was changed.
 */
export function ChoicesButton({ saved, card, belowBand, onSave, canRun, onRunOnce }: ChoicesButtonProps) {
  const popoverId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const text = choicesText(saved);
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={popoverId}
        aria-haspopup="dialog"
        aria-label={`What Auto looks for: ${text}`}
        data-tour="patterns"
        className="choices-anchor flex items-center gap-1.5 rounded-md border border-rule bg-paper-raised py-1 pr-2 pl-2.5 text-xs whitespace-nowrap text-ink-muted hover:bg-paper-sunk hover:text-ink"
      >
        {text}
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d="m6 8 4 4 4-4" />
        </svg>
      </button>
      <Card id={popoverId} buttonRef={buttonRef} choices={card.edited ?? saved} {...{ card, belowBand, onSave, canRun, onRunOnce }} />
    </>
  );
}

function Card({
  id,
  buttonRef,
  choices,
  card,
  belowBand,
  onSave,
  canRun,
  onRunOnce,
}: Omit<ChoicesButtonProps, "saved"> & {
  readonly id: string;
  /** The button, which takes focus back when the card closes. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly choices: AutoChoices;
}) {
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const { popoverRef, close } = card;
  return (
    <div
      ref={popoverRef}
      id={id}
      popover="auto"
      role="dialog"
      aria-label="What Auto looks for"
      onToggle={(event) => {
        if (event.newState === "open") {
          card.onOpen();
          setRefusal(undefined);
          popoverRef.current?.querySelector("input")?.focus();
          return;
        }
        card.onClose();
        const focus = document.activeElement;
        if (focus === document.body || popoverRef.current?.contains(focus)) buttonRef.current?.focus();
      }}
      className={`choices-card w-160 max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-3.5 text-ink shadow-[0_4px_16px_rgb(31_27_22/0.16)] ${belowBand ? "below-band" : ""}`}
    >
      <ChoiceColumns choices={choices} onChange={card.onChange} />
      {refusal !== undefined && (
        <p role="alert" className="mt-3 rounded-md border border-mark/40 bg-fail-wash px-3 py-2 text-mark">
          {refusal}
        </p>
      )}
      <div className="-mx-3.5 mt-3.5 flex justify-end gap-2 border-t border-rule px-3.5 pt-3">
        <button
          type="button"
          disabled={!canRun}
          onClick={() => {
            close();
            onRunOnce(choices);
          }}
          className="rounded-md border border-rule px-3 py-1.5 enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          Run once with these
        </button>
        <button
          type="button"
          onClick={() => {
            const refused = onSave({ ...choices, kinds: everyKind(choices.kinds) });
            if (refused === undefined) close();
            else setRefusal(refused);
          }}
          className="rounded-md bg-done px-3.5 py-1.5 text-white hover:bg-done/85"
        >
          Save for this project
        </button>
      </div>
    </div>
  );
}
