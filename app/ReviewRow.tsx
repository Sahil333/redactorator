import { useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { PageText, PlacedImage } from "../engine/model/document";
import type { Evidence, Finding } from "../engine/model/findings";
import type { PageIndex } from "../engine/model/geometry";
import { anchorOf } from "../engine/model/images";
import { markName, markPages, type Mark } from "../engine/model/marks";
import { markTypeLabel, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { rangeText } from "../engine/model/pageText";
import { partlyHiddenBy } from "../engine/model/places";
import { mergeNames, pagesLabel, pagesList, plural } from "./marks";
import { PageLink } from "./PageLink";
import { rowId } from "./pageGeometry";
import { hiddenText, NotSpread, PlaceArrows, PlaceList, PlacesToggle, RowMenu } from "./PlaceTicks";
import { TickBox } from "./TickBox";
import { RowTypePicker } from "./TypePicker";
import { useKeptInView } from "./useKeptInView";
import { useLiveText } from "./liveEdge";
import { canMerge, type Merging } from "./useMerging";
import type { Review, RowPlace, ValueRow } from "./useReview";

/** The text of the pages read so far, and what asks for another's. */
export interface PageTexts {
  readonly texts: ReadonlyMap<PageIndex, PageText>;
  readonly onNeedText: (page: PageIndex) => void;
}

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

/** Why the finding has its type: the evidence for it, or, for a type no candidate has, the user's choice, here or in another document; nothing when no evidence is said. */
function reasonsText({ candidates, type, typeFrom, reasons }: Finding): string | undefined {
  if (!candidates.some(({ identifier }) => identifier === type)) return typeFrom === "project" ? "Type from another document" : "Chosen by user";
  const said = reasons.flatMap((reason) => reasonText(reason, markTypeLabel(type)) ?? []);
  return said.length === 0 ? undefined : said.join(", ");
}

/** What a row of the model's type control says it is for (docs/designs/model-stage.md, P4). */
const modelTypeHint = "If the type is wrong, change it here. Unticking the row leaves this value in the file.";

/** What a row says of a value that no run found and no hand marked: it came from the gate, or a build that recorded no source marked it. */
function originText({ section, marks: [first] }: ValueRow): string | undefined {
  if (section !== "manual" || first === undefined || first.source === "manual") return undefined;
  return first.source === "project" || first.isNew ? "From another document" : "Made before versions";
}

/** "page 2", "pages 2–3" for one mark across pages, or "3 places, pages 1 and 4". */
function whereText({ places }: ValueRow): string {
  const [first, second] = places;
  if (second === undefined && "mark" in first.of) return pagesLabel(first.of.mark.target);
  const pages = [...new Set(places.flatMap(({ of, page }): readonly PageIndex[] => ("mark" in of ? markPages(of.mark.target) : [page])))].toSorted((a, b) => a - b).map((page) => page + 1);
  return places.length === 1 ? pagesList(pages) : `${plural(places.length, "place")}, ${pagesList(pages)}`;
}

/** "Jane Roe on page 2", or in a text, whose sheet has no number, "Jane Roe". */
const nameWhere = (row: ValueRow, texts: PageTexts["texts"]): string => ([...texts.values()].some(({ size }) => size !== undefined) ? row.name : `${row.name} on ${whereText(row)}`);

/** Whether a row is a box that approving won't spread: one not yet anchored, and mostly on no image. */
function staysPut({ marks: [first] }: ValueRow, images: readonly PlacedImage[] | undefined): boolean {
  const target = first?.target;
  return target?.kind === "box" && target.image === undefined && images !== undefined && anchorOf(target.page, target.box, images) === undefined;
}

const another = "another";

interface CandidatePickerProps {
  readonly finding: Finding;
  readonly name: string;
  readonly disabled: boolean;
  /** Whether its type was last picked with the pointer, before its row moved to the new type's group. */
  readonly pickedByPointer: boolean;
  readonly onChoose: (type: MarkType, byPointer: boolean) => void;
  readonly onAnother: () => void;
}

/** The type of a value Auto found several for, among them, nearest label first, then the type the user picked if it is none of them, then "Another type…". */
function CandidatePicker({ finding, name, disabled, pickedByPointer, onChoose, onAnother }: CandidatePickerProps) {
  // A pick with the pointer leaves no outline, also once the row has moved to its new group; the keyboard brings it back.
  const [byPointer, setByPointer] = useState(pickedByPointer);
  const types = finding.candidates.map(({ identifier }) => identifier);
  const listed = types.includes(finding.type) ? types : [...types, finding.type];
  return (
    <select
      data-retype=""
      aria-label={`Type of ${name}`}
      aria-description={finding.reasons.some(({ kind }) => kind === "model") ? modelTypeHint : undefined}
      disabled={disabled}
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

/** Whether a click or a key press asks to pick: Cmd on a Mac, Ctrl elsewhere. */
export const asksToPick = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }) => event.metaKey || event.ctrlKey;

/** The key help of picking to merge, for a screen reader only (docs/designs/phased-workbench.md, section 5). */
const pickHelp = {
  first: "Control+Enter, or Command+Enter on a Mac, picks it to merge with other values.",
  next: "Enter picks it to merge, or takes it out. Escape cancels.",
} as const;

const tag = "shrink-0 rounded px-1 py-px text-[10px] leading-3 font-medium text-paper-raised";

/** The row's name; of the row whose edge is moving, what it would read as. */
const RowName = ({ row: { key, name } }: { readonly row: ValueRow }) => useLiveText(key) ?? name;

/** "Picked", and of a value with several places which of them: "Picked · 1 of 3"; or, where the merge takes them all, "Picked · all 3 places". */
function pickedText(row: ValueRow, merging: Merging): string {
  if (merging.takesAll && row.places.length > 1) return `Picked · all ${row.places.length} places`;
  const at = merging.pickedIn(row);
  const which = at.toSorted((a, b) => a - b).map((each) => each + 1).join(", ");
  return at.length === 0 || row.places.length < 2 ? "Picked" : `Picked · ${which} of ${row.places.length}`;
}

interface RowTitleProps {
  readonly row: ValueRow;
  readonly selected: boolean;
  /** The picking of values to merge; undefined where none can be, on an approved document or the cleaned pages. */
  readonly merging: Merging | undefined;
  readonly onSelect: () => void;
}

/** The value, a link that selects it at its first place, or with Cmd or Ctrl picks it; after "Mark again" for one with a place that no longer matches its page, and "New" for one a run found since the last version. While values are picked a plain click picks it too. */
function RowTitle({ row, selected, merging, onSelect }: RowTitleProps) {
  const { places, isNew, name } = row;
  const [first] = places;
  const pickOn = (event: MouseEvent | KeyboardEvent) => {
    if (merging === undefined || !(merging.isOn || asksToPick(event))) return;
    event.preventDefault();
    event.stopPropagation();
    merging.toggle(row);
  };
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {places.some(({ lost }) => lost) && <span className={`${tag} bg-mark`}>Mark again</span>}
      {isNew && <span className={`${tag} bg-accent`}>New</span>}
      <PageLink
        page={first.page}
        {...("mark" in first.of && { mark: first.of.mark.id })}
        onFollow={onSelect}
        aria-description={merging && canMerge(row) ? pickHelp[merging.isOn ? "next" : "first"] : undefined}
        onClickCapture={pickOn}
        onKeyDown={(event) => {
          if (event.key === "Enter" && asksToPick(event)) pickOn(event);
        }}
        {...(selected && { "aria-current": "true" })}
        title={name}
        className={`block min-h-6 min-w-0 truncate leading-6 hover:underline ${selected ? "font-medium" : ""}`}
      >
        <RowName row={row} />
      </PageLink>
      {merging?.has(row) === true && <span className="ml-auto shrink-0 text-xs font-semibold text-accent">{pickedText(row, merging)}</span>}
    </div>
  );
}

/** What every row of the list shares. */
export interface RowShared extends PageTexts {
  readonly review: Review;
  /** Whether the values can be changed now; an approved document's rows offer no change at all. */
  readonly canEdit: boolean;
  readonly approved: boolean;
  readonly typeOptions: readonly MarkTypeOption[];
  /** The document's images a box can spread over; undefined until they are read. */
  readonly images: readonly PlacedImage[] | undefined;
  /** Every mark of the document, one of which can hide part of a place left visible. */
  readonly marks: readonly Mark[];
  readonly labelling: boolean;
  readonly onHighlight: (mark: Mark["id"] | undefined) => void;
  readonly merging: Merging | undefined;
}

interface ReviewRowProps {
  readonly row: ValueRow;
  readonly shared: RowShared;
  /** Which of its places is selected, by its order; undefined while none is. */
  readonly at: number | undefined;
  /** One of its marks is pointed at, here or on its page. */
  readonly highlighted: boolean;
  readonly pickedByPointer: boolean;
  /** Types it as `type`, which moves it to that type's group. */
  readonly onRetype: (type: MarkType, byPointer: boolean) => void;
  readonly onRemove: () => void;
  readonly onSplit: () => void;
}

/** How a row looks while values are picked to merge, picked itself, or selected or pointed at. */
const tintOf = (isPicking: boolean, isPicked: boolean, strong: boolean): string => `${isPicking ? "cursor-pointer" : ""} ${isPicked ? "bg-accent-wash shadow-[inset_3px_0_0_var(--color-accent)]" : strong ? "bg-mark-wash" : ""}`;

const ticksOf = (places: readonly RowPlace[]) => places.filter(({ ticked }) => ticked).length;

const isMore = ({ of }: RowPlace, finding: Finding | undefined): boolean => "found" in of && finding !== undefined && of.found.number >= finding.places.length;

/** The row's places: how many it has and hides, which opens their list; the arrows through them; and under it "9 not found by Auto", with a tick of their own. */
function RowPlaces({ row, shared, at, pickedAt, type }: Pick<ReviewRowProps, "row" | "shared" | "at"> & { readonly pickedAt: number | undefined; readonly type: MarkType | undefined }) {
  const [open, setOpen] = useState(false);
  const { name, places, finding, more } = row;
  const { review, approved, canEdit, merging } = shared;
  // While a place of the row is picked to merge, the arrows and the list move the pick.
  const { stepPick, movePick } = merging !== undefined && pickedAt !== undefined ? merging : { stepPick: review.go, movePick: review.go };
  const moreOnes = more === 0 ? [] : places.filter((place) => isMore(place, finding));
  const list = approved || places.length < 2 ? undefined : { open, onToggle: () => setOpen((was) => !was) };
  return (
    <>
      <div className="flex min-h-6 min-w-0 flex-1 items-center gap-x-1 text-xs text-ink-muted">
        {type !== undefined && <span className="sr-only">{markTypeLabel(type)} · </span>}
        <PlacesToggle name={name} words={hiddenText(places.length, ticksOf(places))} list={list} />
        {row.reach === "here" && !staysPut(row, shared.images) && <NotSpread />}
        <PlaceArrows name={name} count={places.length} at={at} page={at === undefined ? undefined : places[at]?.page} onStep={(to) => stepPick(row, to)} />
      </div>
      {more > 0 && (
        <label className="flex min-h-6 w-fit basis-full items-center gap-1.5 text-xs text-ink-muted">
          <TickBox
            aria-label={`${more} not found by Auto, places of ${name}`}
            all={ticksOf(moreOnes) === more}
            some={ticksOf(moreOnes) > 0}
            disabled={!canEdit}
            onTick={(ticked) => review.tickMore(row, ticked)}
            className="size-3.5 shrink-0 accent-mark disabled:opacity-40"
          />
          {more} not found by Auto
        </label>
      )}
      {list?.open === true && (
        <div className="min-w-0 basis-full">
          <PlaceList
            name={name}
            places={places.map((place) => {
              const { page, text, pieces } = place;
              const pageText = shared.texts.get(page);
              return { ...place, text: text ?? (pieces && pageText ? rangeText(pageText, pieces[0].start, pieces[0].end) : name) };
            })}
            at={at}
            texts={shared.texts}
            onNeedText={shared.onNeedText}
            disabled={!canEdit}
            onToggle={(index) => {
              const place = places[index];
              if (place !== undefined) review.tickPlace(place);
            }}
            onShow={(index) => movePick(row, index)}
          />
        </div>
      )}
    </>
  );
}

/** The other spellings of a one value merge, quietly under the main one: "also A S H O K R A O". */
export function OtherSpellings({ spellings: [, ...others] }: { readonly spellings: readonly { readonly text: string }[] }) {
  if (others.length === 0) return null;
  return <p className="-mt-0.5 text-xs break-words text-ink-muted">also {others.map(({ text }) => text).join(", ")}</p>;
}

/** What the row says under its places: why Auto found it, while it is selected; which merge made it; what hides part of it; and where it came from. */
function RowNotes({ row, shared: { marks, approved, images }, selected }: Pick<ReviewRowProps, "row" | "shared"> & { readonly selected: boolean }) {
  const { finding, places } = row;
  const why = selected && finding !== undefined ? reasonsText(finding) : undefined;
  const partlyBy = places.flatMap(({ of, ticked }) => ("mark" in of && !ticked ? (partlyHiddenBy(marks, of.mark) ?? []) : []))[0];
  const origin = approved ? undefined : originText(row);
  const note = "text-xs text-ink-muted";
  return (
    <>
      {partlyBy !== undefined && <p className="text-xs text-warn">Partly hidden by {markName(partlyBy)}</p>}
      {why !== undefined && <p className={note}>{why}</p>}
      {!approved && row.merge !== undefined && <p className={note}>{row.merge === "plain" ? "Merged" : mergeNames[row.merge]}</p>}
      {origin !== undefined && <p className={note}>{origin}</p>}
      {staysPut(row, images) && <p className={note}>Stays in this document</p>}
    </>
  );
}

/** Labelling mode's link id, on a row with marks. */
function LinkField({ mark, where, disabled, onLink }: { readonly mark: Mark; readonly where: string; readonly disabled: boolean; readonly onLink: Review["link"] }) {
  return (
    <input
      aria-label={`Link id for ${where}`}
      placeholder="Link id"
      disabled={disabled}
      value={mark.linkId}
      onChange={(event) => onLink(mark, event.target.value)}
      className="mt-1 block h-7 w-full rounded border border-field bg-field-fill px-2 text-xs placeholder:text-ink-muted disabled:opacity-40"
    />
  );
}

/** Delete removes the row while the values can be changed, unless it is pressed in a field. */
function removeOnDelete(event: KeyboardEvent, canEdit: boolean, remove: () => void) {
  if (event.key !== "Delete" || event.target instanceof HTMLInputElement || !canEdit) return;
  event.preventDefault();
  remove();
}

/** The row's ⋯ menu: Spread, Change type, Merge with…, Main spelling, Split and Remove. */
function RowActions({ row, where, shared: { review, images, canEdit, merging }, onRetype, onRemove, onSplit }: Pick<ReviewRowProps, "row" | "shared" | "onRemove" | "onSplit"> & { readonly where: string; readonly onRetype: () => void }) {
  const byModel = row.finding?.reasons.some(({ kind }) => kind === "model") === true;
  return (
    <div className="-my-1 shrink-0">
      <RowMenu
        name={row.name}
        where={where}
        reach={row.reach}
        stays={staysPut(row, images)}
        disabled={!canEdit}
        onReach={(reach) => review.setReach(row, reach)}
        onRetype={onRetype}
        typeHint={byModel ? modelTypeHint : undefined}
        onMerge={merging && canMerge(row) ? () => merging.toggle(row) : undefined}
        spellings={row.spellings}
        onMain={review.setMain}
        onSplit={row.merge === undefined ? undefined : onSplit}
        onRemove={onRemove}
      />
    </div>
  );
}

/** While values are picked, a click anywhere on the row but on a control of its own picks it. */
function pickBeside({ target }: MouseEvent, pick: () => void) {
  if (target instanceof Element && target.closest("a, button, input, select, label") === null) pick();
}

/** What picking values to merge gives a row: whether it is picked, and the click that picks it. */
const pickedBy = (merging: RowShared["merging"], row: ValueRow) => ({
  ...(merging?.has(row) === true && { "data-picked": "" }),
  ...(merging?.isOn === true && { onClick: (event: MouseEvent) => pickBeside(event, () => merging.toggle(row)) }),
});

/** The handlers that draw a row's mark stronger on its page while the row is pointed at or has the focus: one place at a time, the one selected, else the first. */
function highlights({ places }: ValueRow, at: number | undefined, onHighlight: RowShared["onHighlight"]) {
  const { of } = places[at ?? 0] ?? places[0];
  const highlight = () => onHighlight("mark" in of ? of.mark.id : undefined);
  return {
    onPointerEnter: highlight,
    onPointerLeave: (event: PointerEvent) => {
      if (!event.currentTarget.contains(document.activeElement)) onHighlight(undefined);
    },
    onFocus: highlight,
    onBlur: (event: FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) onHighlight(undefined);
    },
  };
}

