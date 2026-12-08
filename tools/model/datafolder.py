"""Where the model tools read and write: the data folder, which never enters the repository.

Its path is the variable REDACTORATOR_DATA, by default ~/redactorator-data/phase-6. Inside it:

    models/gliner2-pii/<REVISION>/   the authors' files at the pinned revision (export.py downloads them)
    models/export/full.onnx          the whole graph at 32 bits (export.py)
    models/export/model.onnx         the file the app ships, 649 MB (variants.py)
    models/published/                the pieces and the licences, as the app fetches them (publish.py)
"""

import hashlib
import os
from pathlib import Path

REPOSITORY = "fastino/gliner2-privacy-filter-PII-multi"
REVISION = "1cb4166094dc58fa8d836429f060d6c95f62b495"

DATA = Path(os.environ.get("REDACTORATOR_DATA") or "~/redactorator-data/phase-6").expanduser()
WEIGHTS = DATA / "models" / "gliner2-pii" / REVISION
FULL = DATA / "models" / "export" / "full.onnx"
MODEL = DATA / "models" / "export" / "model.onnx"
PUBLISHED = DATA / "models" / "published"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while block := file.read(1 << 20):
            digest.update(block)
    return digest.hexdigest()
