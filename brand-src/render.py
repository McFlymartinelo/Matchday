"""Headless Edge screenshot / PDF helpers."""
import subprocess, sys, os
from pathlib import Path
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
PROF = Path(__file__).resolve().parent / "work" / "edge-profile"
def _base(w=None, h=None, transparent=False):
    a = [EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--allow-file-access-from-files",
         "--force-device-scale-factor=1", "--virtual-time-budget=3000", f"--user-data-dir={PROF}"]
    if w: a.append(f"--window-size={w},{h}")
    if transparent: a.append("--default-background-color=00000000")
    return a
def shot(html_path, w, h, out, transparent=False):
    out = Path(out).resolve(); out.unlink(missing_ok=True)
    r = subprocess.run(_base(w, h, transparent) + [f"--screenshot={out}", Path(html_path).resolve().as_uri()],
                       capture_output=True, text=True, timeout=120)
    if not out.exists(): raise RuntimeError(r.stderr[-1500:])
    return out
def pdf(html_path, out):
    out = Path(out).resolve(); out.unlink(missing_ok=True)
    r = subprocess.run(_base() + ["--no-pdf-header-footer", f"--print-to-pdf={out}", Path(html_path).resolve().as_uri()],
                       capture_output=True, text=True, timeout=180)
    if not out.exists(): raise RuntimeError(r.stderr[-1500:])
    return out
if __name__ == "__main__":
    shot(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4])
