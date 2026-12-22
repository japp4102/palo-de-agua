"""Genera docs/geo/relieve_ligero.png a partir de docs/geo/relieve.png: el mismo relieve con menos puntos y en pasos de 4 m.
La escena lo usa para la primera imagen y lo cambia por el completo cuando llega. Uso: python geo/relieve_ligero.py"""
from pathlib import Path
import numpy as np
from PIL import Image

GEO = Path(__file__).resolve().parent.parent / "docs" / "geo"
d = np.asarray(Image.open(GEO / "relieve.png").convert("RGB"), dtype=np.float32)
h = Image.fromarray((d[..., 0] * 256 + d[..., 1]) / 16)
x = np.asarray(h.resize((264, 255), Image.Resampling.BOX))
u = (np.round(x / 4) * 64).astype("u2")
Image.fromarray(np.dstack([u >> 8, u & 255, np.zeros_like(u)]).astype("u1")).save(GEO / "relieve_ligero.png", optimize=True)

# Calles y agua con la mitad de los puntos y 16 tonos. El azul guarda el rumbo de la corriente: ese no se promedia.
c = Image.open(GEO / "calles.png").convert("RGB")
t = (c.width // 2, c.height // 2)
r, g, b = (np.asarray(k.resize(t, m)) for k, m in zip(c.split(), (Image.Resampling.BOX, Image.Resampling.BOX, Image.Resampling.NEAREST)))
g = g // 16 * 17
Image.fromarray(np.dstack([r // 16 * 17, g, np.where(g > 0, b, 0)]).astype("u1")).save(GEO / "calles_ligera.png", optimize=True)
print("calles_ligera:", t, (GEO / "calles_ligera.png").stat().st_size, "bytes")
print("relieve_ligero:", x.shape, (GEO / "relieve_ligero.png").stat().st_size, "bytes")
