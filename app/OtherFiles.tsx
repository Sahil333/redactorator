import { useEffect, useMemo, useRef, useState } from "react";
import type { OtherValue } from "../engine/model/acrossFiles";
import { markTypeLabel, type MarkType } from "../engine/model/markTypes";
import { likeness } from "../engine/model/spellings";
import { plural } from "./marks";

/** The list's words, in one place so they are easy to change. */
const words = { list: "Values of other files", search: "Search other files", none: "No value matches.", nothing: "The other files hide nothing else." } as const;

/** Where a value of other files stands: "Form 16.pdf", or "Form 16.pdf and 2 more files". */
export const filesText = ([first = "", ...more]: readonly string[]): string => (more.length === 0 ? first : `${first} and ${plural(more.length, "more file")}`);

interface Listed {
  readonly value: OtherValue;
  readonly alike: number;
}

/** The values in the order of the list: the most alike to one of `names` first, of two as alike the one of type `type`, the rest from A to Z. */
function inOrder(values: readonly OtherValue[], names: readonly string[], type: MarkType | undefined): readonly Listed[] {
  const ofType = ({ value }: Listed) => Number(value.type === type);
  const listed = values.map((value) => ({ value, alike: Math.max(...names.flatMap((name) => value.spellings.map(({ text }) => likeness(name, text)))) }));
  return listed.sort((a, b) => (a.alike === b.alike ? 0 : b.alike - a.alike) || (a.alike > 0 ? ofType(b) - ofType(a) : 0) || a.value.text.localeCompare(b.value.text));
}

interface LineProps {
  readonly value: OtherValue;
  readonly isPicked: boolean;
  /** Its type is another than that of the value picked, so it is said. */
  readonly hasOwnType: boolean;
  readonly onPick: () => void;
}

function Line({ value, isPicked, hasOwnType, onPick }: LineProps) {
  return (
    <button
      type="button"
      aria-pressed={isPicked}
      onClick={onPick}
      className="flex w-full flex-col rounded px-2.5 py-1 text-left hover:bg-paper-sunk aria-pressed:bg-accent-wash aria-pressed:shadow-[inset_3px_0_0_var(--color-accent)]"
    >
      <span data-name="" className="max-w-full leading-tight break-words">
        {value.text}
      </span>
      <span className="text-xs text-ink-muted">
        {hasOwnType && `${markTypeLabel(value.type)} · `}
        {filesText(value.files)} · {plural(value.places, "place")}
      </span>
    </button>
  );
}

interface OtherFilesProps {
  readonly values: readonly OtherValue[];
  readonly picked: readonly OtherValue[];
  /** The values picked in the open document: their names, which the list's order goes by, and the type of the first. */
  readonly names: readonly string[];
  readonly type: MarkType | undefined;
  readonly onPick: (value: OtherValue) => void;
}

/**
 * The values the project's other files hide, to merge with one of this file's (docs/designs/merge-across-files.md,
 * section 1): those most like it first, then the rest of its type from A to Z; with a search through all types. It takes the focus as it opens. Where this
 * file lists all of them itself, it says there is nothing else.
 */
export const OtherFiles = (props: OtherFilesProps) => (
  <div role="group" aria-label={words.list} className="pointer-events-auto flex w-[21rem] max-w-full flex-col gap-1 rounded-lg border border-rule bg-paper-raised p-2 shadow-[0_6px_24px_rgb(31_27_22/0.22)]">
    {props.values.length === 0 ? <p role="status" className="px-2.5 py-1 text-sm">{words.nothing}</p> : <Searched {...props} />}
  </div>
);

/** The list with its search. */
function Searched({ values, picked, names, type, onPick }: OtherFilesProps) {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);
  const wanted = search.trim().toLocaleLowerCase();
  const isShown = ({ value, alike }: Listed) => (wanted === "" ? alike > 0 || value.type === type : value.spellings.some(({ text }) => text.toLocaleLowerCase().includes(wanted)));
  // Each value is compared with the names picked, which the search changes nothing of.
  const ordered = useMemo(() => inOrder(values, names, type), [values, names, type]);
  const shown = ordered.filter(isShown);
  const alike = shown.filter((each) => each.alike > 0);
  const lineOf = ({ value }: Listed) => <Line key={`${value.type} ${value.key}`} value={value} isPicked={picked.some((each) => each.key === value.key && each.type === value.type)} hasOwnType={value.type !== type} onPick={() => onPick(value)} />;
  return (
    <>
      <input
        ref={searchRef}
        type="search"
        aria-label={words.search}
        placeholder={words.search}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        className="h-8 w-full shrink-0 rounded border border-field bg-field-fill px-2 placeholder:text-ink-muted"
      />
      <div className="max-h-64 overflow-y-auto">
        {alike.map(lineOf)}
        {alike.length > 0 && alike.length < shown.length && <hr className="mx-2.5 my-1 border-rule" />}
        {shown.slice(alike.length).map(lineOf)}
      </div>
      <p aria-live="polite" className={shown.length === 0 ? "px-2.5 pb-1 text-xs text-ink-muted" : "sr-only"}>
        {shown.length === 0 ? words.none : wanted === "" ? "" : `${plural(shown.length, "value")} shown.`}
      </p>
    </>
  );
}
