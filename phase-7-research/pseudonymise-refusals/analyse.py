"""For each value in out/full: the stand-ins' geometry against each other. For the refused ones: the
true ink clearance (Helvetica's glyph outlines' bounding boxes), the depth the rule saw, and which
of the possible changes would clear it. For the written ones: how near they came."""
import json, glob, math, os, sys, collections

ROOT = os.path.expanduser("~/redactorator-scratch/pseudonymise-refusals/out")
# Helvetica AFM: advance, and glyph bounding box (llx lly urx ury), thousandths of an em.
AFM = {
    "P": (667, (88, 0, 618, 718)), "E": (667, (86, 0, 616, 718)), "R": (722, (88, 0, 684, 718)),
    "S": (667, (49, -19, 620, 737)), "O": (778, (39, -19, 739, 737)), "N": (722, (76, 0, 646, 718)),
    "_": (556, (0, -125, 556, -75)),
    "0": (556, (37, -19, 519, 703)), "1": (556, (101, 0, 359, 703)), "2": (556, (26, 0, 507, 703)),
    "3": (556, (34, -19, 522, 703)), "4": (556, (25, 0, 523, 703)), "5": (556, (32, -19, 514, 688)),
    "6": (556, (38, -19, 518, 703)), "7": (556, (37, 0, 523, 688)), "8": (556, (38, -19, 517, 703)),
    "9": (556, (42, -19, 514, 703)),
}


def frame(quad):
    """The stand-in's frame: baseline start, along, up (page space, y down), size."""
    a, b, c, d = quad
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    up = (a[0] - d[0], a[1] - d[1])
    s = math.hypot(*up)
    v = (up[0] / s, up[1] / s)
    base = (d[0] + v[0] * 0.25 * s, d[1] + v[1] * 0.25 * s)
    return base, u, v, s, L


def to(fr, p):
    base, u, v, _, _ = fr
    x, y = p[0] - base[0], p[1] - base[1]
    return (x * u[0] + y * u[1], x * v[0] + y * v[1])


def at(fr, s, t):
    base, u, v, _, _ = fr
    return (base[0] + u[0] * s + v[0] * t, base[1] + u[1] * s + v[1] * t)


def sat_depth(a, b):
    axes = []
    for q in (a, b):
        for i in range(len(q)):
            p, n = q[i], q[(i + 1) % len(q)]
            L = math.hypot(n[0] - p[0], n[1] - p[1])
            if L == 0:
                continue
            axes.append(((p[1] - n[1]) / L, (n[0] - p[0]) / L))
    best = math.inf
    for nx, ny in axes:
        pa = [x * nx + y * ny for x, y in a]
        pb = [x * nx + y * ny for x, y in b]
        best = min(best, min(max(pa), max(pb)) - max(min(pa), min(pb)))
    return best


def boxq(b):
    x0, y0, x1, y1 = b
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def inquad(q, p):
    sides = []
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        sides.append((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))
    return all(s > 0 for s in sides) or all(s < 0 for s in sides)


def letters_of(st):
    """Each stand-in letter: origin, character, and its squeeze (the box over the natural width)."""
    squeeze = min(1.0, st["boxLength"] / st["natural"]) if st["natural"] else 1.0
    return [(g, squeeze) for g in st["letters"]]


def leaning_body(fr, g, squeeze):
    """The letter's body as the rule means it (baseline to 0.7 of the size, its advance wide), leaning with its line."""
    adv = AFM.get(g["c"], (556, None))[0] / 1000 * fr[3] * squeeze
    s0, t0 = to(fr, g["origin"])
    return [at(fr, s0, t0), at(fr, s0 + adv, t0), at(fr, s0 + adv, t0 + 0.7 * fr[3]), at(fr, s0, t0 + 0.7 * fr[3])]


def ink(fr, g, squeeze):
    """The letter's true ink box (its glyph's bounding box), in its own frame: (s0, s1, t0, t1)."""
    adv, (llx, lly, urx, ury) = AFM.get(g["c"], (556, (0, 0, 556, 703)))
    S = fr[3]
    s, t = to(fr, g["origin"])
    return (s + llx / 1000 * S * squeeze, s + urx / 1000 * S * squeeze, t + lly / 1000 * S, t + ury / 1000 * S)


def standin_quad(fr, length, below=0.25, above=0.75):
    return [at(fr, 0, above * fr[3]), at(fr, length, above * fr[3]), at(fr, length, -below * fr[3]), at(fr, 0, -below * fr[3])]


def pairs(r):
    sts = [st for st in r.get("stretches", []) if st.get("quad") and st["letters"]]
    for A in sts:
        for B in sts:
            if A is not B:
                yield A, B


