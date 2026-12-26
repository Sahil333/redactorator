import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { packNames, packOrder, type PackId } from "../engine/model/detection";
import { identifierPacks } from "../engine/model/identifiers";
import { customMarkType, generalTypeIds, type MarkType, type MarkTypeOption } from "../engine/model/markTypes";
import { plural } from "./marks";

interface TypePickerProps {
  /** The name of its text field; "Type for this mark" unless given. */
  readonly label?: string;
  readonly options: readonly MarkTypeOption[];
  readonly initial: MarkType;
  /** A type picked; for a new mark, with "All places" chosen, which hides every place of its value. */
  readonly onPick: (option: MarkTypeOption) => void;
  /** Given for a new mark: "Hide where?" stands above the types, whose "Only this" hides this place alone. */
  readonly here?: PickHere;
  readonly onCancel: () => void;
  /** Shift with an arrow: move the end of the selection the new mark came from. */
  readonly onAdjust?: (event: KeyboardEvent) => void;
}

/** What the picker of a new mark needs to offer hiding its one place (docs/designs/phased-workbench.md, section 4). */
export interface PickHere {
  /** How many places the value has in the document, once the search has answered. */
  readonly count: number | undefined;
  /** Whether a mark of a value that reaches every place hides this one already. */
  readonly isHidden: boolean;
  /** Whether "Only this" is chosen; kept with the new mark, as the picker moves when its selection ends on another page. */
  readonly onlyThis: boolean;
  readonly onChoose: (onlyThis: boolean) => void;
  /** A type picked with "Only this" chosen, or by Shift+Enter. */
  readonly onPick: (option: MarkTypeOption) => void;
}

/** The picker's width in CSS pixels, so it can be kept on the page. */
export const PICKER_WIDTH = 240;

/** A row of the list, with its place in the order the arrow keys move through. */
interface Row {
  readonly option: MarkTypeOption;
  readonly index: number;
}

interface Listed {
  /** The general types and the user's own, listed first and in no group. */
  readonly ungrouped: readonly Row[];
  /** The identifiers Auto mode finds, under their pack, in pack order. */
  readonly groups: readonly { readonly pack: PackId; readonly rows: readonly Row[] }[];
  /** The row that adds the typed name as a new type: none when a type already has that name. */
  readonly added: Row | undefined;
  /** Every type, in the order the arrow keys move through them. */
  readonly choices: readonly MarkTypeOption[];
  /** The row the typed name picks: the type with that very name, or else the first. */
  readonly picked: number;
}

const packOf = ({ id }: MarkTypeOption): PackId | undefined => (generalTypeIds.has(id) ? undefined : identifierPacks[id]);

function listFor(options: readonly MarkTypeOption[], query: string): Listed {
  const typed = query.trim();
  const name = typed.toLowerCase();
  const byPack = new Map<PackId | undefined, MarkTypeOption[]>();
  let exact: MarkTypeOption | undefined;
  for (const option of options) {
    const label = option.label.toLowerCase();
    if (!label.includes(name)) continue;
    if (exact === undefined && label === name) exact = option;
    const pack = packOf(option);
    const bucket = byPack.get(pack);
    if (bucket === undefined) byPack.set(pack, [option]);
    else bucket.push(option);
  }
  const choices: MarkTypeOption[] = [];
  const row = (option: MarkTypeOption): Row => ({ option, index: choices.push(option) - 1 });
  const ungrouped = (byPack.get(undefined) ?? []).map(row);
  const groups = packOrder.flatMap((pack) => {
    const packOptions = byPack.get(pack);
    return packOptions === undefined ? [] : [{ pack, rows: packOptions.map(row) }];
  });
  const added = name === "" || exact !== undefined ? undefined : row(customMarkType(typed));
  return { ungrouped, groups, added, choices, picked: Math.max(0, choices.findIndex((choice) => choice === exact)) };
}

/** What a screen reader is told of the picker's keys while it offers "Only this". */
const hereHelp = "Shift+Enter hides only this place.";

