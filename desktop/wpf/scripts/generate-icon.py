from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / "assets"
root.mkdir(parents=True, exist_ok=True)
size = 256
image = Image.new("RGBA", (size, size), (8, 18, 29, 255))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((9, 9, 247, 247), radius=48, fill=(14, 34, 51, 255), outline=(49, 89, 119, 255), width=3)
draw.polygon([(61, 193), (113, 58), (144, 58), (92, 193)], fill=(71, 158, 211, 255))
draw.polygon([(130, 58), (198, 193), (164, 193), (112, 94)], fill=(236, 245, 251, 255))
draw.polygon([(91, 143), (171, 143), (185, 171), (79, 171)], fill=(71, 158, 211, 255))
image.save(root / "icon.png")
image.save(root / "icon.ico", format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
