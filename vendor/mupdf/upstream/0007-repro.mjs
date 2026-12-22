// Checks patch 0007: a Shade given to a JavaScript device's fillShade callback must hold a reference
// of its own, so that destroying it leaves the document's shade alone.
//
//   node 0007-repro.mjs [path to mupdf.js]
//
// Uses this folder's patched build by default. Prints PASS or FAIL for each case, and exits
// non-zero if any fails.
const mupdf = await import(process.argv[2] ?? new URL("../package/dist/mupdf.js", import.meta.url).href);

// One page painted with an axial shading, red to blue.
function build() {
	const document = new mupdf.PDFDocument();
	const shading = document.addObject({
		ShadingType: 2, ColorSpace: "DeviceRGB", Coords: [0, 0, 100, 0],
		Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 },
	});
	document.insertPage(-1, document.addPage([0, 0, 100, 100], 0, { Shading: { Sh: shading } }, "/Sh sh"));
	return document;
}

const drawn = (page) => page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false).getPixels().join();

let failed = 0;
function check(name, use) {
	let result = "FAIL";
	try {
		const page = build().loadPage(0);
		const before = drawn(page);
		use(page);
		if (drawn(page) === before) result = "PASS";
	} catch (error) {
		result = `FAIL (${error.message})`;
	}
	if (result !== "PASS") failed++;
	console.log(`${result}  ${name}`);
}

function run(page, fillShade) {
	const device = new mupdf.Device({ fillShade });
	page.run(device, mupdf.Matrix.identity);
	device.close();
	device.destroy();
}

check("control: a shade the callback leaves alone", (page) => run(page, () => {}));
check("a shade the callback destroys", (page) => run(page, (shade) => shade.destroy()));
check("a shade destroyed in each of five runs", (page) => {
	for (let i = 0; i < 5; i++) run(page, (shade) => shade.destroy());
});
process.exit(failed === 0 ? 0 : 1);
