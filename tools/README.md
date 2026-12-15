# Tools

## Overview

Developer tools that run outside the browser app. They are not shipped with it.
The TypeScript tools import engine sources, so Vite builds each into one file
for Node (`tools/vite.config.ts`, into `tools/.build/`, which git ignores):
`pnpm build:tools`, which `pnpm packs` and `pnpm test:tools` run first. `tools/tsconfig.json` typechecks them, and the `tools`
zone in `.fallowrc.json` lets them import `model` and `detect`.

## Subdirectories & Boundaries

- arlington: `generate.py` writes the allowlist's role table, `engine/pdf/allowlistRoles.generated.ts`, from the vendored Arlington PDF Model (`vendor/arlington`) and our decisions (`engine/pdf/allowlist-decisions.json`). Python's standard library only. `--check`, run by `pnpm test:tools`, fails when the table is not what it would write.
- dataset: [./dataset/README.md](./dataset/README.md) - The Python dataset tools (a uv project). `validate.py` checks ground-truth files against `dataset/ground-truth.schema.json` and the cross-field rules the schema cannot state. Run by `pnpm test:tools`.
- model: [./model/README.md](./model/README.md) - The Python model tools (a uv project): export GLiNER2-PII to one ONNX graph, make the 649 MB file the app ships, cut it and the tokenizer files into the pieces the app downloads with the `files` field of the model's spec, and make the parity references. The model and its pieces live in the data folder (`REDACTORATOR_DATA`), never in the repository. Its tests run in `pnpm test:tools` without the export's packages.
- secrets: `check.ts`, the secrets check (`docs/designs/accounts-and-offline.md`, entry 73, and `docs/designs/payments-razorpay.md`, entry 37), run first by `pnpm test:tools` as `node tools/.build/secrets.mjs`. It reads every file git tracks, as it is on disk, and fails when one holds a Stripe live key (`sk_live_` or `rk_live_` and 16 or more letters or digits), a Stripe webhook signing secret (`whsec_` and 16 or more), a Razorpay key id of either mode (`rzp_live_` or `rzp_test_` and 14 letters or digits: an id is public, but it names the business's account), a Razorpay secret given as its setting (`RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` with 16 or more letters or digits; a Razorpay secret has no form of its own), or a private key block, a PGP one included. The Stripe patterns stay as a guard that costs nothing. The tests' own key pair under `tests/e2e/keys/` is exempt. It prints the file, the line and the kind of secret, never the value. The test settings use values it does not match: short made-up key ids such as `rzp_test_unit`, and secrets with hyphens such as `e2e-webhook-secret`. `scan.ts` holds the patterns and the reading, `scan.test.ts` tests them with made-up secrets put together as it runs, so that it holds none itself; Vitest runs it with the other unit tests.
- ocr: [./ocr/README.md](./ocr/README.md) - The OCR engine's Python reference (a uv project): PaddleOCR PP-OCRv5 on Python ONNX Runtime with the steps around its models in OpenCV and NumPy, which writes the parity fixture of `engine/ocr/paddle/` and the engine's self-test picture from made-up pictures. Its tests run in `pnpm test:tools`.
- packs: [./packs/README.md](./packs/README.md) - The pack compiler: Auto mode's YAML rules and lists to the JSON the detection worker imports, with the checks every rule must pass. `pnpm packs` runs it and the fixture generator. Their output is not committed; `pnpm build`, `pnpm dev` and the tests run `pnpm packs` first.
