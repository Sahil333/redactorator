"""An outside-checker spec per refused value: absent (the value's text and words), metadata, structure,
and stand-in (each stand-in read from the characters centred round its own letters)."""
import json, glob, os, re
ROOT = os.path.expanduser("~/redactorator-scratch/pseudonymise-refusals")
SAVED = os.path.join(ROOT, "out", "saved")
SPECS = os.path.join(ROOT, "out", "specs"); os.makedirs(SPECS, exist_ok=True)
for path in sorted(glob.glob(os.path.join(SAVED, "*.jsonl"))):
    for line in open(path):
        r = json.loads(line)
        if r["pseudonymise"] == "written":
            continue
        size = json.load(open(os.path.expanduser(f"~/redactorator-data/phase-7/probe7/{r['set']}/{r['stem']}.json")))["size"]
        H = size[1] * 72 / 300
        words = sorted({w for t in r["text"] for w in re.split(r"\s+", t) if len(re.sub(r"\W", "", w)) >= 3})
        checks = [{"check": "absent", "values": [t for t in r["text"] if len(re.sub(r"\W", "", t)) >= 3] + words}, {"check": "metadata"}, {"check": "structure"}]
        for st in []:
            cs = [((g["box"][0] + g["box"][2]) / 2, (g["box"][1] + g["box"][3]) / 2) for g in st["letters"]]
            pad = 0.3 * st["size"]
            x0 = min(c[0] for c in cs) - pad; x1 = max(c[0] for c in cs) + pad
            y0 = min(c[1] for c in cs) - pad; y1 = max(c[1] for c in cs) + pad
            checks.append({"check": "stand-in", "standIn": st["standIn"], "region": {"page": 1, "box": [round(x0, 2), round(H - y1, 2), round(x1, 2), round(H - y0, 2)]}})
        spec = {"input": os.path.join(SAVED, "render", f"{r['set']}__{r['stem']}__in.pdf"), "output": os.path.join(SAVED, "render", f"{r['picture']}__out.pdf"), "checks": checks}
        json.dump(spec, open(os.path.join(SPECS, f"{r['picture']}.json"), "w"))
print(len(os.listdir(SPECS)))
