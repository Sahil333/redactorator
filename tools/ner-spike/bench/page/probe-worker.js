// The same busy loop as bench.mjs's probe, on a worker thread.
onmessage = ({ data: { n } }) => {
  const t0 = performance.now();
  let x = 0;
  for (let i = 0; i < n; i++) x = (x + Math.sqrt(i) * 1.0000001) % 1e9;
  postMessage({ ms: performance.now() - t0, x });
};
