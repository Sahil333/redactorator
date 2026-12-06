"""Compare the page text the app stores with the page text this spike reads.

    python3 -I tools/ner-spike/pagetext/compare_app_text.py <folder of .app-text.json> <folder of .text.json>

For each document in the first folder (written by app_text.mjs) it finds the same
document in the second (written by extract.mjs) and compares every page, character by
character. It prints one line per document and exits with 1 if any page differs.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path


def main(app_folder: str, spike_folder: str) -> int:
    differing = 0
    for app_file in sorted(Path(app_folder).glob("*.app-text.json")):
        name = app_file.name.removesuffix(".app-text.json")
        app = json.loads(app_file.read_text())
        spike = json.loads((Path(spike_folder) / f"{name}.text.json").read_text())
        same_file = app["sha256"] == spike["sha256"]
        pages = []
        for index, (ours, theirs) in enumerate(zip(spike["pages"], app["pages"])):
            mine = ours.get("chars") or list(ours["text"])
            if mine != theirs["chars"]:
                first = next((i for i, (a, b) in enumerate(zip(mine, theirs["chars"])) if a != b), min(len(mine), len(theirs["chars"])))
                pages.append(f"page {index} differs at character {first} (lengths {len(mine)} and {len(theirs['chars'])})")
        if len(spike["pages"]) != len(app["pages"]):
            pages.append(f"page counts {len(spike['pages'])} and {len(app['pages'])}")
        if pages or not same_file:
            differing += 1
        chars = sum(len(page["chars"]) for page in app["pages"])
        print(f"{name}: reader tag {app['readerTag']}, removed {app['removed']}, {len(app['pages'])} page(s), {chars} characters, same file {same_file}: {'identical' if not pages else '; '.join(pages)}")
    return 1 if differing else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
