# Tools

## Overview

Developer tools that run outside the browser app. They are not shipped with it.
The TypeScript tools import engine sources, so Vite builds each into one file
for Node (`tools/vite.config.ts`, into `tools/.build/`, which git ignores):
`pnpm build:tools`. `tools/tsconfig.json` typechecks them, and the `tools`
zone in `.fallowrc.json` lets them import `model` and `detect`.

## Subdirectories & Boundaries

- arlington: `generate.py` writes the allowlist's role table, `engine/pdf/allowlistRoles.generated.ts`, from the vendored Arlington PDF Model (`vendor/arlington`) and our decisions (`engine/pdf/allowlist-decisions.json`). Python's standard library only. `--check`, run by `pnpm test:tools`, fails when the table is not what it would write.
- dataset: [./dataset/README.md](./dataset/README.md) - The Python dataset tools (a uv project). `validate.py` checks ground-truth files against `dataset/ground-truth.schema.json` and the cross-field rules the schema cannot state. Run by `pnpm test:tools`.
- reading-fixtures: `build.ts` writes the eight fixtures of Phase 5's reading test (docs/designs/pseudonyms-and-restore.md, slice S0a) from `fixtures/reading-plain.pdf`, with the repo's own MuPDF build. It deletes each value's characters with MuPDF's redaction applied to text only, then writes its stand-in in Helvetica, not embedded, as the writer writes box labels: at the end of the page's content stream (`reading-end-<width>.pdf`), or directly after the text object that held the value (`reading-after-text-<width>.pdf`), at full width and squeezed along the baseline to 80, 50 and 20 percent. It stops if a value is not on the page exactly once, if a stand-in is wider than its value, or if MuPDF does not read the result back as expected. `pnpm reading-fixtures` builds and runs it; write the plain page first with `make_fixtures.py`. `tests/oracle/README.md` says how to read the fixtures.
- packs: [./packs/README.md](./packs/README.md) - The pack compiler: Auto mode's YAML rules and lists to the JSON the detection worker imports, with the checks every rule must pass. `pnpm packs` runs it and the fixture generator. Their output is not committed; `pnpm build`, `pnpm dev` and the tests run `pnpm packs` first.