/** What the picker says of where the mark hides: its key help and the count to a screen reader, and a place already hidden to all. */
function HereNotes({ helpId, here }: { readonly helpId: string; readonly here: PickHere }) {
  return (
    <>
      <p id={helpId} className="sr-only">
        {here.isHidden && "Already hidden. "}
        {hereHelp}
      </p>
      <p aria-live="polite" className="sr-only">
        {here.count !== undefined && here.count > 1 && `Also at ${plural(here.count - 1, "more place")}.`}
      </p>
      {here.isHidden && <p aria-hidden="true" className="mt-1 border-t border-rule px-2 pt-1 text-xs text-ink-muted">Already hidden.</p>}
    </>
  );
}

/** Gives focus back, as the picker closes, to what had it before. `closed` is true once the picker is done, so the focus it hands back is not taken as leaving it. */
function useReturnedFocus() {
  // Read before autoFocus moves focus to the picker. It goes back without scrolling: a mark across
  // pages starts on a page that may be out of view.
  const [returnTo] = useState(() => document.activeElement);
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
  };
  return { closed, close };
}

/**
 * A combobox: type to filter, arrows to move, Enter to pick. A name no type has, ignoring case,
 * gets a row that adds it; Enter alone still picks the highlighted type when any type matches.
 * With `here`, a pill above the types says where to hide, every place as it opens, and Shift+Enter
 * picks the type for this place only. Escape, a click outside or a Tab out of it cancels.
 */
export function TypePicker({ label = "Type for this mark", options, initial, onPick, here, onCancel, onAdjust }: TypePickerProps) {
  const listId = useId();
  const helpId = useId();
  const onlyThis = here?.onlyThis ?? false;
  const [query, setQuery] = useState("");
  const { ungrouped, groups, added, choices } = listFor(options, query);
  const [active, setActive] = useState(() => Math.max(0, choices.findIndex((option) => option.id === initial)));
  const activeIndex = Math.min(active, choices.length - 1);
  const optionId = (index: number) => `${listId}-${index}`;
  const labelId = (pack: PackId) => `${listId}-${pack}`;
  // A group's first type brings the group's name into view with it.
  const headedBy = groups.find(({ rows }) => rows[0]?.index === activeIndex)?.pack;

  // Focus stays in the text field, so the list does not follow the active type by itself.
  useEffect(() => {
    if (headedBy !== undefined) document.getElementById(labelId(headedBy))?.scrollIntoView({ block: "nearest" });
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
  }, [listId, activeIndex, headedBy]);
  const { closed, close } = useReturnedFocus();
  const pick = (choice: MarkTypeOption, alone = onlyThis) => {
    close();
    if (alone && here !== undefined) here.onPick(choice);
    else onPick(choice);
  };

  // Focus went elsewhere, by a click or a Tab: it stays where the user put it.
  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (closed.current || event.currentTarget.contains(event.relatedTarget)) return;
    closed.current = true;
    onCancel();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (onAdjust !== undefined && event.shiftKey && event.key.startsWith("Arrow")) {
      event.preventDefault();
      onAdjust(event);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + choices.length) % choices.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const choice = choices[activeIndex];
      if (choice !== undefined) pick(choice, onlyThis || event.shiftKey);
    }
  }

  function onEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
    onCancel();
  }

  // A click anywhere in the picker leaves focus in its input, where the keys work.
  function onMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  }

  return (
    <div onBlur={onBlur} onMouseDown={onMouseDown} onKeyDown={onEscape} style={{ width: PICKER_WIDTH }} className="rounded-md border border-rule bg-paper-raised p-2 shadow-[0_4px_16px_rgb(31_27_22/0.16)]">
      {here && (
        <>
          <HideWhere count={here.count} onlyThis={onlyThis} onChoose={here.onChoose} />
          <p className={pickerHeading}>Mark type?</p>
        </>
      )}
      <input
        autoFocus
        role="combobox"
        aria-label={label}
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={choices.length > 0 ? optionId(activeIndex) : undefined}
        aria-describedby={here && helpId}
        value={query}
        placeholder="Person, or a new type"
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(listFor(options, event.target.value).picked);
        }}
        onKeyDown={onKeyDown}
        className="h-8 w-full rounded border border-field bg-field-fill px-2 text-sm placeholder:text-ink-muted"
      />
      {/* Not a Tab stop of its own, though it scrolls: the arrow keys move through it. */}
      <div id={listId} role="listbox" aria-label="Types" tabIndex={-1} className="mt-1 max-h-56 overflow-y-auto">
        {ungrouped.map(({ option, index }) => (
          <TypeOption key={option.id} id={optionId(index)} label={option.label} active={index === activeIndex} onPick={() => pick(option)} />
        ))}
        {groups.map(({ pack, rows }) => (
          <div key={pack} role="group" aria-labelledby={labelId(pack)}>
            <div id={labelId(pack)} role="presentation" className="px-2 pt-2 pb-0.5 text-xs font-semibold text-ink-muted">
              {packNames[pack]}
            </div>
            {rows.map(({ option, index }) => (
              <TypeOption key={option.id} id={optionId(index)} label={option.label} active={index === activeIndex} onPick={() => pick(option)} />
            ))}
          </div>
        ))}
        {added !== undefined && (
          <TypeOption id={optionId(added.index)} label={`Add “${added.option.label}” as a new type`} active={added.index === activeIndex} onPick={() => pick(added.option)} />
        )}
      </div>
      {here && <HereNotes helpId={helpId} here={here} />}
    </div>
  );
}

