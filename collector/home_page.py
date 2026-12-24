"""Keep the simple home page at the root. The studio PC uploads its full snapshot as index.html every hour;
move that to full/index.html, refresh data/studio.json from it, and put home.html back as index.html."""
import os, shutil, subprocess, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
idx, full, home = (os.path.join(R, *p) for p in (["index.html"], ["full", "index.html"], ["home.html"]))
h = open(idx, encoding="utf-8").read()
if "hh-home-v1" not in h:
    if "const D=" not in h:
        sys.exit("index.html is neither the home page nor a studio snapshot; left alone")
    os.makedirs(os.path.dirname(full), exist_ok=True)
    shutil.copyfile(idx, full)
    subprocess.run([sys.executable, os.path.join(R, "collector", "studio_extract.py"), full], check=False)
    print("snapshot moved to full/")
shutil.copyfile(home, idx)
