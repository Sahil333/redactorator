// Stand-in for a second heavy consumer: allocates `mb` MB in 16 MB blocks and writes one byte in
// every 4 KB page so the memory is resident, then holds it until terminated.
const held = [];
onmessage = ({ data: { mb } }) => {
  try {
    for (let left = mb; left > 0; left -= 16) {
      const b = new Uint8Array(Math.min(16, left) * 1024 * 1024);
      for (let i = 0; i < b.length; i += 4096) b[i] = 1;
      held.push(b);
    }
    postMessage({ ok: true, mb, blocks: held.length });
  } catch (e) {
    postMessage({ ok: false, mb, blocks: held.length, error: { message: String(e?.message ?? e) } });
  }
};
