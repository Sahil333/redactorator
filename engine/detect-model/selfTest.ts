// The self-test (docs/designs/model-stage.md, Technical Plan, section 5): the adapter alone, on the
// spec's made-up text, before any page is read. It checks the loaded model and the map from its
// words to positions on this computer, whatever kinds the user has switched on.
import type { ModelSpec } from "../model/modelSpec";
import type { Adapter } from "./adapter";

/**
 * Whether the adapter gives each expected span with its label at its exact place. The spec expects
 * only spans that scored 0.8 or more when the text was made; spans it does not expect are ignored.
 * A self-test that expects nothing checks nothing, so it fails. Throws when the adapter does.
 */
export async function passesSelfTest(adapter: Adapter, { text, spans: expected }: ModelSpec["selfTest"]): Promise<boolean> {
  const spans = await adapter(text);
  return expected.length > 0 && expected.every(({ label, start, end }) => spans.some((span) => span.label === label && span.start === start && span.end === end));
}
