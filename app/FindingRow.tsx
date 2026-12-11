import { useId, useState } from "react";
import type { Evidence, Finding } from "../engine/model/findings";
import { markTypeLabel, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { PageLink } from "./PageLink";
import { TypePicker } from "./TypePicker";
import { pagesList, plural } from "./marks";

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

/** "1 place, page 1", or "3 places, pages 1 and 4". */
function placesText({ places }: Finding): string {
  const pages = [...new Set(places.map(({ page }) => page + 1))].toSorted((a, b) => a - b);
  return `${plural(places.length, "place")}, ${pagesList(pages)}`;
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
const modelTypeHint = "If the type is wrong, change it here. Unticking the row means this value is not offered again in this document.";

/** Whether the model found the finding. */
const byModel = (finding: Finding) => finding.reasons.some(({ kind }) => kind === "model");

interface CandidatePickerProps {
  readonly id: string;
  readonly finding: Finding;
  readonly onChoose: (type: MarkType) => void;
  readonly onAnother: () => void;
}

/** The finding's type among its candidates, nearest label first, then the type the user picked if it is none of them, then "Another type…". */
function CandidatePicker({ id, finding, onChoose, onAnother }: CandidatePickerProps) {
  // A pick with the pointer leaves no outline; the keyboard brings it back.
  const [byPointer, setByPointer] = useState(false);
  const types = finding.candidates.map(({ identifier }) => identifier);
  const listed = types.includes(finding.type) ? types : [...types, finding.type];
  return (
    <select
      id={id}
      aria-label={`Type of ${finding.text}`}
      aria-description={byModel(finding) ? modelTypeHint : undefined}
      value={finding.type}
      onPointerDown={() => setByPointer(true)}
      onKeyDown={() => setByPointer(false)}
      onBlur={() => setByPointer(false)}
      onChange={(event) => {
        if (event.target.value === another) onAnother();
        else onChoose(event.target.value);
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

interface FindingRowProps {
  readonly finding: Finding;
  /** Every type a mark can have, for the type picker. */
  readonly typeOptions: readonly MarkTypeOption[];
  /** Whether its edge handles are shown on the pages. */
  readonly selected: boolean;
  readonly onTicked: (ticked: boolean) => void;
  /** Shows the finding's edge handles on the pages. */
  readonly onSelect: () => void;
  readonly onChoose: (type: MarkType) => void;
}

/**
 * One finding: its tick, the value as found, its type (a picker where Auto mode found several,
 * else the type with a pencil to change it), its places, why it was found, and where its edges
 * were moved.
 */
export function FindingRow({ finding, typeOptions, selected, onTicked, onSelect, onChoose }: FindingRowProps) {
  const nameId = useId();
  const textId = useId();
  const [picking, setPicking] = useState(false);
  const name = markTypeLabel(finding.type);
  const [first] = finding.places;
  const moved = movedText(finding);
  const reasons = reasonsText(finding, name);
  const several = finding.candidates.length > 1;
  return (
    // Tests read the value, its type and its places here, as the pack tests compare them with a truth file.
    <li data-text={finding.text} data-identifier={finding.type} data-places={finding.places.length} className="group relative flex items-start gap-2 border-b border-rule px-4 py-2">
      <input
        type="checkbox"
        checked={finding.ticked}
        onChange={(event) => onTicked(event.target.checked)}
        aria-labelledby={`${nameId} ${textId}`}
        className="mt-1 size-4 shrink-0 accent-accent"
      />
      <div className="min-w-0 flex-1">
        {first === undefined ? (
          <span id={textId} className="block truncate leading-6">
            {finding.text}
          </span>
        ) : (
          <PageLink
            id={textId}
            page={first.page}
            onFollow={onSelect}
            {...(selected && { "aria-current": "true" })}
            className={`block min-h-6 truncate leading-6 hover:underline ${selected ? "font-medium" : ""}`}
          >
            {finding.text}
          </PageLink>
        )}
        <p className="flex items-center gap-1 text-xs text-ink-muted">
          {several ? (
            <CandidatePicker id={nameId} finding={finding} onChoose={onChoose} onAnother={() => setPicking(true)} />
          ) : (
            <span id={nameId}>{name}</span>
          )}
          <span>· {placesText(finding)}</span>
          {/* Last on the line, so the room it keeps while hidden leaves no gap between the type and its places. */}
          {!several && (
            <button
              type="button"
              aria-label={`Change the type of ${finding.text}`}
              aria-description={byModel(finding) ? modelTypeHint : undefined}
              title="Change the type"
              onClick={() => setPicking(true)}
              className="inline-flex size-6 items-center justify-center rounded opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-paper-sunk hover:text-ink focus-visible:opacity-100"
            >
              <PencilIcon />
            </button>
          )}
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
              onChoose(type.id);
            }}
            onCancel={() => setPicking(false)}
          />
        </div>
      )}
    </li>
  );
}
