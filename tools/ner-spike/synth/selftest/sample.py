"""A two-page sample document that exercises the plant list and the locator.

    REDACTORATOR_DATA=<a scratch folder> uv run python -m synth.selftest.sample

It is not part of the set. It shows a generator's whole job in one screen, and
fails if the locator stops finding what was planted.
"""

from __future__ import annotations

import sys

from ..common import DEFAULT_SEED, Doc, data_dir
from ..htmlpdf import render
from ..locate import extract_text, locate, validate


def make(doc_id: str, seed: int) -> Doc:
    doc = Doc(doc_id, "selftest", "US", variant="plain", source=f"template selftest, generator seed {seed}", licence="made for this repository; no real person", seed=seed)
    person = doc.plant("person", "Maria T Okafor", 0, "client", "person:1", origin="us-west-african", role="client")
    listed = doc.plant("person", "OKAFOR, MARIA T", 0, "register-row", "person:1", origin="us-west-african", role="client")
    firm = doc.plant("organisation", "Hartwell & Okafor LLP", 0, "firm", "org:1", org_kind="employer-or-client")
    address = doc.plant("address", "1200 Main St Ste 4 Dayton, OH 45402", 0, "firm-address", "address:1")
    ssn = doc.plant("us-ssn", "123-45-6789", 0, "ssn", "ssn:1")
    born = doc.plant("date-of-birth", "03/14/1981", 1, "dob", "dob:1")
    hired = doc.plant("date", "06/01/2019", 1, "hired", "date:1", role="joining")
    title = doc.plant("designation", "Senior Bookkeeper", 1, "title", "designation:1")
    pay = doc.plant("amount", "$1,200.00", 0, "pay", "amount:1")
    html = f"""<html><head><style>@page{{size:Letter;margin:15mm}} body{{font-family:Helvetica;font-size:10pt}}
    td{{border:1px solid #999;padding:2pt 6pt}} .break{{break-before:page}}</style></head><body>
    <p>{firm.replace('&', '&amp;')}<br>1200 Main St Ste 4<br>Dayton, OH 45402</p><p>Dear {person},</p>
    <table><tr><td>{listed}</td><td>{ssn}</td><td>{pay}</td></tr></table><p class="break">Date of birth: {born}</p><p>Hired: {hired}</p><p>Title: {title}</p></body></html>"""
    render(html, doc.pdf_path)
    del address
    return doc


if __name__ == "__main__":
    doc = make("selftest-01", DEFAULT_SEED)
    doc.save_plants()
    extract_text([doc.doc_id])
    problems = locate(doc.doc_id)
    print(problems or "located", "| validator", "passed" if validate([doc.doc_id]) else "FAILED", "|", data_dir())
    sys.exit(1 if problems else 0)
