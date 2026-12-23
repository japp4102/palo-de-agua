"""Genera docs/geo/relieve.png, calles.png y edificios/ para la escena 3D.

Uso (desde cualquier carpeta):  python geo/escena_datos.py [carpeta_fuentes]
carpeta_fuentes es la que contiene _fuentes-osm y _fuentes-relieve (por defecto, la que contiene al repositorio).
Requiere numpy, Pillow y scipy. Deriva de _datos3d.py y _edificios3d.py del prototipo.
"""
import glob
import gzip
import json
import math
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, grey_opening, label, maximum, median_filter, uniform_filter
from scipy.spatial import cKDTree

import rio

REPO = Path(__file__).resolve().parents[1]
FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO.parent
SALIDA = REPO / "docs" / "geo"
L0, L1, B0, B1 = -75.92, -75.20, 5.99, 6.62          # caja: lon min, lon max, lat min, lat max
KX, KZ = 110600.0, 111200.0                          # metros por grado
CUADROS_EDI = 48                                     # los edificios van en cuadros de 1,6 km: hay mas por cuadro
CUADROS = 24                                         # 24 x 24 cuadros de unos 3 km
TX, TY = 1184, 1972                                  # primer cuadro terrarium z12 (columna, fila)


def limpiar(a):
    """La fuente es de superficie: en el fondo del valle quedan jorobas angostas que son edificios y copas. En la rejilla de
    38 m se quita lo que sobresale de una apertura de 650 m, solo donde hay construcción y si no pasa de 35 m (un cerro pasa
    y se deja entero). Junto al río canalizado el perfil se empareja para que las dos orillas queden parejas."""
    n = 2**12 * 256
    lon = (TX * 256 + np.arange(a.shape[1])) / n * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (TY * 256 + np.arange(a.shape[0])) / n))))
    x, z = np.meshgrid((lon - L0) * KX, (B1 - lat) * KZ)
    frac = uniform_filter(rio.construido(FUENTES)(x, z), 5)
    peso = gaussian_filter(np.clip((frac - 0.2) / 0.2, 0, 1) * (a < 1900), 2)
    sobra = a - grey_opening(a, size=17)
    marcas, cuantas = label(sobra > 12)
    alto = np.r_[0, maximum(sobra, marcas, np.arange(1, cuantas + 1))] > 35
    cerro = gaussian_filter(alto[marcas].astype(float), 1) > 0.05
    peso = np.where(cerro, 0, peso)
    # En ladera la apertura se comería los filos entre quebradas: donde el suelo abierto pasa de un 14 % no se toca.
    pend = np.hypot(*np.gradient(gaussian_filter(a - sobra, 4))) / 38.2
    peso = peso * np.clip((0.14 - pend) / 0.04, 0, 1)
    b = a - sobra * peso
    print(f"relieve limpio: {int((a - b > 3).sum())} puntos bajan más de 3 m, máximo {float((a - b).max()):.1f} m")
    # Orillas: hacia el perfil suavizado del propio eje, hasta 60 m entero y desvanecido a 150 m, sin mover más de 10 m.
    P, Z = [], []
    for p, _, c in rio.rio_medellin(FUENTES):
        lo, la = p[:, 0] / KX + L0, B1 - p[:, 1] / KZ
        i = np.clip((lo + 180) / 360 * n - TX * 256, 0, a.shape[1] - 1.001)
        j = np.clip((1 - np.arcsinh(np.tan(np.radians(la))) / math.pi) / 2 * n - TY * 256, 0, a.shape[0] - 1.001)
        h = b[j.astype(int), i.astype(int)]
        h = gaussian_filter1d(median_filter(h, 41, mode="nearest"), 15, mode="nearest")
        P.append(p[c])
        Z.append(h[c])
    P, Z = np.concatenate(P), np.concatenate(Z)
    d, k = cKDTree(P).query(np.c_[x.ravel(), z.ravel()], distance_upper_bound=150, workers=-1)
    s = np.flatnonzero(np.isfinite(d))
    w = np.clip((150 - d[s]) / 90, 0, 1)
    b.ravel()[s] += np.clip(Z[k[s]] - b.ravel()[s], -10, 10) * w
    return b


