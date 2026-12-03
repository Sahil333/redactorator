// A restored reply shown as formatted markdown (docs/designs/pseudonyms-and-restore.md, Technical
// Plan, section 7, and D14). The only file that imports react-markdown.
import type { Element, ElementContent, Properties, Root, RootContent } from "hast";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Restored } from "../engine/model/restore";

// Two private-use code points that wrap each restored value in the display copy, for the plugin
// to find. The reply's own are removed first.
const OPEN = "";
const CLOSE = "";
const unmarked = (text: string) => text.replaceAll(OPEN, "").replaceAll(CLOSE, "");

/** The markdown shown: the restored text with each restored value between the two code points. */
function displayCopy({ text, ranges }: Restored): string {
  let copy = "";
  let from = 0;
  for (const { start, end } of ranges) {
    copy += `${unmarked(text.slice(from, start))}${OPEN}${unmarked(text.slice(start, end))}${CLOSE}`;
    from = end;
  }
  return copy + unmarked(text.slice(from));
}

const textNode = (value: string): ElementContent => ({ type: "text", value });
const span = (className: string, children: ElementContent[]): Element => ({ type: "element", tagName: "span", properties: { className: [className] }, children });

/** The text of `nodes`, without the code points. */
const plainText = (nodes: readonly ElementContent[]): string =>
  nodes.map((node) => (node.type === "text" ? node.value : node.type === "element" ? plainText(node.children) : "")).join("");

/** A link's or an image's address, without the code points, which come percent-encoded too, as an address is. */
const addressOf = (properties: Properties, name: string) =>
  [OPEN, CLOSE].map(encodeURIComponent).reduce((address, encoded) => address.replaceAll(encoded, ""), unmarked(String(properties[name] ?? "")));

/** `address` as a person reads it, for comparing with a link's text. */
function readable(address: string): string {
  try {
    return decodeURI(address).replace(/^(mailto:|https?:\/\/)/i, "");
  } catch {
    return address;
  }
}

/**
 * Turns what lies between the code points into highlights, in document order, so a value that
 * markdown split over several elements is highlighted in each part. Inside code, and in the
 * addresses of links and images, the code points are removed and nothing is highlighted.
 */
function highlighter() {
  let inside = false;

  /** `value`'s text, with the parts inside a restored value in `mark` elements. */
  function marked(value: string, highlight: boolean): ElementContent[] {
    const out: ElementContent[] = [];
    let piece = "";
    const flush = () => {
      if (piece !== "") out.push(highlight && inside ? { type: "element", tagName: "mark", properties: {}, children: [textNode(piece)] } : textNode(piece));
      piece = "";
    };
    for (const char of value) {
      if (char === OPEN || char === CLOSE) {
        flush();
        inside = char === OPEN;
      } else piece += char;
    }
    flush();
    return out;
  }

  /**
   * A link shown as its text followed by its address, and an image as its description and address:
   * plain text that can't be clicked or loaded, since an address can hold a restored value.
   */
  function inert(element: Element, highlight: boolean): ElementContent[] {
    const address = addressOf(element.properties, element.tagName === "a" ? "href" : "src");
    const shownAddress = span("restored-address", [textNode(` (${address})`)]);
    if (element.tagName === "img") {
      const description = marked(String(element.properties.alt ?? ""), highlight);
      return [textNode(description.length === 0 ? "Image" : "Image: "), ...description, shownAddress];
    }
    const children = walk(element.children, highlight);
    // An address written as the link's own text is shown once.
    const same = readable(address) === readable(plainText(children));
    return [span("restored-link", children), ...(same ? [] : [shownAddress])];
  }

  function walk(nodes: readonly (RootContent | ElementContent)[], highlight: boolean): ElementContent[] {
    return nodes.flatMap((node): ElementContent[] => {
      // Raw HTML is shown as the text it is: nothing runs it.
      if (node.type === "text" || node.type === "raw") return marked(node.value, highlight);
      if (node.type !== "element") return [];
      if (node.tagName === "a" || node.tagName === "img") return inert(node, highlight);
      const inCode = node.tagName === "code" || node.tagName === "pre";
      const properties = Object.fromEntries(Object.entries(node.properties).map(([name, value]) => [name, typeof value === "string" ? unmarked(value) : value]));
      return [{ ...node, properties, children: walk(node.children, highlight && !inCode) }];
    });
  }

  return (tree: Root) => {
    inside = false;
    tree.children = walk(tree.children, true);
  };
}

const remarkPlugins = [remarkGfm];
const rehypePlugins = [highlighter];

/**
 * A pasted reply or a `.md` file, formatted. Raw HTML shows as text, links and images are inert,
 * and restored values are highlighted. Nothing is fetched: what it shows is in the bundle.
 */
export function RestoredMarkdown({ restored }: { readonly restored: Restored }) {
  return (
    <div className="restored-markdown">
      <Markdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}>
        {displayCopy(restored)}
      </Markdown>
    </div>
  );
}
