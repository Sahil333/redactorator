import { useId } from "react";
import type { Evidence, Finding } from "../engine/model/findings";
import { markTypeLabel } from "../engine/model/markTypes";
import { PageLink } from "./PageLink";
import { pagesList, plural } from "./marks";

/** Why a finding was found, in the design's words. `name` is the finding's identifier's name. */
function reasonText(evidence: Evidence, name: string): string {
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
    case "model":
      return "found by a model";
  }
}

/** "1 place, page 1", or "3 places, pages 1 and 4". */
function placesText({ places }: Finding): string {
  const pages = [...new Set(places.map(({ page }) => page + 1))].toSorted((a, b) => a - b);
  return `${plural(places.length, "place")}, ${pagesList(pages)}`;
}

/** How many of the finding's places mark a span wider than the value as found there. */
const widerPlaces = ({ places, spans }: Finding): number =>
  spans.filter((span, at) => {
    const place = places[at];
    return place !== undefined && (span.start < place.start || span.end > place.end);
  }).length;

interface IdentifierPickerProps {
  readonly id: string;
  readonly finding: Finding;
  readonly onChoose: (candidate: number) => void;
}

/** The finding's identifier among its candidates: those as strong as the default first, then the weaker ones in a group of their own. */
function IdentifierPicker({ id, finding, onChoose }: IdentifierPickerProps) {
  const level = finding.candidates[0]?.level;
  const strong: { readonly index: number; readonly name: string }[] = [];
  const weaker: typeof strong = [];
  finding.candidates.forEach(({ identifier, level: own }, index) => (own === level ? strong : weaker).push({ index, name: markTypeLabel(identifier) }));
  const option = ({ index, name }: (typeof strong)[number]) => (
    <option key={index} value={index}>
      {name}
    </option>
  );
  return (
    <select
      id={id}
      aria-label={`Type of ${finding.text}`}
      value={finding.chosen}
      onChange={(event) => onChoose(Number(event.target.value))}
      className="max-w-full rounded border border-rule bg-paper-raised text-xs text-ink-muted"
    >
      {strong.map(option)}
      {weaker.length > 0 ? <optgroup label={`Other possible types (${weaker.length})`}>{weaker.map(option)}</optgroup> : null}
    </select>
  );
}

interface FindingRowProps {
  readonly finding: Finding;
  /** Whether its edge handles are shown on the pages. */
  readonly selected: boolean;
  readonly onTicked: (ticked: boolean) => void;
  /** Shows the finding's edge handles on the pages. */
  readonly onSelect: () => void;
  readonly onChoose: (candidate: number) => void;
}

/**
 * One found value: its tick, the exact text that would be removed, its identifier's name or a
 * picker among its candidates, its places, why it was found, and where its edges reach wider.
 */
export function FindingRow({ finding, selected, onTicked, onSelect, onChoose }: FindingRowProps) {
  const nameId = useId();
  const textId = useId();
  const identifier = finding.candidates[finding.chosen]?.identifier ?? "";
  const name = markTypeLabel(identifier);
  const [first] = finding.places;
  const wider = widerPlaces(finding);
  return (
    // Tests read the value, its identifier and its places here, as the pack tests compare them with a truth file.
    <li data-text={finding.text} data-identifier={identifier} data-places={finding.places.length} className="flex items-start gap-2 border-b border-rule px-4 py-2">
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
        <p className="text-xs text-ink-muted">
          {finding.candidates.length > 1 ? <IdentifierPicker id={nameId} finding={finding} onChoose={onChoose} /> : <span id={nameId}>{name}</span>} · {placesText(finding)}
        </p>
        <p className="text-xs text-ink-muted">{finding.reasons.map((reason) => reasonText(reason, name)).join(", ")}</p>
        {wider > 0 ? <p className="text-xs text-ink-muted">{`Wider in ${wider} of ${finding.places.length} places.`}</p> : null}
      </div>
    </li>
  );
}
