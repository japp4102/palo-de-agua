"""Baja de ESA WorldCover 2021 v200 solo los bloques que tocan la escena y los guarda en _fuentes-worldcover/recorte.png
(una clase por punto, 10 m; norte arriba) con su recorte.json. Uso: python geo/worldcover.py [carpeta de fuentes]

La tesela completa pesa 59,7 MB: aquí se leen con peticiones Range la cabecera y los bloques necesarios, con tope de 15 MB.
Clases: 10 arboles, 20 arbustos, 30 pasto, 40 cultivos, 50 construido, 60 suelo, 80 agua, 90 humedal.
Licencia CC BY 4.0. (c) ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA
WorldCover consortium. https://doi.org/10.5281/zenodo.7254221"""
import json
import struct
import sys
import urllib.request
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N06W078_Map.tif"
CARPETA = (Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent.parent) / "_fuentes-worldcover"
L0, L1, B0, B1 = -75.92, -75.20, 6.00, 6.62
TOPE = 15 * 1024 * 1024
bajado = 0


def pedir(a, b):
    """Bytes de a hasta b, sin incluir b. Se detiene si el servidor no respeta el rango o si se pasa el tope."""
    global bajado
    if bajado + b - a > TOPE:
        raise SystemExit(f"tope de {TOPE} bytes: van {bajado} y faltan {b - a}")
    with urllib.request.urlopen(urllib.request.Request(URL, headers={"Range": f"bytes={a}-{b - 1}"}), timeout=40) as r:
        if r.status != 206:
            raise SystemExit(f"el servidor no respeto el rango: {r.status}")
        d = r.read()
    bajado += len(d)
    return d


def cabecera():
    """Etiquetas del primer directorio, el de resolucion completa. Lee TIFF y BigTIFF de bytes en orden II."""
    c = pedir(0, 65536)
    if c[:2] != b"II":
        raise SystemExit("se esperaba un TIFF en orden II")
    grande = struct.unpack_from("<H", c, 2)[0] == 43
    ifd = struct.unpack_from("<Q", c, 8)[0] if grande else struct.unpack_from("<I", c, 4)[0]
    n, base, largo, fmt = (struct.unpack_from("<Q", c, ifd)[0], ifd + 8, 20, "<HHQ") if grande else (struct.unpack_from("<H", c, ifd)[0], ifd + 2, 12, "<HHI")
    TAM = {1: "B", 2: "c", 3: "H", 4: "I", 12: "d", 16: "Q"}
    t = {}
    for i in range(n):
        p = base + i * largo
        tag, tipo, cuenta = struct.unpack_from(fmt, c, p)
        if tipo not in TAM:
            continue
        bytes_ = struct.calcsize(TAM[tipo]) * cuenta
        q = p + (12 if grande else 8)
        if bytes_ > (8 if grande else 4):
            q = struct.unpack_from("<Q" if grande else "<I", c, q)[0]
        d = c[q:q + bytes_] if q + bytes_ <= len(c) else pedir(q, q + bytes_)
        t[tag] = struct.unpack(f"<{cuenta}{TAM[tipo]}", d)
    return t


t = cabecera()
ancho, alto, bw, bh = t[256][0], t[257][0], t[322][0], t[323][0]
assert t[259][0] in (8, 32946), f"compresion {t[259]}"
predictor = t.get(317, (1,))[0]
paso_x, paso_y = t[33550][:2]
_, _, _, ox, oy, _ = t[33922][:6]
x0, x1 = int((L0 - ox) / paso_x), min(ancho, int((L1 - ox) / paso_x) + 1)
y0, y1 = int((oy - B1) / paso_y), min(alto, int((oy - B0) / paso_y))
cols = -(-ancho // bw)
bloques = [(i, j) for j in range(y0 // bh, (y1 - 1) // bh + 1) for i in range(x0 // bw, (x1 - 1) // bw + 1)]
total = sum(t[325][j * cols + i] for i, j in bloques)
print(f"tesela {ancho}x{alto}, bloques de {bw}x{bh}, {len(bloques)} bloques, {total} bytes por bajar")
if bajado + total > TOPE:
    raise SystemExit("no cabe en el tope")
(CARPETA / "bloques").mkdir(parents=True, exist_ok=True)
mapa = np.zeros((y1 - y0, x1 - x0), np.uint8)
for i, j in bloques:
    k = j * cols + i
    f = CARPETA / "bloques" / f"{j}-{i}.z"
    if not f.exists() or f.stat().st_size != t[325][k]:
        f.write_bytes(pedir(t[324][k], t[324][k] + t[325][k]))
    b = np.frombuffer(zlib.decompress(f.read_bytes()), np.uint8).reshape(bh, bw)
    if predictor == 2:
        b = np.cumsum(b, axis=1, dtype=np.uint8)
    a0, a1, c0, c1 = max(y0, j * bh), min(y1, (j + 1) * bh), max(x0, i * bw), min(x1, (i + 1) * bw)
    mapa[a0 - y0:a1 - y0, c0 - x0:c1 - x0] = b[a0 - j * bh:a1 - j * bh, c0 - i * bw:c1 - i * bw]
Image.fromarray(mapa).save(CARPETA / "recorte.png", optimize=True)
caja = {"lon0": ox + x0 * paso_x, "lon1": ox + x1 * paso_x, "lat1": oy - y0 * paso_y, "lat0": oy - y1 * paso_y}
(CARPETA / "recorte.json").write_text(json.dumps({"url": URL, "caja": caja, "bytes_de_bloques": total, "clases": {int(k): int(v) for k, v in zip(*np.unique(mapa, return_counts=True))}}, indent=1), encoding="utf8")
print("bajado", bajado, "bytes;", mapa.shape, caja, dict(zip(*np.unique(mapa, return_counts=True))))
