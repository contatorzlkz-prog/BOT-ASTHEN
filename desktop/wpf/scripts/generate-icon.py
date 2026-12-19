from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1] / "assets"
root.mkdir(parents=True, exist_ok=True)
size = 256
image = Image.new("RGBA", (size, size), (12, 12, 12, 255))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((8, 8, 248, 248), radius=48, fill=(18, 18, 18, 255), outline=(255, 196, 0, 255), width=7)
draw.ellipse((48, 48, 208, 208), fill=(255, 196, 0, 255))
draw.ellipse((76, 76, 180, 180), fill=(18, 18, 18, 255))
try:
    font = ImageFont.truetype("arialbd.ttf", 104)
except OSError:
    font = ImageFont.load_default()
box = draw.textbbox((0, 0), "C", font=font)
draw.text(((size - (box[2] - box[0])) / 2, (size - (box[3] - box[1])) / 2 - box[1]), "C", font=font, fill=(255, 196, 0, 255))
image.save(root / "icon.png")
image.save(root / "icon.ico", format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
