// tables.md from results.json. Every table is headed with the machine it was measured on.

const MB = 1 << 20;
const mb = (b) => (b == null ? "-" : (b / MB).toFixed(0));
const ms = (x) => (x == null || Number.isNaN(x) ? "-" : x >= 100 ? x.toFixed(0) : x.toFixed(1));
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const row = (cells) => `| ${cells.join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const be = (m) => (m.backendKey === "webgpu" ? `WebGPU` : `WASM ${m.threads} thr`);

export function makeTables(results, run) {
  const m = results.machine ?? {};
  const header = `_this machine only: Apple M3 Pro, ${Math.round((m.memoryBytes ?? 0) / 2 ** 30)} GB, Chrome ${m.chrome ?? "?"}_`;
  const out = [`# Bench ${results.runName}${results.quick ? " (quick: a working test, not a measurement)" : ""}`, "",
    `Command: \`${run.command}\` on ${run.date}. ONNX Runtime Web ${run.versions.onnxruntimeWeb}. ` +
    `Launch: \`${JSON.stringify(run.launchOptions)}\`. Windows per run: ${results.config.windows || "all prepared"}, timed repeats per window: ${results.config.repeats}.`, ""];

  out.push("## Cold load", "", header, "",
    "Fetch: the model file from the local server into an ArrayBuffer. Create: `InferenceSession.create` from those bytes. " +
    "Load fails are results, listed under Failures.", "",
    table(["precision", "backend", "label set", "file MB", "loaded", "fetch ms", "create ms", "first run ms"],
      results.matrix.map((r) => [r.precision, be(r), r.labelSet, mb(r.fileBytes), r.load?.ok ? "yes" : "**no**",
        ms(r.load?.fetchMs), ms(r.load?.createMs), ms(r.run?.sessionFirstRunMs)])), "");

  out.push("## Time per window", "", header, "",
    "Each window runs once untimed for the statistics (its first run, reported apart), then `repeats` times. " +
    "Per window: median, 90th percentile and spread (min to max) of those repeats. Below, summarised over windows; " +
    "per-window figures with token counts are in results.json (`matrix[].run.windows`).", "",
    table(["precision", "backend", "label set", "windows", "tokens min-max", "median of medians ms", "worst p90 ms", "spread min-max ms", "first runs median ms", "ms per 100 tokens (median)"],
      results.matrix.filter((r) => r.run?.windows?.length).map((r) => {
        const w = r.run.windows.filter((x) => !x.error);
        const tok = w.map((x) => x.tokens);
        return [r.precision, be(r), r.labelSet, `${w.length}${r.run.windows.length > w.length ? ` (+${r.run.windows.length - w.length} failed)` : ""}`,
          `${Math.min(...tok)}-${Math.max(...tok)}`, ms(median(w.map((x) => x.medianMs))), ms(Math.max(...w.map((x) => x.p90Ms))),
          `${ms(Math.min(...w.map((x) => x.minMs)))}-${ms(Math.max(...w.map((x) => x.maxMs)))}`, ms(median(w.map((x) => x.firstMs))),
          ms(median(w.map((x) => (100 * x.medianMs) / x.tokens)))];
      })), "");

  out.push("## Memory, read from outside Chrome", "", header, "",
    "Sampled from Chrome's whole process tree started by Playwright (browser, GPU, renderer, utility): " +
    `summed RSS from \`ps\` every ${results.config.intervalMs} ms, and macOS \`footprint\` over the same pids every ${results.config.footprintMs} ms ` +
    "(its de-duplicated Summary Footprint). Summed RSS counts shared pages once per process (over-counts); footprint counts " +
    "dirty and compressed memory once and leaves out clean file-backed pages (can under-count). Baseline: median before load. " +
    "Steady: median during the timed runs. MB.", "",
    table(["precision", "backend", "label set", "RSS base", "RSS load peak", "RSS run peak", "RSS run steady", "fp base", "fp load peak", "fp run peak", "fp run steady", "GPU proc RSS peak", "renderer RSS peak", "page: UA memory after run"],
      results.matrix.map((r) => {
        const s = r.memory ?? {}, R = s.rss ?? {}, F = s.footprint ?? {};
        return [r.precision, be(r), r.labelSet, mb(R.baseline?.median), mb(R.load?.max), mb(R.run?.max), mb(R.run?.median),
          mb(F.baseline?.median), mb(F.load?.max), mb(F.run?.max), mb(F.run?.median),
          mb(s.rssPeakByProcessType?.gpu), mb(s.rssPeakByProcessType?.renderer), mb(r.memAfterRun?.uaSpecificBytes)];
      })), "");

  out.push("## Output check: browser against Python ONNX Runtime, same file, same inputs", "", header, "",
    "Over cells finite in both (span logits are -inf for spans past the text). 'Same cells' at t: the set of span cells with " +
    "sigmoid(logit) > t is identical in every window. Count argmax: the count head's predicted count agrees.", "",
    table(["precision", "backend", "label set", "passed", "span logit max abs", "span logit mean abs", "span prob max abs", "span prob mean abs", "count max abs", "-inf mismatches", "same cells 0.3 / 0.5 / 0.7", "count argmax differs"],
      results.matrix.filter((r) => r.check).map((r) => {
        const s = r.check.outputs.span_logits, c = r.check.outputs.count_logits;
        const t = s ? Object.values(s.thresholds).map((x) => (x.windowsDiffering ? `no (${x.browserOnly}+/${x.pythonOnly}-)` : "yes")).join(" / ") : "-";
        return [r.precision, be(r), r.labelSet, r.check.passed ? "yes" : "**no**", s?.maxAbs.toExponential(2) ?? "-", s?.meanAbs.toExponential(2) ?? "-", s?.maxProb.toExponential(2) ?? "-", s?.meanProb.toExponential(2) ?? "-",
          c?.maxAbs.toExponential(2) ?? "-", s?.finiteMismatch ?? "-", t, r.check.countArgmaxDiffer + (r.check.missing ? ` (${r.check.missing} without Python output)` : "")];
      })), "");

  if (results.hog.length) {
    out.push("## With a second heavy consumer in the tab (stand-in)", "", header, "",
      `A Web Worker allocates and touches ${results.hog[0].hogMb} MB before the model loads. It is a stand-in for the app's PDF worker ` +
      "holding a large document, not the app.", "",
      table(["precision", "backend", "stand-in ok", "loaded", "run ok", "median ms", "RSS peak MB", "fp peak MB", "crashed"],
        results.hog.map((r) => [r.precision, be(r), r.hog?.ok ? "yes" : "**no**", r.load?.ok ? "yes" : "**no**", r.run?.ok ? "yes" : "**no**",
          ms(median((r.run?.windows ?? []).map((w) => w.medianMs))), mb(Math.max(r.memory?.rss?.load?.max ?? 0, r.memory?.rss?.run?.max ?? 0)),
          mb(Math.max(r.memory?.footprint?.load?.max ?? 0, r.memory?.footprint?.run?.max ?? 0)), r.events?.crashed ? "**yes**" : "no"])), "");
  }

  const t = results.throttle;
  if (t) {
    out.push("## Throttled x4 (DevTools CPU throttling): a rough stand-in for a weaker laptop, not proof", "", header, "");
    if (t.skipped) out.push(`Skipped: ${t.skipped}.`, "");
    else {
      const med = (x) => ms(median((x?.windows ?? []).map((w) => w.medianMs)));
      out.push(`${t.precision} on WASM ${t.threads} threads, label set ${t.labelSet} (${t.why}). A fixed busy loop (probe) runs on the main thread, on a fresh Worker, and on a Worker started before the throttle and kept.`, "",
        table(["", "probe main ms", "probe fresh worker ms", "probe kept worker ms", "median ms per window"], [
          ["unthrottled", ms(t.probeBefore?.mainMs), ms(t.probeBefore?.workerMs), ms(t.probeBefore?.keptWorkerMs), med(t.runBefore)],
          ["page throttled (Emulation.setCPUThrottlingRate on the page)", ms(t.probePageThrottled?.mainMs), ms(t.probePageThrottled?.workerMs), ms(t.probePageThrottled?.keptWorkerMs), med(t.runPageThrottled)],
          ["after also sending it to each worker target (see below)", ms(t.probeWorkersToo?.mainMs), ms(t.probeWorkersToo?.workerMs), ms(t.probeWorkersToo?.keptWorkerMs), med(t.runWorkersToo)],
        ]), "", `Sending the throttle to worker targets: \`${JSON.stringify(t.workerThrottle ?? t.driverError ?? null).slice(0, 600)}\``, "");
    }
  }

  out.push("## Largest file on WebAssembly", "", header, "");
  const okWasm = results.matrix.filter((r) => r.backend === "wasm" && r.load?.ok && r.run?.ok && !r.events?.crashed);
  if (!okWasm.length) out.push("No file loaded and ran on WebAssembly in this run.", "");
  else {
    const biggest = Math.max(...okWasm.map((r) => r.fileBytes));
    const rs = okWasm.filter((r) => r.fileBytes === biggest);
    const peakFp = Math.max(...rs.map((r) => Math.max(r.memory?.footprint?.load?.max ?? 0, r.memory?.footprint?.run?.max ?? 0)));
    const peakRss = Math.max(...rs.map((r) => Math.max(r.memory?.rss?.load?.max ?? 0, r.memory?.rss?.run?.max ?? 0)));
    const hog = results.hog.filter((h) => h.backend === "wasm" && h.precision === rs[0].precision);
    out.push(`Largest file that loaded and ran on WebAssembly: **${rs[0].file}** (${mb(biggest)} MB), in ${rs.map((r) => `${be(r)} ${r.labelSet}`).join(", ")}. ` +
      `Highest Chrome-tree peak across those runs: footprint ${mb(peakFp)} MB, summed RSS ${mb(peakRss)} MB, on a machine with ${mb(m.memoryBytes)} MB. ` +
      (hog.length ? `With the ${hog[0].hogMb} MB stand-in worker as well: ${hog.map((h) => `${be(h)} ${h.load?.ok && h.run?.ok && !h.events?.crashed ? "loaded and ran" : "**failed**"}`).join(", ")}. ` : "") +
      "Whether that leaves room to spare is read against this machine only. This says nothing about weaker laptops; for one, " +
      "the same run would have to be measured on that laptop (its memory, its Chrome's per-tab and WebAssembly limits, and other tabs open).", "");
  }

  const fails = [...results.matrix, ...results.hog].filter((r) => !r.load?.ok || !r.run?.ok || r.events?.crashed || r.driverError || r.events?.pageErrors?.length);
  out.push("## Failures", "", header, "");
  if (!fails.length) out.push("None.", "");
  for (const r of fails) {
    out.push(`- ${r.precision} ${be(r)} ${r.labelSet}${r.hogMb ? ` with ${r.hogMb} MB stand-in` : ""}: ` +
      (r.load && !r.load.ok ? `load failed at ${r.load.stage}: \`${r.load.error?.message}\`. ` : "") +
      (r.driverError ? `driver: \`${r.driverError}\`. ` : "") + (r.events?.crashed ? "tab crashed. " : "") +
      (r.run && !r.run.ok ? `run errors: ${(r.run.windows ?? []).filter((w) => w.error).map((w) => `\`${w.error.message}\``).slice(0, 2).join(", ") || r.run.error?.message}. ` : "") +
      (r.events?.pageErrors?.length ? `page errors: \`${r.events.pageErrors.slice(0, 2).join(" | ")}\`. ` : "") +
      (r.events?.console?.filter((c) => c.startsWith("error")).length ? `console: \`${r.events.console.filter((c) => c.startsWith("error")).slice(0, 3).join(" | ")}\`` : ""));
  }
  const blocked = [...results.matrix, ...results.hog].flatMap((r) => r.events?.blocked ?? []);
  out.push("", `Requests to other origins blocked by the context: ${blocked.length}${blocked.length ? ` (${[...new Set(blocked)].slice(0, 5).join(", ")})` : ""}.`, "");
  return out.join("\n");
}
