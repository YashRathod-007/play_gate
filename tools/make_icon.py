"""Convert app/assets/play gate logo.png into a multi-size Windows icon.ico."""

from __future__ import annotations

from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_PNG = ROOT / "app" / "assets" / "play gate logo.png"
OUT_ICO = ROOT / "app" / "assets" / "icon.ico"


def make_icon() -> Path:
    if not SRC_PNG.exists():
        raise FileNotFoundError(f"Logo not found: {SRC_PNG}")

    with Image.open(SRC_PNG) as img:
        rgba = img.convert("RGBA")
        # Pad to square so Windows icon scaling never distorts the logo
        side = max(rgba.size)
        square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        offset = ((side - rgba.width) // 2, (side - rgba.height) // 2)
        square.paste(rgba, offset)
        square.save(
            OUT_ICO,
            format="ICO",
            sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
        )

    return OUT_ICO


if __name__ == "__main__":
    ico = make_icon()
    print(f"Generated icon: {ico}")
