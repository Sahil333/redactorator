# Packages added for the export

None. Everything used was already installed:

- `torch.onnx.export(dynamo=False)`, the TorchScript exporter in `torch` 2.15.0
  (the dynamo exporter would have needed `onnxscript`);
- `onnxruntime.transformers.float16` (fp16) and `onnxruntime.quantization`
  (8-bit), both inside `onnxruntime` 1.32.0;
- `onnx` 1.23.2 for the checker;
- `psutil` 7.2.2 for `memory.py`, already in the environment as a dependency
  of another package (not listed in `pyproject.toml`).