def judge(r, below=0.25, lean=False, scale=1.0):
    """Whether the 'other ink' clause fires, with the box's reach below the baseline `below`, bodies leaning
    with their line (`lean`), and stand-ins written `scale` times as large about their baselines."""
    worst = -math.inf
    for A, B in pairs(r):
        fa = frame(A["quad"])
        fa = (fa[0], fa[1], fa[2], fa[3] * scale, fa[4])
        qa = standin_quad(fa, A["boxLength"] * scale, below)
        fb = frame(B["quad"])
        fb = (fb[0], fb[1], fb[2], fb[3] * scale, fb[4])
        for g, sq in letters_of(B):
            # Where the letter would be with the stand-in scaled about its own start on the baseline.
            s, t = to(frame(B["quad"]), g["origin"])
            g2 = dict(g, origin=at(fb, s * scale, t))
            body = leaning_body(fb, g2, sq)
            if not lean:
                xs = [p[0] for p in body]; ys = [p[1] for p in body]
                body = boxq((min(xs), min(ys), max(xs), max(ys)))
            # Its centre (font box centre: 0.35 of the size above the baseline, half its advance along).
            adv = AFM.get(g["c"], (556, None))[0] / 1000 * fb[3] * sq
            centre = at(fb, s * scale + adv / 2, t + 0.35 * fb[3])
            if inquad(qa, centre):
                continue
            worst = max(worst, sat_depth(qa, body))
    return worst  # > 0.01 fires


def ink_clearance(r):
    """The least gap, in points, between the ink of one stand-in's letters and another's, over pairs that
    overlap along the line; negative where they truly overlap."""
    best = math.inf
    for A, B in pairs(r):
        fa = frame(A["quad"])
        fb = frame(B["quad"])
        for ga, sqa in letters_of(A):
            a0, a1, at0, at1 = ink(fa, ga, sqa)
            for gb, sqb in letters_of(B):
                # B's ink box corners into A's frame (small relative turn).
                b0, b1, bt0, bt1 = ink(fb, gb, sqb)
                corners = [to(fa, at(fb, s, t)) for s in (b0, b1) for t in (bt0, bt1)]
                bs0 = min(c[0] for c in corners); bs1 = max(c[0] for c in corners)
                bt0_ = min(c[1] for c in corners); bt1_ = max(c[1] for c in corners)
                if min(a1, bs1) - max(a0, bs0) <= 0:
                    continue
                gap = max(at0 - bt1_, bt0_ - at1)
                best = min(best, gap)
    return best


def baseline_gap(r):
    """For the first refused pair: the distance between the two stand-ins' baselines, over their sizes."""
    out = []
    for A, B in pairs(r):
        fa = frame(A["quad"]); fb = frame(B["quad"])
        s, t = to(fa, fb[0])
        out.append((abs(t), fa[3], fb[3]))
    return out


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else "full"
    rows = []
    written = collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(ROOT, src, "*.jsonl"))):
        for line in open(path):
            r = json.loads(line)
            multi = len([st for st in r.get("stretches", []) if st.get("quad")]) >= 2
            base = judge(r) if multi else -math.inf
            if r["pseudonymise"] == "written":
                if multi:
                    written[r["set"]].append(base)
                continue
            gaps = baseline_gap(r)
            d, sa, sb = min(gaps)
            row = {
                "set": r["set"], "stem": r["stem"], "value": r["value"], "kind": r["kind"], "text": r["text"],
                "tilt": r["tilt"], "runs": len(r["text"]), "picture": r["picture"],
                "redact": r["redact"], "first": r["firstRule"], "rules": r["rules"],
                "named": len({tuple(f["box"]) for f in r["findings"]}),
                "depth": max(f["bodyDepth"] for f in r["findings"]),
                "pitch_over_size": round(d / max(sa, sb), 2), "pitch": round(d, 2), "size": round(max(sa, sb), 2),
                "ink_gap": round(ink_clearance(r), 2),
                "model_fires": judge(r) > 0.01,
                "lean_fires": judge(r, lean=True) > 0.01,
                "below15_fires": judge(r, below=0.15) > 0.01,
                "below15_lean_fires": judge(r, below=0.15, lean=True) > 0.01,
                "scale80_fires": judge(r, scale=0.8) > 0.01,
                "all_written": all(st["written"] for st in r["stretches"]),
                "squeezed": [st["standIn"] for st in r["stretches"] if st["natural"] and st["boxLength"] < st["natural"] - 0.01],
                "gaps": r["gaps"],
            }
            rows.append(row)
    json.dump(rows, open(os.path.join(ROOT, f"refused-{src}.json"), "w"), indent=1)
    for row in rows:
        print(json.dumps({k: row[k] for k in ("set", "stem", "value", "runs", "tilt", "depth", "pitch_over_size", "ink_gap", "model_fires", "lean_fires", "below15_fires", "below15_lean_fires", "scale80_fires", "squeezed")}))
    print("model reproduces the rule on", sum(r["model_fires"] for r in rows), "of", len(rows))
    for key in ("lean_fires", "below15_fires", "below15_lean_fires", "scale80_fires"):
        print(key, "still refused:", sum(r[key] for r in rows))
    print("true ink overlap (gap < 0):", sum(r["ink_gap"] < 0 for r in rows), "; gap < 0.5 pt:", sum(r["ink_gap"] < 0.5 for r in rows))
    for s, depths in sorted(written.items()):
        close = sorted(depths, reverse=True)
        print(s, "written with 2+ stand-ins:", len(depths), "; within 0.5 pt of firing:", sum(-0.5 < x <= 0.01 for x in depths), "; nearest:", [round(x, 2) for x in close[:3]])


main()
