from pathlib import Path

from PIL import Image, ImageDraw


SOURCE_ROOT = Path(
    r"C:\Users\Admin\Documents\q2\素材库\分类整理\03_Q版_视频截帧"
)
OUTPUT_ROOT = Path(__file__).resolve().parents[1] / "public" / "ai" / "mascots"
FILL_COLOR = (255, 0, 255)
PADDING = 18
MAX_WIDTH = 440
MAX_HEIGHT = 760


def extract_character(source: Path, destination: Path) -> None:
    image = Image.open(source).convert("RGB")
    width, height = image.size

    for seed in ((0, 0), (width - 1, 0), (0, height - 1), (width - 1, height - 1)):
        ImageDraw.floodfill(image, seed, FILL_COLOR, thresh=32)

    rgba = image.convert("RGBA")
    pixels = rgba.load()

    for y in range(height):
        for x in range(width):
            if pixels[x, y][:3] == FILL_COLOR:
                pixels[x, y] = (0, 0, 0, 0)

    bounds = rgba.getbbox()
    if not bounds:
        raise ValueError(f"No foreground found in {source}")

    left, top, right, bottom = bounds
    cropped = rgba.crop(
        (
            max(0, left - PADDING),
            max(0, top - PADDING),
            min(width, right + PADDING),
            min(height, bottom + PADDING),
        )
    )
    cropped.thumbnail((MAX_WIDTH, MAX_HEIGHT), Image.Resampling.LANCZOS)
    destination.parent.mkdir(parents=True, exist_ok=True)
    cropped.save(destination, "WEBP", quality=92, method=6)


def main() -> None:
    sources = sorted(SOURCE_ROOT.rglob("*.png"))
    if not sources:
        raise SystemExit(f"No source mascots found under {SOURCE_ROOT}")

    for source in sources:
        destination = OUTPUT_ROOT / f"{source.parent.name}.webp"
        extract_character(source, destination)
        print(f"{source.parent.name}: {destination}")


if __name__ == "__main__":
    main()