/** Tests read the value, its type and its places here, as the pack tests compare them with a truth file. */
const factsOf = ({ marks, finding }: ValueRow) => ({
  ...(marks.length > 0 && { "data-marked": "" }),
  ...(finding !== undefined && { "data-found": "", "data-text": finding.text, "data-identifier": finding.type, "data-places": finding.places.length }),
});

/** One row of the list: a value, its box, for every place of it, its places, its notes and its ⋯ menu. An approved document's rows only read. */
export function ReviewRow({ row, shared, at, highlighted, pickedByPointer, onRetype, onRemove, onSplit }: ReviewRowProps) {
  const { name, finding, marks, places } = row;
  const { review, canEdit, approved, typeOptions, onHighlight, merging } = shared;
  const [retyping, setRetyping] = useState(false);
  const selected = at !== undefined;
  const rowRef = useKeptInView<HTMLLIElement>(selected);
  const where = nameWhere(row, shared.texts);
  const [firstMark] = marks;
  const [isPicking, isPicked] = [merging?.isOn === true, merging?.has(row) === true];
  const pickedAt = merging?.pickedIn(row).at(-1);
  const goneTo = pickedAt ?? at;
  const hasCandidates = finding !== undefined && marks.length === 0 && finding.candidates.length > 1;
  return (
    <li
      ref={rowRef}
      id={rowId(row.key)}
      data-row={row.key}
      {...factsOf(row)}
      onKeyDown={(event) => removeOnDelete(event, canEdit, onRemove)}
      {...highlights(row, goneTo, onHighlight)}
      {...pickedBy(merging, row)}
      className={`group relative flex items-start gap-2.5 border-b border-rule py-2 pr-2 pl-4 ${tintOf(isPicking, isPicked, selected || highlighted)}`}
    >
      {!approved && (
        <TickBox
          aria-label={`Hide ${where}`}
          all={ticksOf(places) === places.length}
          some={ticksOf(places) > 0}
          disabled={!canEdit}
          onTick={(ticked) => review.tick(row, ticked)}
          className="mt-1 size-4 shrink-0 accent-mark disabled:opacity-40"
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center">
          <div className="min-w-0 flex-1">
            <RowTitle row={row} selected={selected} merging={merging} onSelect={() => review.select(row)} />
          </div>
          {!approved && !isPicking && <RowActions row={row} where={where} shared={shared} onRetype={() => setRetyping(true)} {...{ onRemove, onSplit }} />}
        </div>
        <OtherSpellings spellings={row.spellings} />
        <div className="flex flex-wrap items-center gap-x-1">
          {hasCandidates && <CandidatePicker finding={finding} name={name} disabled={!canEdit} pickedByPointer={pickedByPointer} onChoose={onRetype} onAnother={() => setRetyping(true)} />}
          <RowPlaces row={row} shared={shared} at={goneTo} pickedAt={pickedAt} type={hasCandidates ? undefined : row.type} />
        </div>
        <RowNotes row={row} shared={shared} selected={selected} />
        {shared.labelling && firstMark !== undefined && <LinkField mark={firstMark} where={where} disabled={!canEdit} onLink={review.link} />}
      </div>
      {retyping && (
        <RowTypePicker
          label={`Type for ${name}`}
          options={typeOptions}
          initial={row.type}
          onPick={(type) => {
            setRetyping(false);
            onRetype(type.id, false);
          }}
          onCancel={() => setRetyping(false)}
        />
      )}
    </li>
  );
}
