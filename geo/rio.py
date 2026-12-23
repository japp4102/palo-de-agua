"""Río Medellín, quebradas soterradas y bocas. Lo usa escena_datos.py; solo, escribe docs/geo/rio.bin y rio.json.

Uso: python geo/rio.py [carpeta_fuentes]. Lo deducido (ancho sin `width`, tramo canalizado, quebradas bajo manzanas)
está descrito en geo/README.md.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import minimum_filter1d, uniform_filter, uniform_filter1d
from scipy.spatial import cKDTree

REPO = Path(__file__).resolve().parents[1]
SALIDA = REPO / "docs" / "geo"
L0, L1, B0, B1 = -75.92, -75.20, 5.99, 6.62
KX, KZ = 110600.0, 111200.0
PASO = 15.0             # m entre secciones del río
CALDAS = 6.1134         # al sur de esta latitud el río va angosto (12 m, deducido); hasta 6.1327 se ensancha a 30
URBANO = (6.135, 6.345)  # latitudes entre las que el río va canalizado (deducido)
LIBRE_VIA = 7.0         # m del eje de cada vía del tren a ras hasta el agua: la orilla se corre (deducido)
ANCHO_MINIMO = 14.0     # m de agua que quedan como poco al correrla
BOCA_MINIMA = 30.0      # m de tramo tapado para ponerle boca de concreto
MANZANA_MINIMA = 100.0  # m seguidos bajo construcciones para deducir que la quebrada va tapada


def xz(g):
    return np.array([((p["lon"] - L0) * KX, (B1 - p["lat"]) * KZ) for p in g if p])


def leer(fuentes, nombre):
    return json.load(open(Path(fuentes) / "_fuentes-osm" / "agua" / f"{nombre}.json", encoding="utf8"))["elements"]


def largo(p):
    return float(np.hypot(*np.diff(p, axis=0).T).sum()) if len(p) > 1 else 0.0


def densificar(p, paso):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = np.linspace(0, s[-1], max(2, int(math.ceil(s[-1] / paso)) + 1))
    return np.c_[np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], t


def encadenar(tramos):
    """Une (puntos, dato) por sus extremos, respetando el sentido de OSM (aguas abajo)."""
    llave = lambda q: (round(q[0]), round(q[1]))
    ini = {llave(p[0]): i for i, (p, _) in enumerate(tramos)}
    fines = {llave(p[-1]) for p, _ in tramos}
    usados, cadenas = set(), []
    for arranque in sorted(range(len(tramos)), key=lambda i: llave(tramos[i][0][0]) in fines):
        cadena, i = [], arranque
        while i is not None and i not in usados:
            usados.add(i)
            cadena.append(tramos[i])
            i = ini.get(llave(tramos[i][0][-1]))
        if cadena:
            cadenas.append(cadena)
    return cadenas


def vias_a_ras(fuentes):
    """Ejes del tren sin puente en OpenStreetMap, cada 3 m, con su dirección."""
    P, D = [], []
    for e in json.load(open(Path(fuentes) / "_fuentes-osm" / "metro" / "vias.json", encoding="utf8"))["elements"]:
        t = e.get("tags", {})
        if t.get("railway") != "subway" or t.get("bridge", "no") != "no" or t.get("service"):
            continue
        p = xz(e["geometry"])
        if len(p) > 1 and largo(p) > 1:
            q, _ = densificar(p, 3.0)
            d = np.gradient(q, axis=0)
            P.append(q)
            D.append(d / np.maximum(np.hypot(*d.T), 1e-9)[:, None])
    P, D = np.concatenate(P), np.concatenate(D)
    return cKDTree(P), P, D


def correr_orillas(p, semi, via):
    """El tren va al lado del río, no encima: donde una vía a ras cae junto al eje, esa orilla se arrima hasta LIBRE_VIA."""
    arbol, P, D = via
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    n = np.c_[-d[:, 1], d[:, 0]]
    izq, der = -semi.copy(), semi.copy()                 # orillas, a lo largo de la normal
    for i, cerca in enumerate(arbol.query_ball_point(p, semi + 45)):
        if not cerca:
            continue
        r = P[cerca] - p[i]
        al, lado = r @ d[i], r @ n[i]
        sirve = (np.abs(al) < 12) & (np.abs(D[cerca] @ d[i]) > 0.77)     # paralelas; los cruces van por puente
        for signo in (1, -1):
            k = sirve & (lado * signo > -3)
            if k.any():
                borde = signo * float((lado[k] * signo).min() - LIBRE_VIA)
                if signo > 0:
                    der[i] = min(der[i], borde)
                else:
                    izq[i] = max(izq[i], borde)
    for _ in range(1):
        der = uniform_filter1d(minimum_filter1d(der, 5, mode="nearest"), 5, mode="nearest")
        izq = -uniform_filter1d(minimum_filter1d(-izq, 5, mode="nearest"), 5, mode="nearest")
    ancho = np.maximum(der - izq, np.minimum(ANCHO_MINIMO, 2 * semi))
    # Si no queda ancho, el río se desplaza hacia el lado contrario al de la vía.
    hacia_der = semi - der >= izq + semi
    medio = np.where(hacia_der, der - ancho / 2, izq + ancho / 2)
    return p + n * medio[:, None], ancho / 2


def construido(fuentes):
    """Fracción construida (ESA WorldCover, clase 50) en unos 250 m alrededor: función de (x, z) en metros."""
    base = Path(fuentes) / "_fuentes-worldcover"
    wc = np.asarray(Image.open(base / "recorte.png"))
    c = json.loads((base / "recorte.json").read_text(encoding="utf8"))["caja"]
    f = uniform_filter((wc == 50).astype(np.float32), 25)
    h, w = wc.shape

    def en(x, z):
        lon, lat = np.asarray(x) / KX + L0, B1 - np.asarray(z) / KZ
        i = np.clip(((lon - c["lon0"]) / (c["lon1"] - c["lon0"]) * w).astype(int), 0, w - 1)
        j = np.clip(((c["lat1"] - lat) / (c["lat1"] - c["lat0"]) * h).astype(int), 0, h - 1)
        return f[j, i]
    return en


def rio_medellin(fuentes):
    """Cadenas del río: (puntos cada 15 m, semiancho en m, canalizado)."""
    tramos = []
    for e in leer(fuentes, "rios"):
        t = e.get("tags", {})
        n = t.get("name", "")
        if ("Medell" not in n and "Aburr" not in n) or t.get("waterway") not in ("river", "canal"):
            continue
        p = xz(e["geometry"])
        if len(p) < 2:
            continue
        try:
            ancho = float(t.get("width", ""))
        except ValueError:
            ancho = 0.0
        tramos.append((p, (ancho, t.get("waterway") == "canal")))
    salida = []
    via = vias_a_ras(fuentes)
    for cadena in encadenar(tramos):
        ps, ws, cs = [], [], []
        for p, (ancho, canal) in cadena:
            q, _ = densificar(p, PASO)
            if ps:
                q = q[1:]
            lat = B1 - q[:, 1] / KZ
            sin = np.interp(lat, [CALDAS, 6.1327], [12.0, 30.0])
            ps.append(q)
            ws.append(np.where(ancho > 0, ancho, sin))
            cs.append(np.full(len(q), 1.0 if canal else 0.0))
        p, w, c = np.concatenate(ps), np.concatenate(ws), np.concatenate(cs)
        # Canalizado: etiqueta canal y, deducido, todo el paso urbano de La Estrella a Bello.
        lat = B1 - p[:, 1] / KZ
        hay = (c > 0) | ((lat > URBANO[0]) & (lat < URBANO[1]))
        p, semi = correr_orillas(p, uniform_filter1d(w, 9, mode="nearest") / 2, via)
        salida.append((p, semi, hay))
    return salida


def dentro_del_cauce(fuentes, x, z):
    """Verdadero para los puntos que caen dentro del cauce: Medellín con su ancho y Cauca con 120 m."""
    return cauce(fuentes)(x, z)


def cauce(fuentes):
    """Lo mismo para muchas consultas: arma los ejes una vez y devuelve la función de (x, z)."""
    ejes = [(p, w) for p, w, _ in rio_medellin(fuentes)]
    for e in leer(fuentes, "rios"):
        if "Cauca" in e.get("tags", {}).get("name", "") and not e["tags"].get("tunnel"):
            p = xz(e["geometry"])
            if len(p) > 1:
                q, _ = densificar(p, PASO)
                ejes.append((q, np.full(len(q), 60.0)))
    P = []
    W = []
    for p, w in ejes:                                  # cada metro y medio: la distancia al punto es la distancia al eje
        q, t = densificar(p, 1.5)
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        P.append(q)
        W.append(np.interp(t, s, w))
    W = np.concatenate(W)
    arbol = cKDTree(np.concatenate(P))

    def en(x, z):
        fuera = np.zeros(len(x), bool)
        d, i = arbol.query(np.c_[x, z], distance_upper_bound=80)
        ok = np.isfinite(d)
        fuera[ok] = d[ok] < W[i[ok]]
        return fuera
    return en


def casas():
    """Huellas ya publicadas: centro, semilargo, semiancho y giro."""
    T = np.dtype([("x", "<u2"), ("z", "<u2"), ("l", "<u2"), ("a", "<u2"), ("g", "u1"), ("h", "u1")])
    d = np.concatenate([np.fromfile(f, T) for f in sorted((SALIDA / "edificios").glob("*_*.bin"))])
    c = np.c_[d["x"] / 65535 * (L1 - L0) * KX, d["z"] / 65535 * (B1 - B0) * KZ]
    return c, d["l"] / 20, d["a"] / 20, d["g"] / 255 * math.pi


def bajo_casa(arbol, c, l, a, g, puntos):
    r = np.zeros(len(puntos), bool)
    for k, cerca in enumerate(arbol.query_ball_point(puntos, 40)):
        if cerca:
            v = puntos[k] - c[cerca]
            co, se = np.cos(g[cerca]), np.sin(g[cerca])
            r[k] = bool(((np.abs(v[:, 0] * co + v[:, 1] * se) < l[cerca]) & (np.abs(-v[:, 0] * se + v[:, 1] * co) < a[cerca])).any())
    return r


def quebradas(fuentes):
    """Devuelve (líneas a la vista, corridas con `tunnel`, corridas deducidas bajo manzanas), en metros."""
    tapada = lambda t: t.get("tunnel") not in (None, "no") or t.get("covered") not in (None, "no")
    vistas, tunel = [], []
    for e in leer(fuentes, "quebradas"):
        p = xz(e["geometry"])
        if len(p) > 1:
            (tunel if tapada(e.get("tags", {})) else vistas).append((p, None))
    corridas = [np.concatenate([p if i == 0 else p[1:] for i, (p, _) in enumerate(c)]) for c in encadenar(tunel)]
    c, l, a, g = casas()
    arbol = cKDTree(c)
    libres, deducidas = [], []
    for p, _ in vistas:
        q, t = densificar(p, 5.0)
        m = bajo_casa(arbol, c, l, a, g, q)
        i = np.flatnonzero(m)
        malo = np.zeros(len(q), bool)
        if len(i):
            for g_ in np.split(i, np.flatnonzero(np.diff(t[i]) > 60) + 1):   # las calles entre manzanas no la destapan
                a_, b_ = g_[0], g_[-1]
                if t[b_] - t[a_] >= MANZANA_MINIMA and m[a_:b_ + 1].mean() >= 0.4:
                    malo[a_:b_ + 1] = True
                    deducidas.append(q[a_:b_ + 1])
        if not malo.any():
            libres.append(p)
            continue
        for g_ in np.split(np.flatnonzero(~malo), np.flatnonzero(np.diff(np.flatnonzero(~malo)) > 1) + 1):
            if len(g_) > 1:
                libres.append(q[g_])
    return libres, corridas, deducidas


def bocas(corridas, marca):
    f = []
    for p in corridas:
        if largo(p) < BOCA_MINIMA:
            continue
        for a, b in ((p[0], p[1]), (p[-1], p[-2])):                # rumbo: hacia adentro del conducto
            f.append([round(float(a[0]), 1), round(float(a[1]), 1), round(math.atan2(b[1] - a[1], b[0] - a[0]), 2), marca])
    return f


def escribir(fuentes, tapadas=None):
    W, H = (L1 - L0) * KX, (B1 - B0) * KZ
    T = np.dtype([("x", "<u2"), ("z", "<u2"), ("s", "u1"), ("k", "u1")])
    filas, km, kmc = [], 0.0, 0.0
    for p, w, c in rio_medellin(fuentes):
        r = np.zeros(len(p), T)
        r["x"], r["z"] = np.round(p[:, 0] / W * 65535), np.round(p[:, 1] / H * 65535)
        r["s"] = np.round(w * 4)
        r["k"] = c * 2
        r["k"][0] |= 1
        filas.append(r)
        d = np.hypot(*np.diff(p, axis=0).T)
        km += d.sum() / 1000
        kmc += d[c[1:]].sum() / 1000
    (SALIDA / "rio.bin").write_bytes(np.concatenate(filas).tobytes())
    _, corridas, deducidas = tapadas or quebradas(fuentes)
    datos = {
        "nota": "Ancho sin dato, canalizado y quebradas bajo manzanas son deducidos.",
        "rio_km": round(float(km), 1), "canalizado_km": round(float(kmc), 1),
        "tunel_km": round(sum(map(largo, corridas)) / 1000, 1), "tunel_corridas": len(corridas),
        "deducidas_km": round(sum(map(largo, deducidas)) / 1000, 1), "deducidas_corridas": len(deducidas),
        "bocas": bocas(corridas, 0) + bocas(deducidas, 1),
    }
    (SALIDA / "rio.json").write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print({k: v for k, v in datos.items() if k != "bocas"}, "bocas", len(datos["bocas"]))


if __name__ == "__main__":
    escribir(Path(sys.argv[1]) if len(sys.argv) > 1 else REPO.parent)