def relieve():
    """PNG 920x808: altura en metros = (R*256+G)/16. Se redondea a 0,25 m para que comprima mejor."""
    def cuadro(x, y):
        c = np.asarray(Image.open(FUENTES / "_fuentes-relieve" / f"{x}-{y}.png").convert("RGB"), dtype=np.float64)
        return c[..., 0] * 256 + c[..., 1] + c[..., 2] / 256 - 32768
    a = np.block([[cuadro(x, y) for x in range(TX, TX + 9)] for y in range(TY, TY + 8)])
    a = limpiar(a)
    n, W, H = 2**12 * 256, 920, 808
    lo, la = np.linspace(L0, L1, W), np.linspace(B1, B0, H)
    px = (lo + 180) / 360 * n - TX * 256
    py = (1 - np.arcsinh(np.tan(np.radians(la))) / math.pi) / 2 * n - TY * 256
    x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = (px - x0)[None], (py - y0)[:, None]
    g = lambda i, j: a[np.ix_(y0 + i, x0 + j)]
    h = (g(0, 0) * (1 - fx) + g(0, 1) * fx) * (1 - fy) + (g(1, 0) * (1 - fx) + g(1, 1) * fx) * fy
    # Picos falsos de la fuente: un punto que se separa mas de 85 m de sus vecinos toma la mediana de 7 x 7.
    m = median_filter(h, size=7)
    malos = np.abs(h - median_filter(h, size=5)) > 85
    h = np.where(malos, m, h)
    print(f"picos corregidos: {int(malos.sum())}")
    u = (np.round(h * 4) * 4).astype("u2")
    Image.fromarray(np.dstack([u >> 8, u & 255, np.zeros_like(u)]).astype("u1")).save(SALIDA / "relieve.png", optimize=True)
    shutil.copy(SALIDA / "relieve.png", REPO / "geo" / "relieve_base.png")   # el suelo antes de corredor.py
    d = np.asarray(Image.open(SALIDA / "relieve.png"), dtype=np.float64)
    err = np.abs((d[..., 0] * 256 + d[..., 1]) / 16 - h).max()
    print(f"relieve: {W}x{H}, {h.min():.1f} a {h.max():.1f} m, error maximo al decodificar {err:.3f} m")


