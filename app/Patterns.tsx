import { useId, useState, type RefObject } from "react";
import type { Result } from "../engine/api/errors";
import { countries, industries, packNames, type Country, type Industry, type PackId, type Profile } from "../engine/model/detection";
import { identifierPacks } from "../engine/model/identifiers";
import { markTypeLabel } from "../engine/model/markTypes";
import { errorText } from "./errors";

/** The names of the identifiers each pack adds, in the design's order. */
const addedNames = new Map<PackId, string[]>();
for (const [type, pack] of Object.entries(identifierPacks)) addedNames.set(pack, [...(addedNames.get(pack) ?? []), markTypeLabel(type)]);

const namesOf = (pack: PackId) => addedNames.get(pack) ?? [];

/** "a, b and c". */
function inWords(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}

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

/** The chip's words for a profile: up to two short names in the chooser's order, then a count; "Universal only" with nothing chosen. */
export function chipText(profile: Profile | undefined): string {
  const chosen = [...(profile?.countries ?? []), ...(profile?.industries ?? [])].map((pack) => shortNames[pack]);
  if (chosen.length === 0) return "Universal only";
  const named = chosen.slice(0, 2).join(", ");
  return chosen.length > 2 ? `${named} +${chosen.length - 2}` : named;
}

const chosenIn = (profile: Profile | undefined): ReadonlySet<PackId> => new Set([...(profile?.countries ?? []), ...(profile?.industries ?? [])]);

const profileOf = (chosen: ReadonlySet<PackId>): Profile => ({
  countries: countries.filter((pack) => chosen.has(pack)),
  industries: industries.filter((pack) => chosen.has(pack)),
});

const toggled = (chosen: ReadonlySet<PackId>, pack: PackId, on: boolean): ReadonlySet<PackId> => {
  const next = new Set(chosen);
  if (on) next.add(pack);
  else next.delete(pack);
  return next;
};

interface ChoiceGroupProps {
  readonly legend: string;
  readonly packs: readonly PackId[];
  readonly chosen: ReadonlySet<PackId>;
  readonly onToggle: (pack: PackId, on: boolean) => void;
  /** The line under each choice, read as its description; none in the compact popover. */
  readonly describe?: (pack: PackId) => string;
}

/** "Adds: …", the identifiers a choice adds. */
const adds = (pack: PackId) => `Adds: ${namesOf(pack).join(", ")}`;

function ChoiceGroup({ legend, packs, chosen, onToggle, describe }: ChoiceGroupProps) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2 font-semibold">{legend}</legend>
      {packs.map((pack) => (
        <Choice key={pack} pack={pack} checked={chosen.has(pack)} onChange={(on) => onToggle(pack, on)} description={describe?.(pack)} />
      ))}
    </fieldset>
  );
}

interface ChoiceProps {
  readonly pack: PackId;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
  readonly description: string | undefined;
}

/** One choice, with its description written out under it. */
function Choice({ pack, checked, onChange, description }: ChoiceProps) {
  const id = useId();
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2">
      <input
        id={`${id}-box`}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={description === undefined ? undefined : `${id}-adds`}
        className="size-4 shrink-0 translate-y-0.5 accent-accent"
      />
      <label htmlFor={`${id}-box`} className="font-medium">
        {packNames[pack]}
      </label>
      {description !== undefined && (
        <p id={`${id}-adds`} className="col-start-2 text-sm text-ink-muted">
          {description}
        </p>
      )}
    </div>
  );
}

interface PatternsSectionProps {
  readonly profile: Profile | undefined;
  readonly onSetProfile: (profile: Profile) => Result<void>;
}

