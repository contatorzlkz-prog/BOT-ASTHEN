from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / "src-tauri" / "icons"
root.mkdir(parents=True, exist_ok=True)
size = 256
image = Image.new("RGBA", (size, size), (17, 23, 34, 255))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((13, 13, 243, 243), radius=55, fill=(24, 31, 45, 255))
draw.rounded_rectangle((22, 22, 234, 234), radius=47, outline=(78, 86, 106, 255), width=2)
# Monograma geométrico: A construído com três planos simples, sem brilho.
draw.polygon([(72, 187), (124, 63), (155, 63), (103, 187)], fill=(43, 126, 183, 255))
draw.polygon([(128, 63), (183, 187), (151, 187), (111, 94)], fill=(229, 231, 238, 255))
draw.polygon([(104, 142), (166, 142), (178, 169), (93, 169)], fill=(43, 126, 183, 255))
draw.rounded_rectangle((62, 198, 194, 207), radius=4, fill=(129, 140, 160, 255))
image.save(root / "icon.png")
image.save(root / "icon.ico", format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
