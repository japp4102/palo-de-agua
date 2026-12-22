"""Genera docs/geo/verde.png y verde_valle.png (donde hay arboles y pasto), canchas.bin y texturas.jpg (teja, ladrillo,
asfalto y pasto de Poly Haven, CC0, en una tira de cuatro cuadros). Uso: python geo/adornos.py [carpeta de fuentes]

El verde sale de ESA WorldCover 2021 v200 (python geo/worldcover.py baja el recorte) y se completa con las zonas verdes de
OpenStreetMap. Cada punto guarda uno de cuatro grados, en orden, para que al promediar vecinos el borde quede bien:
0 nada (construido, agua, suelo), 85 pasto o arbusto, 170 arboles sueltos o urbanos, 255 bosque cerrado."""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, median_filter

from escena_datos import B0, B1, KX, KZ, L0, L1

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ.parent
SALIDA = RAIZ / "docs" / "geo"
VALLE = (-75.68, -75.49, 6.07, 6.37)  # donde el mapa va con mas detalle; igual que CAJA_VALLE en docs/escena/arboles.js

tira = Image.new("RGB", (512, 2048))
for i, k in enumerate(["clay_roof_tiles_02", "red_brick_03", "asphalt_02", "leafy_grass"]):
    im = Image.open(FUENTES / "_fuentes-texturas" / f"{k}.jpg").convert("RGB")
    tira.paste(im.resize((512, 512), Image.LANCZOS), (0, 512 * i))
tira.save(SALIDA / "texturas.jpg", quality=72, optimize=True, progressive=True)

wc = np.asarray(Image.open(FUENTES / "_fuentes-worldcover" / "recorte.png"))
CAJA = json.loads((FUENTES / "_fuentes-worldcover" / "recorte.json").read_text(encoding="utf8"))["caja"]
OSM = json.loads((FUENTES / "_fuentes-osm" / "metro" / "verdes.json").read_text(encoding="utf8"))["elements"]
anillo = lambda e: [(q["lon"], q["lat"]) for q in e.get("geometry", []) if q]


def fraccion(clases, lon0, lon1, lat0, lat1, ancho, alto):
    """Parte de cada punto cubierta por esas clases, ubicada por coordenadas. NaN donde el recorte no llega (al sur de 6,00)."""
    h, w = wc.shape
    x = np.rint((np.linspace(lon0, lon1, ancho + 1) - CAJA["lon0"]) / (CAJA["lon1"] - CAJA["lon0"]) * w).astype(int).clip(0, w)
    y = np.rint((CAJA["lat1"] - np.linspace(lat1, lat0, alto + 1)) / (CAJA["lat1"] - CAJA["lat0"]) * h).astype(int).clip(0, h)
    area = np.outer(np.diff(y), np.diff(x)).astype(float)
    r = np.isin(wc[y[0]:y[-1], x[0]:x[-1]], clases).astype(np.float32)
    # reduceat no acepta el limite final: las filas vacias (sin recorte) se rellenan despues con area 0.
    suma = np.add.reduceat(r, np.minimum(y[:-1] - y[0], r.shape[0] - 1), axis=0)
    suma = np.add.reduceat(suma, np.minimum(x[:-1] - x[0], r.shape[1] - 1), axis=1)
    return np.divide(suma, area, out=np.full(area.shape, np.nan), where=area > 0)


def poligonos(cuales, lon0, lon1, lat0, lat1, ancho, alto):
    im = Image.new("L", (ancho, alto))
    d = ImageDraw.Draw(im)
    for e in OSM:
        p = [((x - lon0) / (lon1 - lon0) * ancho, (lat1 - y) / (lat1 - lat0) * alto) for x, y in anillo(e)]
        if len(p) > 2 and cuales(e["tags"]):
            d.polygon(p, fill=1)
    return np.asarray(im).astype(bool)