/** The settings panel's Patterns: the countries and industries, each with what it adds. A change is stored at once. */
export function PatternsSection({ profile, onSetProfile }: PatternsSectionProps) {
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const chosen = chosenIn(profile);
  function onToggle(pack: PackId, on: boolean) {
    const set = onSetProfile(profileOf(toggled(chosen, pack, on)));
    setRefusal(set.ok ? undefined : errorText(set.error));
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-muted">Every run looks for {inWords(namesOf("universal"))}, whatever you choose.</p>
      {refusal !== undefined && (
        <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2 text-mark">
          {refusal}
        </p>
      )}
      <ChoiceGroup legend="Countries" packs={countries} chosen={chosen} onToggle={onToggle} describe={adds} />
      <ChoiceGroup legend="Industries" packs={industries} chosen={chosen} onToggle={onToggle} describe={adds} />
    </div>
  );
}

interface PatternsPopoverProps {
  readonly id: string;
  readonly popoverRef: RefObject<HTMLDivElement | null>;
  /** The chip, which takes focus back when the popover closes. */
  readonly chipRef: RefObject<HTMLButtonElement | null>;
  readonly profile: Profile | undefined;
  /** Stores the choice; a refusal keeps the popover open with its sentence. */
  readonly onSave: (profile: Profile) => Result<void>;
  readonly canRun: boolean;
  /** Runs once with the choice, storing nothing. */
  readonly onRunOnce: (profile: Profile) => void;
  readonly onClosed: () => void;
}

/**
 * The chip's popover: the countries and industries, with Save, which stores the choice for the
 * project, and "Run once with these", which runs with it and stores nothing. Escape or a click
 * outside closes it.
 */
export function PatternsPopover({ id, popoverRef, chipRef, profile, onSave, canRun, onRunOnce, onClosed }: PatternsPopoverProps) {
  const titleId = useId();
  const [chosen, setChosen] = useState<ReadonlySet<PackId>>(() => chosenIn(profile));
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const onToggle = (pack: PackId, on: boolean) => setChosen((current) => toggled(current, pack, on));
  const close = () => popoverRef.current?.hidePopover();

  return (
    <div
      ref={popoverRef}
      id={id}
      popover="auto"
      role="dialog"
      aria-labelledby={titleId}
      onToggle={(event) => {
        if (event.newState === "open") {
          // Each opening starts from the project's choice as it is now.
          setChosen(chosenIn(profile));
          setRefusal(undefined);
          popoverRef.current?.querySelector("input")?.focus();
          return;
        }
        const focus = document.activeElement;
        if (focus === document.body || popoverRef.current?.contains(focus)) chipRef.current?.focus();
        onClosed();
      }}
      className="patterns-popover w-[22rem] max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-4 text-ink shadow-[0_4px_16px_rgb(31_27_22/0.16)]"
    >
      <h2 id={titleId} className="font-display font-semibold text-base">
        Patterns
      </h2>
      <p className="mb-3 text-ink-muted">Always: {namesOf("universal").join(", ")}</p>
      <div className="grid grid-cols-2 gap-4">
        <ChoiceGroup legend="Countries" packs={countries} chosen={chosen} onToggle={onToggle} />
        <ChoiceGroup legend="Industries" packs={industries} chosen={chosen} onToggle={onToggle} />
      </div>
      {refusal !== undefined && (
        <p role="alert" className="mt-3 rounded-md border border-mark/40 bg-fail-wash px-3 py-2 text-mark">
          {refusal}
        </p>
      )}
      <div className="-mx-4 mt-4 flex justify-end gap-2 border-t border-rule px-4 pt-3">
        <button
          type="button"
          disabled={!canRun}
          onClick={() => {
            close();
            onRunOnce(profileOf(chosen));
          }}
          className="rounded-md border border-rule px-3 py-1.5 enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          Run once with these
        </button>
        <button
          type="button"
          onClick={() => {
            const saved = onSave(profileOf(chosen));
            if (saved.ok) close();
            else setRefusal(errorText(saved.error));
          }}
          className="rounded-md bg-ink px-3.5 py-1.5 text-paper hover:bg-ink/85"
        >
          Save
        </button>
      </div>
    </div>
  );
}
