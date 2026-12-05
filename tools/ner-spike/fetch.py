"""Fetch the files a manifest lists into the data folder, and check each hash.

    python -I fetch.py blanks/manifest.json            # fetch what is missing, check hashes
    python -I fetch.py blanks/manifest.json --record   # first fetch: write hashes into the manifest

A manifest holds addresses, dates and hashes only; the files go to the data
folder outside the repository (REDACTORATOR_DATA, default
~/redactorator-data/phase-6). A file whose hash differs from the manifest stops
the run: a new revision of a form moves its fields, and a changed model file is
a different model.

Requests are anonymous: no token, no cookie, and a generic User-Agent.
"""

from __future__ import annotations

import datetime
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

USER_AGENT = "python-urllib"


def data_dir() -> Path:
    return Path(os.environ.get("REDACTORATOR_DATA", "~/redactorator-data/phase-6")).expanduser()


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, target: Path) -> None:
    """Fetch `url` to `target`, resuming a partial file, and fail unless every byte the server
    announced arrived. A dropped connection must never leave a short file under the final name."""
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    for _attempt in range(20):
        have = partial.stat().st_size if partial.exists() else 0
        headers = {"User-Agent": USER_AGENT}
        if have:
            headers["Range"] = f"bytes={have}-"
        request = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                if have and response.status != 206:
                    have = 0  # the server sent the whole file again
                length = response.headers.get("Content-Length")
                if length is None:
                    raise RuntimeError(f"{url}: the server gave no Content-Length, so a short file could not be told from a whole one")
                total = have + int(length)
                with partial.open("ab" if have else "wb") as out:
                    while chunk := response.read(1 << 20):
                        out.write(chunk)
        except (OSError, TimeoutError) as error:
            print(f"  connection lost ({error}); resuming")
            continue
        if partial.stat().st_size == total:
            partial.rename(target)
            return
        print(f"  got {partial.stat().st_size} of {total} bytes; resuming")
    raise RuntimeError(f"{url}: could not be fetched whole")


def main(argv: list[str]) -> int:
    record = "--record" in argv
    manifest_path = Path(next(arg for arg in argv if not arg.startswith("--")))
    manifest = json.loads(manifest_path.read_text())
    folder = data_dir() / manifest["folder"]
    failed = False
    for entry in manifest["files"]:
        target = folder / entry["path"]
        if not target.exists():
            if "url" not in entry:
                print(f"MISSING {target}: no address in the manifest; put the file there by hand")
                failed = True
                continue
            print(f"fetching {entry['url']}")
            download(entry["url"], target)
            if record:
                entry["fetched"] = datetime.date.today().isoformat()
        actual = sha256(target)
        if record and "sha256" not in entry:
            entry["sha256"] = actual
            entry["bytes"] = target.stat().st_size
        if entry.get("sha256") != actual:
            print(f"HASH MISMATCH {target}: manifest {entry.get('sha256')}, file {actual}")
            failed = True
        else:
            print(f"ok {entry['path']} {actual}")
    if record:
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
