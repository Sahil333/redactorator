// The rules (docs/designs/model-stage.md, Technical Plan, section 5): what is shown of a page's
// spans, in this order: (a) the kinds switched on; (b) each kind cut at its threshold; (c) a span
// inside a longer span of its kind dropped; (d) neighbouring parts of the joined kind joined;
// (e) a span of a label shown only when joined, which no join took in, dropped; (f) strong at the
// spec's score.
import { kindOf } from "../model/kinds";
import type { KindId, ModelSpec } from "../model/modelSpec";
import type { Span } from "./adapters/gliner2/decode";

/** A span the user is offered: its label, or the joined kind's id for a join, and its kind. */
export interface Shown {
  readonly label: string;
  readonly kind: KindId;
  readonly start: number;
  readonly end: number;
  readonly strong: boolean;
}

type Kinded = Span & { readonly kind: KindId };

/** (a) and (b). */
function kindsAndThresholds(spec: ModelSpec, kinds: readonly KindId[], spans: readonly Span[]): Kinded[] {
  return spans.flatMap((span) => {
    const kind = kindOf(spec, span.label);
    return kind !== undefined && kinds.includes(kind.id) && span.score >= kind.threshold ? [{ ...span, kind: kind.id }] : [];
  });
}

/** (c): of two spans of one kind where one lies inside the other, the longer stays. Two at the same place both stay. */
const outermost = (spans: readonly Kinded[]): Kinded[] =>
  spans.filter(
    (inner) => !spans.some((outer) => outer.kind === inner.kind && outer.start <= inner.start && inner.end <= outer.end && outer.end - outer.start > inner.end - inner.start),
  );

/** Between two parts that join: nothing but spaces, commas and at most one line end. Two line ends end a block. */
const joinsAcross = /^[ ,]*\n?[ ,]*$/;

/**
 * (d) and (e): the spans of the joined kind, in order, joined while each overlaps the last or
 * follows it across what `joinsAcross` allows. A join is one span from its first part's start to
 * its last part's end, with the highest of their scores and the kind's id as its label. A part
 * alone stays as it is, unless its label is shown only when joined.
 */
function joined(join: ModelSpec["join"], chars: readonly string[], spans: readonly Kinded[]): Kinded[] {
  const groups: { first: Kinded; parts: number; end: number; score: number }[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const group = groups.at(-1);
    if (group !== undefined && (span.start <= group.end || joinsAcross.test(chars.slice(group.end, span.start).join("")))) {
      group.parts += 1;
      group.end = Math.max(group.end, span.end);
      group.score = Math.max(group.score, span.score);
    } else {
      groups.push({ first: span, parts: 1, end: span.end, score: span.score });
    }
  }
  return groups.flatMap(({ first, parts, end, score }): Kinded[] => {
    if (parts > 1) return [{ label: join.kind, kind: join.kind, start: first.start, end, score }];
    return join.onlyJoined.includes(first.label) ? [] : [first];
  });
}

/** What is shown of a page's spans, each at indexes of the page's `chars`, with `kinds` the kinds switched on; in order of place. */
export function shown(spec: ModelSpec, kinds: readonly KindId[], chars: readonly string[], spans: readonly Span[]): Shown[] {
  const kept = outermost(kindsAndThresholds(spec, kinds, spans));
  const parts = kept.filter(({ kind }) => kind === spec.join.kind);
  return [...kept.filter(({ kind }) => kind !== spec.join.kind), ...joined(spec.join, chars, parts)]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map(({ label, kind, start, end, score }) => ({ label, kind, start, end, strong: score >= spec.strongFrom }));
}