def agua(S, Z):
    """Rios, quebradas con nombre, embalses y lagunas. El ancho de los rios sin contorno en OSM es aproximado."""
    # El agua se dibuja al triple y se reduce: asi las orillas no salen dentadas.
    E3 = 3
    im, rumbo = Image.new("L", (S * E3, Z * E3)), Image.new("L", (S, Z))
    d, r = ImageDraw.Draw(im), ImageDraw.Draw(rumbo)

    def corre(p, ancho):
        # OSM traza los rios aguas abajo: el orden de los puntos es el sentido de la corriente.
        p = [p[0]] + [b for a, b in zip(p, p[1:]) if a != b]
        for i in range(len(p) - 1):
            a, b = p[max(0, i - 1)], p[min(len(p) - 1, i + 2)]
            g = math.atan2(b[1] - a[1], b[0] - a[0]) % (2 * math.pi)
            r.line([p[i], p[i + 1]], fill=1 + round(g / (2 * math.pi) * 254), width=ancho)

    xy = lambda g: [((p["lon"] - L0) / (L1 - L0) * S, (B1 - p["lat"]) / (B1 - B0) * Z) for p in g if p]
    gr = lambda p: [(x * E3, y * E3) for x, y in p]
    leer = lambda n: json.load(open(FUENTES / "_fuentes-osm" / "agua" / f"{n}.json", encoding="utf8"))["elements"]
    # Las tapadas (tunnel o deducidas bajo manzanas) no llevan agua en la superficie.
    tapadas = rio.quebradas(FUENTES)
    for q in tapadas[0]:
        p = [(x / ((L1 - L0) * KX) * S, z / ((B1 - B0) * KZ) * Z) for x, z in q]
        d.line(gr(p), fill=150, width=E3)
        corre(p, 3)
    rio.escribir(FUENTES, tapadas)
    for e in leer("rios"):
        n = e["tags"].get("name", "")
        # Cauca unos 120 m, Medellin (Aburra) unos 40 m, los demas menos: aqui un punto son unos 30 m
        d.line(gr(xy(e["geometry"])), joint="curve", fill=255 if "Cauca" in n else 230 if "Medell" in n or "Aburr" in n or "Porce" in n else 170, width=E3 * (4 if "Cauca" in n else 2))
        corre(xy(e["geometry"]), 9 if "Cauca" in n else 5)
    for e in leer("cuerpos"):
        if e["type"] == "way":
            p = xy(e["geometry"])
            if len(p) > 3:
                d.polygon(gr(p), fill=255)
            continue
        # Relacion: se unen los tramos exteriores en anillos; las islas no se recortan.
        t = [xy(m["geometry"]) for m in e["members"] if m["type"] == "way" and m.get("role") != "inner" and m.get("geometry")]
        cerca = lambda a, b: abs(a[0] - b[0]) + abs(a[1] - b[1]) < 1e-3
        while t:
            a = t.pop()
            while not cerca(a[0], a[-1]):
                i = next((i for i, q in enumerate(t) if cerca(q[0], a[-1]) or cerca(q[-1], a[-1])), None)
                if i is None:
                    break
                q = t.pop(i)
                a += (q if cerca(q[0], a[-1]) else q[::-1])[1:]
            if len(a) > 3 and cerca(a[0], a[-1]):
                d.polygon(gr(a), fill=255)
    im = im.resize((S, Z), Image.BOX)
    # Donde el rio es ancho, el rumbo se toma del punto de cauce mas cercano (hasta 1 km). Un lago aislado queda en 0.
    a = np.array(rumbo)
    lejos, (i, j) = distance_transform_edt(a == 0, return_indices=True)
    a = np.where((lejos < 34) & (np.asarray(im) > 8), a[i, j], 0).astype("u1")
    return im, Image.fromarray(a)


def en_la_montana(e):
    """Un túnel largo va por dentro del cerro: no se pinta como calle encima (ni le quita los árboles a la ladera)."""
    if e["tags"].get("tunnel", "no") in ("no", "building_passage", "culvert"):
        return False
    g = [p for p in e["geometry"] if p]
    return sum(math.hypot((b["lon"] - a["lon"]) * KX, (b["lat"] - a["lat"]) * KZ) for a, b in zip(g, g[1:])) > 200


def calles():
    """Textura de dos canales. Rojo: 255 vias principales, 185 secundarias, 105 resto. Verde: agua. Azul: hacia donde corre (0 a 255 = una vuelta; 0 = sin rumbo). Norte arriba, misma caja."""
    S = 2680
    Z = round(S * (B1 - B0) * 111.2 / ((L1 - L0) * 110.6))
    im = Image.new("L", (S, Z))
    d = ImageDraw.Draw(im)
    m = []
    vistas = {}
    for a in ("calles.json", "occidente/calles-1.json", "occidente/calles-2.json"):
        for e in json.load(open(FUENTES / "_fuentes-osm" / a, encoding="utf8"))["elements"]:
            vistas[e["id"]] = e
    vistas = {i: e for i, e in vistas.items() if not en_la_montana(e)}
    for e in vistas.values():
        t = e["tags"]["highway"]
        k = 2 if t.split("_")[0] in ("motorway", "trunk", "primary") else 1 if t in ("secondary", "tertiary") else 0
        m.append((k, [((p["lon"] - L0) / (L1 - L0) * S, (B1 - p["lat"]) / (B1 - B0) * Z) for p in e["geometry"] if p]))
    for k, p in sorted(m, key=lambda z: z[0]):
        d.line(p, fill=(105, 185, 255)[k], width=(1, 2, 3)[k])
    Image.merge("RGB", (im, *agua(S, Z))).save(SALIDA / "calles.png", optimize=True)
    print(f"calles: {S}x{Z}, {len(m)} vias")
    vias(list(vistas.values()))


