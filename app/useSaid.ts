import { useState } from "react";

/** What a visually hidden live region says, and what says something new there; the same words twice in a row are heard twice. */
export function useSaid() {
  const [{ text, count }, setSaid] = useState({ text: "", count: 0 });
  // A space at the end of every other one, so that the region changes and is read out.
  return { said: count % 2 === 0 ? text : `${text}\u00a0`, say: (next: string) => setSaid((was) => ({ text: next, count: was.count + 1 })) };
}
