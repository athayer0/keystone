"""Run the full offline pipeline: extract -> graph -> model. Takes ~5 minutes on a laptop."""
import runpy
from pathlib import Path

HERE = Path(__file__).resolve().parent / "pipeline"
for step in ["s01_extract.py", "s02_graph.py", "s03_model.py"]:
    print(f"\n=== {step} ===")
    runpy.run_path(str(HERE / step), run_name="__main__")