def verde(nombre, caja, metros, suaviza):
    """caja: lon0, lon1, lat0, lat1. metros: lado de cada punto."""
    lon0, lon1, lat0, lat1 = caja
    medidas = (*caja, round((lon1 - lon0) * KX / metros), round((lat1 - lat0) * KZ / metros))
    arbol, pasto = (fraccion(c, *medidas) for c in ([10], [20, 30, 40, 90]))
    bosque = poligonos(lambda t: t.get("natural") in ("wood", "tree_group") or t.get("landuse") == "forest", *medidas)
    parque = poligonos(lambda t: t.get("leisure") in ("park", "nature_reserve") or t.get("landuse") in ("recreation_ground", "village_green"), *medidas)
    cancha = poligonos(lambda t: t.get("leisure") in ("pitch", "stadium"), *medidas)
    sin = np.isnan(arbol)
    arbol, pasto = np.where(sin, bosque * 0.8, arbol), np.where(sin, 0.6, pasto)
    a, p = gaussian_filter(arbol, suaviza), gaussian_filter(pasto, suaviza)
    c = np.where(a > 0.62, 3, np.where(a > 0.22, 2, np.where(a + p > 0.45, 1, 0)))
    # OpenStreetMap completa: donde marca bosque o parque hay al menos arboles sueltos, aunque el satelite vea un claro.
    c = np.where((bosque & (a > 0.08)) | (parque & (a > 0.12)), np.maximum(c, 2), np.where(bosque | parque, np.maximum(c, 1), c))
    c = median_filter(c, 3) if metros > 40 else c
    c = np.where(cancha, 0, c).astype(np.uint8)
    im = Image.frombytes("P", c.shape[::-1], c.tobytes())
    im.putpalette([v for k in range(4) for v in (k * 85,) * 3])
    im.save(SALIDA / nombre, optimize=True, bits=2)
    print(nombre, c.shape, (SALIDA / nombre).stat().st_size, "bytes;", "nada, pasto, sueltos, bosque:", np.round(np.bincount(c.ravel(), minlength=4) / c.size * 100, 1))


# Franjas de pista de los dos aeropuertos, que no vienen en lo bajado de OpenStreetMap. Se trazaron a ojo sobre el recorte de
# WorldCover: (lon, lat) de los dos extremos y ancho en metros.
PISTAS = [((-75.58833, 6.23133), (-75.59211, 6.20883), 230), ((-75.42395, 6.18075), (-75.42380, 6.14775), 360)]


def canchas():
    """Canchas, estadios y pistas de aterrizaje como rectangulos de 10 bytes, el mismo registro de los edificios: ahi no nace ningun arbol."""
    f = []
    W, H = (L1 - L0) * KX, (B1 - B0) * KZ
    for e in OSM:
        if e["tags"].get("leisure") not in ("pitch", "stadium"):
            continue
        p = np.array([((x - L0) * KX, (B1 - y) * KZ) for x, y in anillo(e)])
        if len(p) < 4 or p.min() < 0 or (p.max(0) > (W, H)).any():
            continue
        mejor = None
        for a, b in zip(p, p[1:]):  # rectangulo mas pequeno apoyado en alguno de sus lados
            g = math.atan2(b[1] - a[1], b[0] - a[0]) % math.pi
            r = p @ np.array([[math.cos(g), -math.sin(g)], [math.sin(g), math.cos(g)]])
            lo, hi = r.min(0), r.max(0)
            t = hi - lo
            if mejor is None or t.prod() < mejor[0]:
                m = (lo + hi) / 2
                mejor = (t.prod(), m[0] * math.cos(g) - m[1] * math.sin(g), m[0] * math.sin(g) + m[1] * math.cos(g), *t, g)
        _, x, z, l, a, g = mejor
        f.append((round(x / W * 65535), round(z / H * 65535), min(65535, round(l * 10)), min(65535, round(a * 10)), round(g / math.pi * 255), 0))
    for (xa, ya), (xb, yb), ancho in PISTAS:
        a, b = np.array([(xa - L0) * KX, (B1 - ya) * KZ]), np.array([(xb - L0) * KX, (B1 - yb) * KZ])
        m, d = (a + b) / 2, b - a
        # Medidas en decimetros, como las demas; el registro no pasa de 6,5 km.
        f.append((round(m[0] / W * 65535), round(m[1] / H * 65535), round(math.hypot(*d) * 10), round(ancho * 10), round((math.atan2(d[1], d[0]) % math.pi) / math.pi * 255), 0))
    r = np.zeros(len(f), dtype=[("p", "<u2", 4), ("g", "u1", 2)])
    r["p"], r["g"] = [q[:4] for q in f], [q[4:] for q in f]
    (SALIDA / "canchas.bin").write_bytes(r.tobytes())
    print("canchas:", len(f), r.nbytes, "bytes")


verde("verde.png", (L0, L1, B0, B1), 74, 0.7)
verde("verde_valle.png", VALLE, 18.5, 0.45)
canchas()