def vias(todas):
    """Tramos de calle de 10 bytes: x0, z0, x1, z1 (u16 sobre toda la caja), clase (0 local, 1 secundaria, 2 principal), 0."""
    W, H = (L1 - L0) * KX, (B1 - B0) * KZ
    f = []
    for e in todas:
        t = e["tags"]["highway"]
        if t in ("footway", "path", "steps", "cycleway", "proposed", "construction", "corridor"):
            continue
        k = 2 if t.split("_")[0] in ("motorway", "trunk", "primary") else 1 if t in ("secondary", "tertiary") else 0
        p = [((q["lon"] - L0) * KX, (B1 - q["lat"]) * KZ) for q in e["geometry"] if q]
        s = p[:1]
        for i in range(1, len(p) - 1):          # quita puntos que no cambian la forma (menos de 1 m)
            (ax, az), (bx, bz), (cx, cz) = s[-1], p[i], p[i + 1]
            lado = math.hypot(cx - ax, cz - az)
            if lado < 1e-6 or abs((cx - ax) * (az - bz) - (ax - bx) * (cz - az)) / lado > 1 or math.hypot(bx - ax, bz - az) > 400:
                s.append(p[i])
        s += p[-1:]
        f += [(*a, *b, k) for a, b in zip(s, s[1:]) if a != b and all(0 <= v[0] <= W and 0 <= v[1] <= H for v in (a, b))]
    F = np.array(f)
    q = np.zeros(len(F), dtype=[("p", "<u2", 4), ("k", "u1"), ("_", "u1")])
    q["p"] = np.round(F[:, :4] / [W, H, W, H] * 65535)
    q["k"] = F[:, 4]
    carpeta = SALIDA / "vias"
    shutil.rmtree(carpeta, ignore_errors=True)
    carpeta.mkdir(parents=True)
    c = np.minimum(np.minimum(q["p"][:, :2], q["p"][:, 2:]).astype(int) * CUADROS // 65535, CUADROS - 1)
    c2 = np.minimum(np.maximum(q["p"][:, :2], q["p"][:, 2:]).astype(int) * CUADROS // 65535, CUADROS - 1)
    claves = []
    for z in range(CUADROS):
        for x in range(CUADROS):
            i = (c[:, 0] <= x) & (c2[:, 0] >= x) & (c[:, 1] <= z) & (c2[:, 1] >= z)
            if i.any():
                (carpeta / f"{z}_{x}.bin").write_bytes(q[i].tobytes())
                claves.append(f"{z}_{x}")
    (carpeta / "indice.json").write_text(json.dumps({"nx": CUADROS, "nz": CUADROS, "cuadros": claves}, separators=(",", ":")), encoding="utf8")
    print(f"vias: {len(q)} tramos en {len(claves)} cuadros")
    # Nombres de las avenidas y calles principales, uno cada 700 m para que siempre haya alguno a la vista.
    nombres = {}
    for e in todas:
        t = e["tags"]["highway"].split("_")[0]
        if t not in ("motorway", "trunk", "primary", "secondary", "tertiary"):
            continue
        g = nombres.setdefault(e["tags"]["name"].strip(), [0 if t == "tertiary" else 1, []])
        g[0] = max(g[0], 0 if t == "tertiary" else 1)
        p = e["geometry"][len(e["geometry"]) // 2]
        if p and all(math.hypot((p["lon"] - o) * KX, (p["lat"] - a) * KZ) > 700 for a, o in g[1]):
            g[1].append((round(p["lat"], 5), round(p["lon"], 5)))
    lista = [[n, k, *(v for q2 in p for v in q2)] for n, (k, p) in sorted(nombres.items())]
    (carpeta / "nombres.json").write_text(json.dumps(lista, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"nombres: {len(lista)} vias, {sum(len(x) - 2 for x in lista) // 2} lugares")


def num(v):
    try:
        x = float(str(v).split(";")[0].split()[0].replace(",", "."))
        return x if math.isfinite(x) else None
    except (ValueError, IndexError):
        return None


def caja_de(p):
    """Caja orientada al lado mas largo: (x, z, largo, ancho, giro, area), o None si no es un edificio dibujable."""
    d = np.diff(p, axis=0)
    i = int(np.argmax((d**2).sum(1)))
    an = math.atan2(d[i][1], d[i][0]) % math.pi
    c, s = math.cos(an), math.sin(an)
    r = np.c_[p[:, 0] * c + p[:, 1] * s, -p[:, 0] * s + p[:, 1] * c]
    mi, ma = r.min(0), r.max(0)
    w, m = ma - mi, (mi + ma) / 2
    ar = abs((p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]).sum()) / 2
    if ar < 15 or w.max() > 900:
        return None
    k = math.sqrt(min(1, ar / max(1, w[0] * w[1])))
    return m[0] * c - m[1] * s, m[0] * s + m[1] * c, w[0] * k, w[1] * k, an, ar


def estimar(ar):
    return 3 * (2 if ar < 60 else 3 if ar < 150 else 4 if ar < 450 else 5 if ar < 1000 else 3)


def leer_microsoft(lineas):
    f = []
    for linea in lineas:
        e = json.loads(linea)
        p = np.array(e["geometry"]["coordinates"][0], dtype=float)
        if len(p) < 4:
            continue
        b = caja_de(np.c_[(p[:, 0] - L0) * KX, (B1 - p[:, 1]) * KZ])
        if not b or not (0 <= b[0] <= (L1 - L0) * KX and 0 <= b[1] <= (B1 - B0) * KZ):
            continue
        h = e["properties"].get("height")
        h = h if h and h > 0 else None
        f.append((*b[:5], min(h, 250) if h else estimar(b[5]), 1 if h else 0, b[5]))
    return f


def microsoft():
    lotes = []
    for a in sorted(glob.glob(str(FUENTES / "_fuentes-microsoft" / "*.csv.gz"))):
        with gzip.open(a, "rt", encoding="utf8") as x:
            t = x.readlines()
        lotes += [t[i:i + 20000] for i in range(0, len(t), 20000)]
    with ProcessPoolExecutor(8) as ex:
        return [b for r in ex.map(leer_microsoft, lotes) for b in r]


def leer_catastro(ruta):
    """Pagina del catastro: [pisos, (altura de piso), anillos]. Altura = pisos por altura de piso; sin pisos se estima."""
    f = []
    alto_directo = Path(ruta).parent.name == "la_estrella"          # alli el campo es ALTURA y casi siempre viene en 0
    for *dato, anillos in json.loads(gzip.decompress(Path(ruta).read_bytes())):
        if not anillos:                                              # filas sin forma
            continue
        p = np.array(max(anillos, key=len), dtype=float)
        if len(p) < 4:
            continue
        b = caja_de(np.c_[(p[:, 0] - L0) * KX, (B1 - p[:, 1]) * KZ])
        if not b or not (0 <= b[0] <= (L1 - L0) * KX and 0 <= b[1] <= (B1 - B0) * KZ):
            continue
        n = dato[0] or 0
        piso = min(4.5, max(2.3, dato[1])) if len(dato) > 1 and dato[1] else 2.8
        h = 0 if n <= 0 or n > 75 else n if alto_directo else n * piso
        if b[5] < 24 and n <= 1:                                     # cobertizos y patios techados
            continue
        f.append((*b[:5], min(h, 250) if h else estimar(b[5]), 1 if h else 0, b[5]))
    return f


def catastro():
    rutas = sorted(glob.glob(str(FUENTES / "_fuentes-catastro" / "*" / "*.json.gz")))
    if not rutas:
        return []
    with ProcessPoolExecutor(10) as ex:
        f = [b for r in ex.map(leer_catastro, rutas, chunksize=8) for b in r]
    unicos = {}                                                       # la misma huella repetida (varias unidades): queda la mas alta
    for b in f:
        k = (round(b[0]), round(b[1]), round(b[7] / 5))
        if k not in unicos or b[5] > unicos[k][5]:
            unicos[k] = b
    print(f"catastro: {len(f)}, sin repetir {len(unicos)}, con pisos {sum(b[6] for b in unicos.values())}")
    return list(unicos.values())


def libres(hay, nuevos):
    """Los edificios nuevos que no pisan uno que ya esta. Se comparan en una cuadricula de 2 m por cuadro."""
    if not hay or not nuevos:
        return nuevos
    ms, o = np.array(nuevos), np.array(hay)
    P, LADO = 2.0, 3000.0
    def esquinas(b, crece=0.0):
        c, s, l, a = np.cos(b[:, 4]), np.sin(b[:, 4]), b[:, 2] / 2 + crece, b[:, 3] / 2 + crece
        return np.stack([np.stack([b[:, 0] + i * l * c - j * a * s, b[:, 1] + i * l * s + j * a * c], 1) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1)
    eo, em = esquinas(o, 1.0), esquinas(ms, -0.2)
    centro = ms[:, None, :2]
    puntos = np.concatenate([centro, (em + centro) / 2, (em + np.roll(em, 1, 1)) / 2 * 0.8 + centro * 0.2], 1)      # 9 por edificio
    bo, bm = (o[:, :2] // LADO).astype(int), (ms[:, :2] // LADO).astype(int)
    libre = np.ones(len(ms), bool)
    M, n = 200.0, int((LADO + 400) / P)
    for bx, bz in {tuple(b) for b in bm}:
        i = np.nonzero((bm[:, 0] == bx) & (bm[:, 1] == bz))[0]
        k = np.nonzero((abs(bo[:, 0] - bx) < 2) & (abs(bo[:, 1] - bz) < 2))[0]
        im = Image.new("L", (n, n))
        d = ImageDraw.Draw(im)
        base = np.array([bx * LADO - M, bz * LADO - M])
        for q in (eo[k] - base) / P:
            d.polygon([tuple(v) for v in q], fill=1)
        m = np.asarray(im)
        q = np.clip(((puntos[i] - base) / P).astype(int), 0, n - 1)
        libre[i] = m[q[..., 1], q[..., 0]].sum(1) < 2
    return [tuple(v) for v in ms[libre]]


def sobre_riel(f):
    """Marca los edificios que pisan la via del metro o del tranvia (metro.json): son viaductos y estaciones vistos como techos."""
    from scipy.spatial import cKDTree
    ruta = SALIDA / "metro.json"
    if not ruta.exists():
        return np.zeros(len(f), bool)
    d = json.loads(ruta.read_text(encoding="utf8"))
    p = []
    for plano in d["trazos"][:6]:
        q = np.cumsum(np.array(plano).reshape(-1, 2), 0) / 1e5
        q = np.c_[(q[:, 1] - L0) * KX, (B1 - q[:, 0]) * KZ]
        for a, b in zip(q, q[1:]):
            p += [a + (b - a) * u for u in np.arange(0, 1, 4 / max(4, np.hypot(*(b - a))))]
    p = np.array(p)
    b = np.array(f)
    fuera = np.zeros(len(b), bool)
    for i, cerca in enumerate(cKDTree(p).query_ball_point(b[:, :2], np.hypot(b[:, 2], b[:, 3]) / 2 + 5)):
        if cerca:
            c, s, r = math.cos(b[i, 4]), math.sin(b[i, 4]), p[cerca] - b[i, :2]
            fuera[i] = bool(((abs(r[:, 0] * c + r[:, 1] * s) < b[i, 2] / 2 + 3) & (abs(-r[:, 0] * s + r[:, 1] * c) < b[i, 3] / 2 + 3)).any())
    return fuera


def de_estacion(f):
    """Marca las construcciones que son una estacion del Metro (lista de estaciones-modelo.json): la pagina ya dibuja la
    estacion. No traen identificador, asi que se reconocen por centro y medidas."""
    ruta = FUENTES / "_fuentes-metro" / "estaciones-modelo.json"
    lista = [c for e in json.loads(ruta.read_text(encoding="utf8"))["quitar"]["por_estacion"].values() for c in e["cajas"]]
    b = np.array([v[:4] for v in f])
    fuera = np.zeros(len(b), bool)
    for c in lista:                                  # el modelo mide desde -75.55, 6.25 (docs/escena/geo.js)
        x, z = c["x"] + (-75.55 - L0) * KX, c["z"] + (B1 - 6.25) * KZ
        fuera |= (np.hypot(b[:, 0] - x, b[:, 1] - z) < 2) & (abs(b[:, 2] - c["largo"]) < 0.3) & (abs(b[:, 3] - c["ancho"]) < 0.3)
    return fuera


def edificios():
    """Cajas de 10 bytes: x, z (u16 sobre toda la caja), largo, ancho (u16, dm), giro, altura (u8, m)."""
    vistos, f, fuera = set(), [], 0
    for a in sorted(glob.glob(str(FUENTES / "_fuentes-osm" / "edificios-*.json"))) + [str(FUENTES / "_fuentes-osm" / "occidente" / "edificios.json")]:
        for e in json.load(open(a, encoding="utf8"))["elements"]:
            g = e.get("geometry")
            if e["id"] in vistos or not g or len(g) < 4:
                continue
            vistos.add(e["id"])
            p = np.array([((q["lon"] - L0) * KX, (B1 - q["lat"]) * KZ) for q in g if q])
            d = np.diff(p, axis=0)
            i = int(np.argmax((d**2).sum(1)))
            an = math.atan2(d[i][1], d[i][0]) % math.pi
            c, s = math.cos(an), math.sin(an)
            r = np.c_[p[:, 0] * c + p[:, 1] * s, -p[:, 0] * s + p[:, 1] * c]
            mi, ma = r.min(0), r.max(0)
            w, m = ma - mi, (mi + ma) / 2
            ar = abs((p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]).sum()) / 2
            if ar < 15 or w.max() > 900:
                continue
            k = math.sqrt(min(1, ar / max(1, w[0] * w[1])))
            t = e.get("tags", {})
            h, n, real = num(t.get("height")), num(t.get("building:levels")), 1
            if not h:
                h = n * 3 if n else None
            if not h:
                real, h = 0, 3 * (2 if ar < 60 else 3 if ar < 150 else 4 if ar < 450 else 5 if ar < 1000 else 3)
            x, z = m[0] * c - m[1] * s, m[0] * s + m[1] * c
            if not (0 <= x <= (L1 - L0) * KX and 0 <= z <= (B1 - B0) * KZ):
                fuera += 1
                continue
            f.append((x, z, w[0] * k, w[1] * k, an, min(h, 250), real, ar))
    # Manda el catastro (forma y pisos oficiales); despues OpenStreetMap y, donde no hay nada, Microsoft.
    todo = catastro()
    n0 = len(todo)
    todo += libres(todo, f)
    n1 = len(todo)
    todo += libres(todo, microsoft())
    f = todo
    print(f"catastro {n0}, osm {n1 - n0}, microsoft {len(f) - n1}, en total {len(f)}")
    riel = sobre_riel(f)
    f = [v for v, r in zip(f, riel) if not r]
    estacion = de_estacion(f)
    f = [v for v, r in zip(f, estacion) if not r]
    print(f"estaciones del metro dibujadas como construccion: {int(estacion.sum())} quitadas")
    cauce = rio.dentro_del_cauce(FUENTES, [v[0] for v in f], [v[1] for v in f])
    f = [v for v, r in zip(f, cauce) if not r]
    print(f"dentro del cauce: {int(cauce.sum())} quitados")
    print(f"sobre la via del metro: {int(riel.sum())} quitados")
    f.sort(key=lambda v: -v[7] * v[5])
    F = np.array(f)
    q = np.zeros(len(F), dtype=[("x", "<u2"), ("z", "<u2"), ("l", "<u2"), ("a", "<u2"), ("g", "u1"), ("h", "u1")])
    q["x"] = F[:, 0] / ((L1 - L0) * KX) * 65535
    q["z"] = F[:, 1] / ((B1 - B0) * KZ) * 65535
    q["l"] = np.clip(F[:, 2] * 10, 1, 65535)
    q["a"] = np.clip(F[:, 3] * 10, 1, 65535)
    q["g"] = F[:, 4] / math.pi * 255
    q["h"] = np.clip(F[:, 5], 3, 255)
    cx = np.minimum(q["x"].astype(int) * CUADROS_EDI // 65535, CUADROS_EDI - 1)
    cz = np.minimum(q["z"].astype(int) * CUADROS_EDI // 65535, CUADROS_EDI - 1)
    carpeta = SALIDA / "edificios"
    shutil.rmtree(carpeta, ignore_errors=True)
    carpeta.mkdir(parents=True)
    cuadros = {}
    for z in range(CUADROS_EDI):
        for x in range(CUADROS_EDI):
            idx = np.nonzero((cx == x) & (cz == z))[0]          # conserva el orden area x altura
            if not len(idx):
                continue
            (carpeta / f"{z}_{x}.bin").write_bytes(q[idx].tobytes())
            cuadros[f"{z}_{x}"] = {"n": len(idx), "reales": int(F[idx, 6].sum())}
    indice = {
        "version": 1, "caja": {"lon0": L0, "lon1": L1, "lat0": B0, "lat1": B1}, "nx": CUADROS_EDI, "nz": CUADROS_EDI,
        "bytes": 10, "campos": "x u16, z u16, largo u16 dm, ancho u16 dm, giro u8 (0-255 = 0-180 grados), altura u8 m",
        "nombre": "z_x.bin; z cuenta desde el norte y x desde el oeste",
        "reales": "cuantos del cuadro tienen altura segun pisos del catastro u OpenStreetMap; el resto es estimada",
        "total": len(q), "con_dato": int(F[:, 6].sum()), "fuente": "Catastro de Medellín, Envigado, Itagüí, Sabaneta, La Estrella, Caldas, Girardota y Barbosa (CC BY 4.0); © OpenStreetMap contributors (ODbL); Microsoft Building Footprints (ODbL)", "cuadros": cuadros,
    }
    (carpeta / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    leidos = sum(p.stat().st_size for p in carpeta.glob("*.bin")) // 10
    assert leidos == len(q) == sum(c["n"] for c in cuadros.values())
    assert sum(c["reales"] for c in cuadros.values()) == indice["con_dato"]
    print(f"edificios: {len(q)} en {len(cuadros)} cuadros, {indice['con_dato']} con dato de altura, {fuera} fuera de la caja")


if __name__ == "__main__":
    SALIDA.mkdir(parents=True, exist_ok=True)
    edificios()   # va primero: calles() los lee para saber qué quebradas van tapadas
    relieve()
    calles()   # tambien escribe vias/
