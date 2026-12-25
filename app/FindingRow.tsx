import { useId, useState } from "react";
import type { Evidence, Finding } from "../engine/model/findings";
import { markTypeLabel, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { PageLink } from "./PageLink";
import { findingRowId, findingTickId, showFindingPlace } from "./pageGeometry";
import { PlacesCount, PlaceSteps } from "./PlaceSteps";
import { TypePicker } from "./TypePicker";
import { useKeptInView } from "./useKeptInView";

/** Why a finding was found, in the design's words; nothing for a model's finding that is no strong match, whose section names the model. `name` is the finding's identifier's name. */
function reasonText(evidence: Evidence, name: string): string | undefined {
  switch (evidence.kind) {
    case "checksum":
      return "passed its check";
    case "list":
      return `is a known ${evidence.list}`;
    case "label":
      return `next to the label ${evidence.label}`;
    case "companion":
      return `near a ${markTypeLabel(evidence.companion)}`;
    case "format":
      return `has the format of a ${name}`;
    // A model's strong finding is `labelled` (docs/designs/model-stage.md, Technical Plan, section 5; appendix C, C-6).
    case "model":
      return evidence.level === "labelled" ? "strong match" : undefined;
  }
}

/** "Edges moved in 2 of 3 places", or "Edges moved" for a value at one place; nothing where every place marks its value as found. */
function movedText({ places, spans }: Finding): string | undefined {
  const moved = spans.filter((span, at) => span.start !== places[at]?.start || span.end !== places[at]?.end).length;
  if (moved === 0) return undefined;
  return places.length === 1 ? "Edges moved" : `Edges moved in ${moved} of ${places.length} places`;
}

/** Why the finding has its type: the evidence for it, or, for a type no candidate has, the user's choice; nothing when no evidence is said. */
function reasonsText(finding: Finding, name: string): string | undefined {
  if (!finding.candidates.some(({ identifier }) => identifier === finding.type)) return "Chosen by user";
  const said = finding.reasons.flatMap((reason) => reasonText(reason, name) ?? []);
  return said.length === 0 ? undefined : said.join(", ");
}

const another = "another";

/** What a model row's type control says it is for (docs/designs/model-stage.md, P4). */
const modelTypeHint = "If the type is wrong, change it here. Unticking the row leaves this value in the file.";

/** Whether the model found the finding. */
const byModel = (finding: Finding) => finding.reasons.some(({ kind }) => kind === "model");

interface CandidatePickerProps {
  readonly id: string;
  readonly finding: Finding;
  /** Whether its type was last picked with the pointer, before its row moved to the new type's group. */
  readonly pickedByPointer: boolean;
  readonly onChoose: (type: MarkType, byPointer: boolean) => void;
  readonly onAnother: () => void;
}

/** The finding's type among its candidates, nearest label first, then the type the user picked if it is none of them, then "Another type…". */
function CandidatePicker({ id, finding, pickedByPointer, onChoose, onAnother }: CandidatePickerProps) {
  // A pick with the pointer leaves no outline, also once the row has moved to its new group; the keyboard brings it back.
  const [byPointer, setByPointer] = useState(pickedByPointer);
  const types = finding.candidates.map(({ identifier }) => identifier);
  const listed = types.includes(finding.type) ? types : [...types, finding.type];
  return (
    <select
      id={id}
      data-retype=""
      aria-label={`Type of ${finding.text}`}
      aria-description={byModel(finding) ? modelTypeHint : undefined}
      value={finding.type}
      onPointerDown={() => setByPointer(true)}
      onKeyDown={() => setByPointer(false)}
      onBlur={() => setByPointer(false)}
      onChange={(event) => {
        if (event.target.value === another) onAnother();
        else onChoose(event.target.value, byPointer);
      }}
      className={`max-w-full rounded border border-rule bg-paper-raised text-xs text-ink-muted ${byPointer ? "focus-visible:outline-none" : ""}`}
    >
      {listed.map((type) => (
        <option key={type} value={type}>
          {markTypeLabel(type)}
        </option>
      ))}
      <option value={another}>Another type…</option>
    </select>
  );
}

function PencilIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
      <path d="M3 13v-3l8-8 3 3-8 8Z" />
    </svg>
  );
}

/** A row's tint: the accent's while picked to merge, with a bar at its left; the mark's while selected. */
const rowTint = (picked: boolean, selected: boolean): string => {
  if (picked) return "bg-accent-wash shadow-[inset_3px_0_0_var(--color-accent)]";
  return selected ? "bg-mark-wash" : "";
};

/** The key help of a row's value, for a screen reader only (docs/designs/merge-findings.md, section 2). */
const pickHelp = "Control+Enter, or Command+Enter on a Mac, picks it to merge with other findings.";

/** Whether a click or a key press asks to pick: Cmd on a Mac, Ctrl elsewhere. */
export const asksToPick = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) => event.metaKey || event.ctrlKey;

interface FindingTitleProps {
  readonly id: string;
  readonly finding: Finding;
  readonly selected: boolean;
  /** Whether it is picked to merge: it then says "Picked" after the value. */
  readonly picked: boolean;
  readonly onSelect: () => void;
  readonly onPick: () => void;
}

