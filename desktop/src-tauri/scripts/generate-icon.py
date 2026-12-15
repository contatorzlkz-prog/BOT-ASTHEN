from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons"
OUT.mkdir(parents=True, exist_ok=True)

size = 512
image = Image.new("RGBA", (size, size), (7, 20, 31, 255))
draw = ImageDraw.Draw(image)

# Restrained blue-black tile with a silver triangular A mark.
draw.rounded_rectangle((12, 12, 500, 500), radius=92, fill=(10, 29, 44, 255), outline=(44, 83, 110, 255), width=7)
draw.polygon([(256, 70), (91, 430), (164, 430), (256, 239), (348, 430), (421, 430)], fill=(190, 221, 239, 255))
draw.polygon([(256, 286), (216, 372), (296, 372)], fill=(10, 29, 44, 255))
# Small angled notch keeps the silhouette distinct without a crossbar.
draw.polygon([(256, 70), (220, 151), (256, 132), (292, 151)], fill=(225, 239, 248, 255))

image.save(OUT / "icon.png", optimize=True)
image.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("CENTRAL ASTHEN icon generated.")
