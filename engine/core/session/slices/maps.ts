import type { DocumentId } from "../../../model/project";

/** `part` with no entry for `document`: the same map when it has none. */
export function without<T>(part: ReadonlyMap<DocumentId, T>, document: DocumentId): ReadonlyMap<DocumentId, T> {
  if (!part.has(document)) return part;
  const next = new Map(part);
  next.delete(document);
  return next;
}
