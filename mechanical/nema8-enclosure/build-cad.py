"""Regenerate R7 in assembly coordinates, verify fit, then prepare print plates."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent
for script in ("case.py", "verify-fit.py", "export-print.py"):
    subprocess.run([sys.executable, str(root / script)], cwd=root, check=True)
