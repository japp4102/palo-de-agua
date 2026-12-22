"""docs/geo/vias3d/lejos.png: rojo las troncales y primarias, verde los túneles. Toda la caja.

Sale de los .bin de la misma carpeta (vias3d.py lo llama al terminar). La escena lo usa para ver las vías principales
desde lejos y para borrar la calle que calles.png pinta encima de los túneles.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

CARPETA = Path(__file__).resolve().parents[1] / "docs" / "geo" / "vias3d"
ANCHO_M, ALTO_M = 0.72 * 110600.0, 0.63 * 111200.0
W = 2048
H = round(W * ALTO_M / ANCHO_M)
SOBRE = 2   # se dibuja al doble y se reduce: borde suave


def principal():
    indice = json.loads((CARPETA / "indice.json").read_text(encoding="utf-8"))
    cx, cz, m = ANCHO_M / indice["nx"], ALTO_M / indice["nz"], indice["margen"]
    esc = W * SOBRE / ANCHO_M
    vias, tuneles = Image.new("L", (W * SOBRE, H * SOBRE)), Image.new("L", (W * SOBRE, H * SOBRE))
    dv, dt = ImageDraw.Draw(vias), ImageDraw.Draw(tuneles)
    tipo = np.dtype([("x", "<u2"), ("z", "<u2"), ("y", "<u2"), ("w", "u1"), ("i", "i1"), ("d", "i1"), ("f", "u1"), ("t", "u1", 4)])
    for clave in indice["cuadros"]:
        fila, col = map(int, clave.split("_"))
        p = np.frombuffer((CARPETA / f"{clave}.bin").read_bytes(), dtype=tipo)
        x = (p["x"] / 65535 * (cx + 2 * m) - m + col * cx) * esc
        z = (p["z"] / 65535 * (cz + 2 * m) - m + fila * cz) * esc
        for k in range(len(p) - 1):
            if p["f"][k + 1] & 1:          # el siguiente empieza otra tira
                continue
            tramo = [(float(x[k]), float(z[k])), (float(x[k + 1]), float(z[k + 1]))]
            clase = int(p["f"][k]) >> 5
            if p["f"][k] & 4:
                dt.line(tramo, fill=255, width=5 * SOBRE)
            elif clase <= 2:
                dv.line(tramo, fill=255 if clase == 0 else 190, width=round((1.5 if clase == 0 else 1.0) * SOBRE))
    canales = [c.resize((W, H), Image.LANCZOS) for c in (vias, tuneles)]
    Image.merge("RGB", (*canales, Image.new("L", (W, H)))).save(CARPETA / "lejos.png", optimize=True)
    print(f"lejos.png {W}x{H}: {(CARPETA / 'lejos.png').stat().st_size} bytes")


if __name__ == "__main__":
    principal()