const pickerHeading = "px-0.5 pb-1 text-xs font-semibold text-ink-muted";

interface HideWhereProps {
  readonly count: number | undefined;
  readonly onlyThis: boolean;
  readonly onChoose: (onlyThis: boolean) => void;
}

/** "Hide where?": one pill of two halves, every place of the value or only this one, the chosen half filled and ticked. */
function HideWhere({ count, onlyThis, onChoose }: HideWhereProps) {
  const headingId = useId();
  const half = (label: string, only: boolean) => {
    const chosen = onlyThis === only;
    return (
      <button
        type="button"
        aria-pressed={chosen}
        onClick={() => onChoose(only)}
        className={`flex min-h-7 items-center justify-center gap-1 rounded-full px-2 whitespace-nowrap ${only ? "flex-1" : "flex-[1.25]"} ${chosen ? "bg-primary font-semibold text-white" : "text-ink hover:bg-rule"}`}
      >
        {chosen && (
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        )}
        {label}
      </button>
    );
  };
  return (
    <>
      <p id={headingId} className={pickerHeading}>
        Hide where?
      </p>
      <div role="group" aria-labelledby={headingId} className="mb-2.5 flex items-center rounded-full border border-field bg-paper-sunk p-0.5 text-[0.8125rem]">
        {half(count === undefined || count < 2 ? "All places" : `All ${count} places`, false)}
        <span className="px-1.5 text-xs text-ink-muted">or</span>
        {half("Only this", true)}
      </div>
    </>
  );
}

interface TypeOptionProps {
  readonly id: string;
  readonly label: string;
  readonly active: boolean;
  readonly onPick: () => void;
}

function TypeOption({ id, label, active, onPick }: TypeOptionProps) {
  return (
    <div id={id} role="option" aria-selected={active} onClick={onPick} className={`cursor-pointer rounded px-2 py-1 ${active ? "bg-accent-wash text-accent" : ""}`}>
      {label}
    </div>
  );
}

/** The picker under a row of a panel, at its right, to change the row's type. */
export function RowTypePicker(props: Pick<TypePickerProps, "label" | "options" | "initial" | "onPick" | "onCancel">) {
  return (
    <div className="absolute top-full right-4 z-10">
      <TypePicker {...props} />
    </div>
  );
}
