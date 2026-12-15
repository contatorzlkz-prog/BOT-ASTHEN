from pathlib import Path
from PIL import Image, ImageDraw
import math

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "icons"
OUT.mkdir(parents=True, exist_ok=True)

size = 512
image = Image.new("RGBA", (size, size), (7, 20, 31, 255))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((12, 12, 500, 500), radius=92, fill=(10, 29, 44, 255), outline=(44, 83, 110, 255), width=7)
draw.polygon([(256, 70), (91, 430), (164, 430), (256, 239), (348, 430), (421, 430)], fill=(190, 221, 239, 255))
draw.polygon([(256, 286), (216, 372), (296, 372)], fill=(10, 29, 44, 255))
draw.polygon([(256, 70), (220, 151), (256, 132), (292, 151)], fill=(225, 239, 248, 255))
image.save(OUT / "icon.png", optimize=True)
image.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

# Compact dark vortex strip for the lightweight NSIS bootstrapper.
w, h = 164, 314
side = Image.new("RGB", (w, h))
pixels = side.load()
for y in range(h):
    for x in range(w):
        glow = max(0, 1 - math.sqrt(((x - 85) / 115) ** 2 + ((y - 150) / 190) ** 2))
        pixels[x, y] = (int(5 + 8 * glow), int(13 + 22 * glow), int(21 + 33 * glow))
art = ImageDraw.Draw(side)
cx, cy = 83, 150
for radius in range(40, 245, 13):
    box = (cx - radius * 1.2, cy - radius * .62, cx + radius * 1.2, cy + radius * .62)
    art.arc(box, start=188 + radius % 24, end=515 - radius % 31, fill=(25 + radius // 20, 52 + radius // 12, 74 + radius // 9), width=1)
for index in range(32):
    angle = index * math.tau / 32
    points = []
    for step in range(26):
        t = step / 25
        radius = 15 + t * 155
        a = angle + t * 1.1
        points.append((cx + math.cos(a) * radius * .78, cy + math.sin(a) * radius * .52))
    art.line(points, fill=(28, 58, 80), width=1)
# Geometric A silhouette, with a hollow center and no crossbar.
art.polygon([(82, 109), (52, 187), (67, 187), (82, 151), (97, 187), (112, 187)], fill=(194, 221, 237))
art.polygon([(82, 164), (73, 184), (91, 184)], fill=(8, 20, 30))
side.save(OUT / "bootstrapper-side.bmp", format="BMP")

header = Image.new("RGB", (150, 57))
hp = header.load()
for y in range(57):
    for x in range(150):
        t = x / 149
        hp[x, y] = (int(7 + 7 * t), int(19 + 13 * t), int(29 + 18 * t))
hd = ImageDraw.Draw(header)
hd.line((0, 56, 150, 56), fill=(43, 75, 98), width=1)
header.save(OUT / "bootstrapper-header.bmp", format="BMP")
print("CENTRAL ASTHEN app and bootstrapper artwork generated.")
