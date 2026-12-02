// Checks patch 0006: a Redact annotation that carries /ReplaceText, /ReplaceFont, /ReplaceAt and
// /ReplaceWidth makes the redaction write that text inside the content stream where it removes the
// character at /ReplaceAt, between the text before it and the text after it, once; where it
// cannot write correctly, it writes nothing and sends nothing else.
//
//   node 0006-repro.mjs [path to mupdf.js]
//
// Uses this folder's patched build by default. Prints PASS or FAIL for each case, and exits
// non-zero if any fails. On a build without the patch every case that expects a replacement fails.
const mupdf = await import(process.argv[2] ?? new URL("../package/dist/mupdf.js", import.meta.url).href);

let failed = 0;
const check = (name, ok) => {
	console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
	if (!ok) failed++;
};

const helvetica = { Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" };
const courier = { Type: "Font", Subtype: "Type1", BaseFont: "Courier", Encoding: "WinAnsiEncoding", FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(600) };

function build(content, extra = (doc) => ({})) {
	const doc = new mupdf.PDFDocument();
	const more = extra(doc);
	const resources = doc.addObject({ ...more, Font: { F1: doc.addObject(helvetica), ...more.Font } });
	doc.insertPage(-1, doc.addPage([0, 0, 612, 300], 0, resources, content));
	return doc.saveToBuffer("").asUint8Array().slice();
}
const open = (bytes) => mupdf.Document.openDocument(bytes.slice(), "application/pdf").asPDF();

// Each character MuPDF reads, with its origin and box, in page space (y down).
function chars(page) {
	const out = [];
	page.toStructuredText("preserve-whitespace").walk({
		onChar(c, origin, _font, _size, quad) {
			const xs = [quad[0], quad[2], quad[4], quad[6]];
			const ys = [quad[1], quad[3], quad[5], quad[7]];
			out.push({ c, origin, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
		},
	});
	return out;
}
const readText = (page) => chars(page).map(({ c }) => c).join("");

// The decoded content streams of the page and of each form it draws.
function content(doc) {
	const page = doc.findPage(0);
	const out = [page.get("Contents").readStream().asString()];
	page.get("Resources").get("XObject").forEach((xobject) => out.push(xobject.readStream().asString()));
	return out.join("\n");
}

// Marks the nth occurrence of `value` with one Redact annotation, inset by 0.4 pt, and with `keys`
// puts the four keys on it. Applies the redaction for text only and saves. MuPDF reads no text a
// clip cuts away, so such a value is found on `measure`, the same page without the clip.
function redact(bytes, value, { keys = true, nth = 0, font = courier, measure = bytes } = {}) {
	const doc = open(bytes);
	const page = doc.loadPage(0);
	const list = chars(open(measure).loadPage(0));
	const text = list.map(({ c }) => c).join("");
	let at = -1;
	for (let i = 0; i <= nth; i++) at = text.indexOf(value, at + 1);
	const mine = list.slice(at, at + value.length);
	const area = [Math.min(...mine.map((m) => m.box[0])) + 0.4, Math.min(...mine.map((m) => m.box[1])) + 0.4, Math.max(...mine.map((m) => m.box[2])) - 0.4, Math.max(...mine.map((m) => m.box[3])) - 0.4];
	const annotation = page.createAnnotation("Redact");
	annotation.setRect(area);
	if (keys) {
		const [x, y] = mine[0].origin;
		const object = annotation.getObject();
		object.put("ReplaceText", doc.newString("PERSON_1"));
		object.put("ReplaceFont", doc.addObject(font));
		object.put("ReplaceAt", [x, 300 - y]);
		object.put("ReplaceWidth", area[2] - area[0]);
	}
	page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
	return doc.saveToBuffer("garbage=4,decompress").asUint8Array().slice();
}
const latin1 = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

// A replacement case: MuPDF reads `reads`, the stream shows the replacement after the text
// before it and before the text after it, and the value is gone from the file.
function written(name, source, value, reads, { before, after, nth } = {}) {
	const out = redact(source, value, { nth });
	const doc = open(out);
	check(`${name}: reads "${reads}"`, readText(doc.loadPage(0)) === reads);
	const stream = content(doc);
	const [b, r, a] = [stream.indexOf(before), stream.indexOf("(PERSON_1)"), stream.indexOf(after)];
	check(`${name}: the replacement is in the stream after ${before} and before ${after}`, b >= 0 && b < r && r < a);
	check(`${name}: the replacement is written once`, stream.split("(PERSON_1)").length === 2);
	const file = latin1(out);
	const pieces = Array.from({ length: value.length - 3 }, (_, at) => value.slice(at, at + 4)).filter((piece) => !reads.includes(piece));
	check(`${name}: no four characters of the value are left in the file`, !pieces.some((piece) => file.includes(piece)));
}

written("Tj", build("BT /F1 11 Tf 72 250 Td (The tenant Rosalind Achebe signed.) Tj ET"), "Rosalind Achebe", "The tenant PERSON_1 signed.", { before: "(The tenant )", after: "( signed.)" });
written("TJ with the value split across strings", build("BT /F1 11 Tf 72 250 Td [(Paid to Jac) 20 (queline Bea) -15 (umont on Monday.)] TJ ET"), "Jacqueline Beaumont", "Paid to PERSON_1 on Monday.", { before: "(Paid to )", after: "( on Monday.)" });
written("a value over two Tj", build("BT /F1 11 Tf 72 250 Td (Please pay Maximilian Ha) Tj (rtwell today.) Tj ET"), "Maximilian Hartwell", "Please pay PERSON_1 today.", { before: "(Please pay )", after: "( today.)" });
written("text that is not drawn (Tr 3)", build("0.3 g BT 3 Tr /F1 11 Tf 72 250 Td (Scanned for Leocadia Brightwater today.) Tj ET 72 200 60 12 re f"), "Leocadia Brightwater", "Scanned for PERSON_1 today.", { before: "(Scanned for )", after: "( today.)" });
{
	const source = build("BT /F1 11 Tf 72 250 Td (Witness: ) Tj /F2 11 Tf (Bartholomew Okonkwo) Tj /F1 11 Tf ( signed.) Tj ET", (doc) => ({ Font: { F2: doc.addObject({ ...helvetica, BaseFont: "Times-Roman" }) } }));
	written("a value in a font no other text uses", source, "Bartholomew Okonkwo", "Witness: PERSON_1 signed.", { before: "(Witness: )", after: "( signed.)" });
	check("a value in a font no other text uses: that font is gone from the file", !latin1(redact(source, "Bartholomew Okonkwo")).includes("Times-Roman"));
}

// Hidden text in a named colour space: a box filled after the text keeps the space's colour (black,
// its initial colour), not the red filled before it.
{
	const source = build("1 0 0 rg 72 280 10 10 re f /CS0 cs BT 3 Tr /F1 11 Tf 72 250 Td (Scanned for Lucinda Throckmorton here.) Tj ET 72 200 60 12 re f", () => ({ ColorSpace: { CS0: ["CalRGB", { WhitePoint: [0.9505, 1, 1.089] }] } }));
	const pixel = (bytes) => [...open(bytes).loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false).getPixels().slice((94 * 612 + 100) * 3, (94 * 612 + 100) * 3 + 3)];
	check("text that is not drawn, in a named colour space: the box drawn after keeps its colour", pixel(redact(source, "Lucinda Throckmorton")).join() === pixel(source).join());
}

// A clip cuts away the first copy of a line; the replacement goes into the copy that shows.
{
	const out = open(redact(build("q 0 0 50 50 re W n BT /F1 11 Tf 72 250 Td (Paid to Evander Quillfeather today.) Tj ET Q BT /F1 11 Tf 72 250 Td (Paid to Evander Quillfeather today.) Tj ET"), "Evander Quillfeather"));
	const stream = content(out);
	const clipped = stream.slice(stream.indexOf("re W n"), stream.indexOf(" Q"));
	check("a copy cut away by a clip, drawn first: the replacement is in the copy that shows, once", !clipped.includes("PERSON_1") && stream.split("(PERSON_1)").length === 2);
}

// Where it must write nothing: the output is the same as with no keys, and holds no replacement.
function declined(name, source, value, options = {}) {
	const keyed = content(open(redact(source, value, options)));
	check(`${name}: nothing is written`, !keyed.includes("PERSON_1"));
	check(`${name}: nothing else is sent`, keyed === content(open(redact(source, value, { ...options, keys: false }))));
}

declined("clipping text (Tr 7)", build("BT 7 Tr /F1 24 Tf 72 240 Td (Signed Cassius Ambrose today.) Tj ET 0.2 g 72 230 400 40 re f"), "Cassius Ambrose");
declined("a character outside the clip", build("q 0 0 50 50 re W n BT /F1 11 Tf 72 250 Td (Signed Cassius Ambrose today.) Tj ET Q"), "Cassius Ambrose", { measure: build("BT /F1 11 Tf 72 250 Td (Signed Cassius Ambrose today.) Tj ET") });
declined("a /ReplaceFont that is not a simple font", build("BT /F1 11 Tf 72 250 Td (Signed Cassius Ambrose today.) Tj ET"), "Cassius Ambrose", { font: { Type: "Font", Subtype: "Type0", BaseFont: "Courier" } });

process.exit(failed === 0 ? 0 : 1);
