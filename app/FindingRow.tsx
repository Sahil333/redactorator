import { useId, useState } from "react";
import { isAll, type Evidence, type Finding, type FindingPlace } from "../engine/model/findings";
import { markTypeLabel, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { FindingPlaces, type PageTexts } from "./FindingPlaces";
import { numberedPlaces } from "./foundPlaces";
import { PageLink } from "./PageLink";
import { findingRowId, findingTickId } from "./pageGeometry";
import { TickBox } from "./TickBox";
import { RowTypePicker } from "./TypePicker";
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
      className={`max-w-full min-w-0 rounded border border-rule bg-paper-raised text-xs text-ink-muted ${byPointer ? "focus-visible:outline-none" : ""}`}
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

/** Whether Auto mode found several types for it, which it then offers in a picker of their own. */
const hasCandidates = ({ candidates }: Finding) => candidates.length > 1;

/** The finding's type before its places: a picker of its candidates, or its name. */
function FindingType({ id, finding, ...picker }: CandidatePickerProps) {
  const name = markTypeLabel(finding.type);
  return (
    <>
      {hasCandidates(finding) ? (
        <CandidatePicker id={id} finding={finding} {...picker} />
      ) : (
        <span id={id} title={name} className="min-w-0 truncate">
          {name}
        </span>
      )}
      <span aria-hidden="true">·{" "}</span>
    </>
  );
}

/** Why the finding was found, and where its edges were moved. */
function FindingNotes({ finding }: { readonly finding: Finding }) {
  const reasons = reasonsText(finding, markTypeLabel(finding.type));
  const moved = movedText(finding);
  return (
    <>
      {reasons !== undefined && <p className="text-xs text-ink-muted">{reasons}</p>}
      {moved !== undefined && <p className="text-xs text-warn">{moved}</p>}
    </>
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

/** The value as found: a link that selects it at its first place, or with Cmd or Ctrl picks it. */
function FindingTitle({ id, finding, selected, picked, onSelect, onPick }: FindingTitleProps) {
  const [first] = numberedPlaces(finding);
  if (first === undefined) return null;
  return (
    <div className="flex items-baseline gap-2">
      <PageLink
        id={id}
        page={first.span.page}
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
      className="inline-flex size-6 shrink-0 items-center justify-center rounded opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-paper-sunk hover:text-ink focus-visible:opacity-100"
    >
      <PencilIcon />
    </button>
  );
}

interface FindingRowProps extends PageTexts {
  readonly finding: Finding;
  /** Every type a mark can have, for the type picker. */
  readonly typeOptions: readonly MarkTypeOption[];
  /** While its edge handles are shown on the pages: which of its places was gone to last, by its number. */
  readonly selectedPlace: number | undefined;
  /** Ticks or unticks every place of it. */
  readonly onTicked: (ticked: boolean) => void;
  /** Ticks or unticks some of its places, or its more places. */
  readonly onPlaces: (places: readonly FindingPlace[] | "more", ticked: boolean) => void;
  /** Shows the finding's edge handles on the pages. */
  readonly onSelect: () => void;
  /** Shows the finding's edge handles, at its place of that number, and leaves focus on the row. */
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
 * One finding: its tick, for every place of its value, the value as found, its type (a picker where
 * Auto mode found several, else the type with a pencil to change it), its places, why it was found,
 * and where its edges were moved.
 */
export function FindingRow({ finding, typeOptions, selectedPlace, pickedByPointer, onTicked, onPlaces, onSelect, onShow, onChoose, picked, onPick, texts, onNeedText }: FindingRowProps) {
  const nameId = useId();
  const textId = useId();
  const [picking, setPicking] = useState(false);
  const selected = selectedPlace !== undefined;
  const rowRef = useKeptInView<HTMLLIElement>(selected);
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
      <TickBox
        id={findingTickId(finding.key)}
        all={isAll(finding, true)}
        some={finding.ticked}
        onTick={onTicked}
        aria-labelledby={`${nameId} ${textId}`}
        className="mt-1 size-4 shrink-0 accent-accent"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start">
          <div className="min-w-0 flex-1">
            <FindingTitle id={textId} finding={finding} selected={selected} picked={picked} onSelect={onSelect} onPick={onPick} />
          </div>
          {!hasCandidates(finding) && <PencilButton finding={finding} onPress={() => setPicking(true)} />}
        </div>
        <FindingPlaces
          finding={finding}
          selectedPlace={selectedPlace}
          onShow={onShow}
          onPlaces={onPlaces}
          texts={texts}
          onNeedText={onNeedText}
          type={
            <FindingType id={nameId} finding={finding} pickedByPointer={pickedByPointer} onChoose={onChoose} onAnother={() => setPicking(true)} />
          }
        >
          <FindingNotes finding={finding} />
        </FindingPlaces>
      </div>
      {picking && (
        <RowTypePicker
          label={`Type for ${finding.text}`}
          options={typeOptions}
          initial={finding.type}
          onPick={(type) => {
            setPicking(false);
            onChoose(type.id, false);
          }}
          onCancel={() => setPicking(false)}
        />
      )}
    </li>
  );
}
