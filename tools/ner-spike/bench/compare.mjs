// Browser outputs against Python ONNX Runtime's outputs for the same inputs and the same file.

export const THRESHOLDS = [0.3, 0.5, 0.7];
const logit = (p) => Math.log(p / (1 - p));

// a, b: Float32Arrays of one output. Cells that are -inf in either (invalid spans) are compared
// only for agreeing on being -inf; the differences are over cells finite in both.
export function compareArrays(a, b, thresholds = THRESHOLDS) {
  if (a.length !== b.length) return { error: `length ${a.length} vs ${b.length}` };
  let maxAbs = 0, sumAbs = 0, maxProb = 0, sumProb = 0, n = 0, finiteMismatch = 0, nan = 0;
  const sig = (v) => 1 / (1 + Math.exp(-v));
  const cuts = thresholds.map((t) => ({ t, cut: logit(t), browserOnly: 0, pythonOnly: 0, both: 0 }));
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (Number.isNaN(x) || Number.isNaN(y)) { nan++; continue; }
    if (Number.isFinite(x) !== Number.isFinite(y)) { finiteMismatch++; }
    else if (Number.isFinite(x)) {
      const d = Math.abs(x - y);
      if (d > maxAbs) maxAbs = d;
      sumAbs += d; n++;
      const dp = Math.abs(sig(x) - sig(y));
      if (dp > maxProb) maxProb = dp;
      sumProb += dp;
    }
    for (const c of cuts) {
      const ax = x > c.cut, by = y > c.cut;
      if (ax && by) c.both++; else if (ax) c.browserOnly++; else if (by) c.pythonOnly++;
    }
  }
  return {
    cells: a.length, finiteCells: n, maxAbs, meanAbs: n ? sumAbs / n : 0, maxProb, meanProb: n ? sumProb / n : 0, finiteMismatch, nan,
    thresholds: cuts.map(({ t, browserOnly, pythonOnly, both }) => ({ t, same: browserOnly === 0 && pythonOnly === 0, browserOnly, pythonOnly, both })),
  };
}

const argmax = (a) => a.reduce((best, v, i) => (v > a[best] ? i : best), 0);

// Merge per-window comparisons into one line per output.
export function summarise(perWindow) {
  const out = {};
  for (const w of perWindow) for (const [name, c] of Object.entries(w.outputs ?? {})) {
    const s = (out[name] ??= { windows: 0, maxAbs: 0, sumAbs: 0, maxProb: 0, sumProb: 0, finiteCells: 0, finiteMismatch: 0, nan: 0, errors: 0,
      thresholds: Object.fromEntries(THRESHOLDS.map((t) => [t, { windowsDiffering: 0, browserOnly: 0, pythonOnly: 0, both: 0 }])) });
    s.windows++;
    if (c.error) { s.errors++; continue; }
    s.maxAbs = Math.max(s.maxAbs, c.maxAbs);
    s.maxProb = Math.max(s.maxProb, c.maxProb);
    s.sumAbs += c.meanAbs * c.finiteCells; s.sumProb += c.meanProb * c.finiteCells; s.finiteCells += c.finiteCells;
    s.finiteMismatch += c.finiteMismatch; s.nan += c.nan;
    for (const t of c.thresholds) {
      const d = s.thresholds[t.t];
      if (!t.same) d.windowsDiffering++;
      d.browserOnly += t.browserOnly; d.pythonOnly += t.pythonOnly; d.both += t.both;
    }
  }
  for (const s of Object.values(out)) {
    s.meanAbs = s.finiteCells ? s.sumAbs / s.finiteCells : 0; s.meanProb = s.finiteCells ? s.sumProb / s.finiteCells : 0;
    delete s.sumAbs; delete s.sumProb;
  }
  const countArgmaxDiffer = perWindow.filter((w) => w.countArgmaxSame === false).length;
  return { outputs: out, countArgmaxDiffer, windows: perWindow.length };
}

export { argmax };