/** The value as found: a link that selects it at its first place, or with Cmd or Ctrl picks it; plain text for a value with no place. */
function FindingTitle({ id, finding, selected, picked, onSelect, onPick }: FindingTitleProps) {
  const [first] = finding.places;
  if (first === undefined) {
    return (
      <span id={id} className="block truncate leading-6">
        {finding.text}
      </span>
    );
  }
  return (
    <div className="flex items-baseline gap-2">
      <PageLink
        id={id}
        page={first.page}
        onFollow={onSelect}
        aria-description={pickHelp}
        onClickCapture={(event) => {
          if (!asksToPick(event)) return;
          event.preventDefault();
          event.stopPropagation();
          onPick();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !asksToPick(event)) return;
          event.preventDefault();
          onPick();
        }}
        {...(selected && { "aria-current": "true" })}
        className={`block min-h-6 min-w-0 flex-1 truncate leading-6 hover:underline ${selected ? "font-medium" : ""}`}
      >
        {finding.text}
      </PageLink>
      {picked && <span className="shrink-0 text-xs font-semibold text-accent">Picked</span>}
    </div>
  );
}

/** The arrows that step through the finding's places, each step selecting it there and bringing the place into view. */
function FindingSteps({ finding, selectedPlace, onShow }: { readonly finding: Finding; readonly selectedPlace: number | undefined; readonly onShow: (place: number) => void }) {
  const { key, text, places } = finding;
  return (
    <PlaceSteps
      name={text}
      count={places.length}
      at={selectedPlace}
      page={selectedPlace === undefined ? undefined : places[selectedPlace]?.page}
      onStep={(place) => {
        onShow(place);
        const to = places[place];
        if (to !== undefined) showFindingPlace(key, place, to.page);
      }}
    />
  );
}

/** The pencil that opens the full type picker for a finding with one candidate; shown while its row is hovered or holds focus. */
function PencilButton({ finding, onPress }: { readonly finding: Finding; readonly onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Change the type of ${finding.text}`}
      aria-description={byModel(finding) ? modelTypeHint : undefined}
      title="Change the type"
      onClick={onPress}
      data-retype=""
      className="inline-flex size-6 items-center justify-center rounded opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-paper-sunk hover:text-ink focus-visible:opacity-100"
    >
      <PencilIcon />
    </button>
  );
}

interface FindingRowProps {
  readonly finding: Finding;
  /** Every type a mark can have, for the type picker. */
  readonly typeOptions: readonly MarkTypeOption[];
  /** While its edge handles are shown on the pages: which of its places was gone to last. */
  readonly selectedPlace: number | undefined;
  readonly onTicked: (ticked: boolean) => void;
  /** Shows the finding's edge handles on the pages. */
  readonly onSelect: () => void;
  /** Shows the finding's edge handles, at its `place`th place, and leaves focus on the row. */
  readonly onShow: (place: number) => void;
  /** Whether its type was last picked with the pointer in its candidates' picker. */
  readonly pickedByPointer: boolean;
  readonly onChoose: (type: MarkType, byPointer: boolean) => void;
  /** Whether it is picked to merge. */
  readonly picked: boolean;
  /** Adds it to the findings picked to merge, or takes it out. */
  readonly onPick: () => void;
}

/**
 * One finding: its tick, the value as found, its type (a picker where Auto mode found several,
 * else the type with a pencil to change it), its places, why it was found, and where its edges
 * were moved.
 */
export function FindingRow({ finding, typeOptions, selectedPlace, pickedByPointer, onTicked, onSelect, onShow, onChoose, picked, onPick }: FindingRowProps) {
  const nameId = useId();
  const textId = useId();
  const [picking, setPicking] = useState(false);
  const selected = selectedPlace !== undefined;
  const rowRef = useKeptInView<HTMLLIElement>(selected);
  const name = markTypeLabel(finding.type);
  const moved = movedText(finding);
  const reasons = reasonsText(finding, name);
  const several = finding.candidates.length > 1;
  return (
    // Tests read the value, its type and its places here, as the pack tests compare them with a truth file.
    <li
      ref={rowRef}
      id={findingRowId(finding.key)}
      data-key={finding.key}
      data-text={finding.text}
      data-identifier={finding.type}
      data-places={finding.places.length}
      className={`group relative flex items-start gap-2 border-b border-rule px-4 py-2 ${rowTint(picked, selected)}`}
    >
      <input
        type="checkbox"
        id={findingTickId(finding.key)}
        checked={finding.ticked}
        onChange={(event) => onTicked(event.target.checked)}
        aria-labelledby={`${nameId} ${textId}`}
        className="mt-1 size-4 shrink-0 accent-accent"
      />
      <div className="min-w-0 flex-1">
        <FindingTitle id={textId} finding={finding} selected={selected} picked={picked} onSelect={onSelect} onPick={onPick} />
        <p className="flex items-center gap-1 text-xs text-ink-muted">
          {several ? (
            <CandidatePicker id={nameId} finding={finding} pickedByPointer={pickedByPointer} onChoose={onChoose} onAnother={() => setPicking(true)} />
          ) : (
            <span id={nameId}>{name}</span>
          )}
          <span>
            · <PlacesCount count={finding.places.length} at={selectedPlace} />
          </span>
          {/* The arrows and the pencil are last on the line, so the room they keep while hidden leaves no gap between the type and its places. */}
          <FindingSteps finding={finding} selectedPlace={selectedPlace} onShow={onShow} />
          {!several && <PencilButton finding={finding} onPress={() => setPicking(true)} />}
        </p>
        {reasons !== undefined && <p className="text-xs text-ink-muted">{reasons}</p>}
        {moved === undefined ? null : <p className="text-xs text-warn">{moved}</p>}
      </div>
      {picking && (
        <div className="absolute top-full right-4 z-10">
          <TypePicker
            label={`Type for ${finding.text}`}
            options={typeOptions}
            initial={finding.type}
            onPick={(type) => {
              setPicking(false);
              onChoose(type.id, false);
            }}
            onCancel={() => setPicking(false)}
          />
        </div>
      )}
    </li>
  );
}
