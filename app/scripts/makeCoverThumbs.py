"""Generate lightweight 384x216 cover-sm.webp thumbnails for the Storybook Cover Shelf."""

from __future__ import annotations

from pathlib import Path
from PIL import Image

PUBLIC_IMAGES = Path(__file__).resolve().parent.parent / "public" / "images"
THUMB_SIZE = (384, 216)


def main() -> None:
    count = 0
    for story_dir in sorted(PUBLIC_IMAGES.iterdir()):
        if not story_dir.is_dir():
            continue
        src = story_dir / "p01.webp"
        if not src.exists():
            continue
        dest = story_dir / "cover-sm.webp"
        with Image.open(src) as img:
            thumb = img.convert("RGB").resize(THUMB_SIZE, Image.Resampling.LANCZOS)
            thumb.save(dest, "WEBP", quality=82, method=6)
        count += 1
        print(f"wrote {dest.relative_to(PUBLIC_IMAGES.parent)} ({dest.stat().st_size} bytes)")
    print(f"generated {count} shelf cover thumbnails")


if __name__ == "__main__":
    main()
