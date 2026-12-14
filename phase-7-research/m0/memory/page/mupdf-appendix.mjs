// ---------------------------------------------------------------------------------------------
// M0 (phase-7-research/m0/memory): appended to the spike's ocr-worker.mjs by the M0 server, so MuPDF
// lives in the same worker as the engine, as the design's OCR worker holds them (T37). The spike's
// code above is unchanged; this part adds four messages and passes every other one to it.
//
//   { type: "mupdfLoad" }          imports the repository's MuPDF build into this worker
//   { type: "pdfOpen", url }       MuPDF opens a PDF (its bytes copied into MuPDF's memory)
//   { type: "pdfRead", page, emptyStore }
//                                  MuPDF decodes the picture on that page to grey pixels; the engine
//                                  reads them (the spike's `engine.read`, as for a set picture). With
//                                  emptyStore, MuPDF's store of decoded pictures is emptied after the
//                                  decode (mupdf.emptyStore())
//   { type: "pdfClose" }

let mupdf = null;
let m0doc = null;
const spikeHandle = handle;

function firstPicture(pdf, index) {
  const xobjects = pdf.findPage(index).get("Resources").get("XObject");
  let ref = null;
  xobjects.forEach((value) => { ref ??= value; });
  return pdf.loadImage(ref);
}

// The picture as grey pixels, one byte each, rows packed: what the engine takes.
function greyPixels(image) {
  let pixmap = image.toPixmap();
  if (pixmap.getNumberOfComponents() !== 1 || pixmap.getAlpha()) {
    const grey = pixmap.convertToColorSpace(mupdf.ColorSpace.DeviceGray, false);
    pixmap.destroy();
    pixmap = grey;
  }
  const width = pixmap.getWidth(), height = pixmap.getHeight(), stride = pixmap.getStride();
  const samples = pixmap.getPixels();
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) gray.set(samples.subarray(y * stride, y * stride + width), y * width);
  pixmap.destroy();
  return { width, height, gray };
}

// eslint-disable-next-line no-func-assign
handle = async function m0Handle(msg) {
  if (msg.type === "mupdfLoad") {
    const t0 = now();
    mupdf = await import("/mupdf/mupdf.js");
    return { ms: now() - t0 };
  }
  if (msg.type === "pdfOpen") {
    const bytes = new Uint8Array(await (await fetch(msg.url)).arrayBuffer());
    m0doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF();
    return { pages: m0doc.countPages(), bytes: bytes.length };
  }
  if (msg.type === "pdfRead") {
    const t0 = now();
    const image = firstPicture(m0doc, msg.page);
    const page = greyPixels(image);
    image.destroy();
    if (msg.emptyStore) mupdf.emptyStore();
    const decodeMs = now() - t0;
    const r = await engine.read(page);
    return { ...r, decodeMs, totalMs: now() - t0, width: page.width, height: page.height };
  }
  if (msg.type === "pdfClose") {
    m0doc?.destroy();
    m0doc = null;
    return {};
  }
  return spikeHandle(msg);
};
