"""Our own templates: HTML printed to PDF by the installed Chrome.

    render_many([(html_text, pdf_path, "Letter"), ...])

Chrome writes the date into each file, so every PDF is saved again through
`common.save_pdf`, which leaves the same bytes for the same content. The fonts
are this machine's: another machine may print different bytes for the same
seed. Use only fonts macOS ships (Helvetica, Arial, Times New Roman, Courier
New, Georgia, Verdana, Menlo) and load nothing from the network.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

import pymupdf

from .common import REPO, SPIKE, save_pdf


def render_many(jobs: list[tuple[str, Path, str]]) -> None:
    with tempfile.TemporaryDirectory() as folder:
        job_list = []
        for index, (html, pdf_path, page_format) in enumerate(jobs):
            html_path = Path(folder) / f"{index}.html"
            html_path.write_text(html, encoding="utf-8")
            job_list.append({"html": str(html_path), "pdf": str(Path(folder) / f"{index}.pdf"), "format": page_format})
        jobs_path = Path(folder) / "jobs.json"
        jobs_path.write_text(json.dumps(job_list))
        subprocess.run(["node", str(SPIKE / "synth" / "print_html.mjs"), str(jobs_path)], check=True, cwd=REPO)
        for job, (_, pdf_path, _) in zip(job_list, jobs):
            with pymupdf.open(job["pdf"]) as document:
                save_pdf(document, pdf_path)


def render(html: str, pdf_path: Path, page_format: str = "Letter") -> None:
    render_many([(html, pdf_path, page_format)])
