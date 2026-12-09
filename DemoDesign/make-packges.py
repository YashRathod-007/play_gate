#!/usr/bin/env python3
"""Generate small demo game packages (zip files) so the download flow has real files to serve."""
import json, os, random, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
games = json.load(open(os.path.join(ROOT, "games.json"), encoding="utf-8"))
os.makedirs(os.path.join(ROOT, "files"), exist_ok=True)

for i, g in enumerate(games):
    rng = random.Random(g["id"])
    path = os.path.join(ROOT, "files", g["file"])
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        z.writestr("README.txt",
                   f"{g['title']} v{g['version']}\n\nThis is a placeholder package for the Play Gate portfolio demo.\n"
                   "It contains no real game content.\n")
        size = (2 + i % 4) * 1024 * 1024  # 2-5 MB
        z.writestr("data/assets.bin", rng.randbytes(size))
    print(path, os.path.getsize(path))