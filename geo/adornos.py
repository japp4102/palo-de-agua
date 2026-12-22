"""Genera docs/geo/verde.png (zonas verdes de OpenStreetMap, para poner arboles) y docs/geo/texturas.jpg (teja, ladrillo,
asfalto y pasto de Poly Haven, CC0, en una tira de cuatro cuadros). Uso: python geo/adornos.py [carpeta de fuentes]"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

from escena_datos import B0, B1, L0, L1

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ.parent
SALIDA = RAIZ / "docs" / "geo"

tira = Image.new("RGB", (512, 2048))
for i, k in enumerate(["clay_roof_tiles_02", "red_brick_03", "asphalt_02", "leafy_grass"]):
    im = Image.open(FUENTES / "_fuentes-texturas" / f"{k}.jpg").convert("RGB")
    tira.paste(im.resize((512, 512), Image.LANCZOS), (0, 512 * i))
tira.save(SALIDA / "texturas.jpg", quality=72, optimize=True, progressive=True)

ancho = 1340
alto = round(ancho * (B1 - B0) * 111.2 / ((L1 - L0) * 110.6))
mapa = Image.new("L", (ancho, alto))
d = ImageDraw.Draw(mapa)


def valor(e):
    """Canchas y estadios 0 (sin arboles), parques 130, bosques 255."""
    ocio = e["tags"].get("leisure")
    return 0 if ocio in ("pitch", "stadium") else 130 if ocio else 255


todos = json.loads((FUENTES / "_fuentes-osm" / "metro" / "verdes.json").read_text(encoding="utf8"))["elements"]
for e in sorted(todos, key=lambda x: -valor(x)):
    p = [((q["lon"] - L0) / (L1 - L0) * ancho, (B1 - q["lat"]) / (B1 - B0) * alto) for q in e.get("geometry", []) if q]
    if len(p) > 2:
        d.polygon(p, fill=valor(e))
mapa.save(SALIDA / "verde.png", optimize=True)
