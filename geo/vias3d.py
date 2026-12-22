"""Genera docs/geo/vias3d/: vías con rasante, peralte, ancho, taludes, puentes y túneles.

Uso:  python geo/vias3d.py [carpeta_fuentes] [--graficas carpeta]
Requiere numpy, scipy y Pillow (matplotlib para las gráficas). El formato está en geo/README.md.

Ninguna altura es dato oficial: la rasante sale de suavizar el relieve (Terrain Tiles, unos 38 m por punto) y
el peralte sale del radio de la curva y de una velocidad supuesta por tipo de vía.
"""
import json
import math
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import sparse
from scipy.ndimage import median_filter
from scipy.sparse.linalg import splu

REPO = Path(__file__).resolve().parents[1]
SALIDA = REPO / "docs" / "geo" / "vias3d"
L0, L1, B0, B1 = -75.92, -75.20, 5.99, 6.62          # la misma caja de escena_datos.py
KX, KZ = 110600.0, 111200.0
ANCHO_M, ALTO_M = (L1 - L0) * KX, (B1 - B0) * KZ
NC = 24                                              # 24 x 24 cuadros, como vias/
MARGEN = 250.0                                       # un tramo puede salirse esto de su cuadro
TX, TY = 1184, 1972

# clase: (código, velocidad km/h, pendiente máxima, peso del relieve, rigidez, ancho por carril, carriles, berma)
CLASES = {
    "trunk":        (0, 70, .08, 3.0, 4000, 3.65, 2, 1.8),
    "trunk_link":   (1, 40, .10, 1.5, 400, 3.65, 1, 1.0),
    "primary":      (2, 50, .10, 2.0, 1200, 3.5, 2, 0.0),
    "secondary":    (3, 40, .12, 1.5, 350, 3.4, 2, 0.0),
    "tertiary":     (4, 30, .16, 1.0, 80, 3.2, 2, 0.0),
    "unclassified": (5, 30, .20, 1.0, 25, 3.0, 2, 0.0),
    "residential":  (5, 30, .22, 1.0, 25, 3.0, 2, 0.0),
    "service":      (5, 20, .18, 1.0, 30, 3.0, 1, 0.0),
}
for _a, _b in (("primary_link", "primary"), ("secondary_link", "secondary"), ("tertiary_link", "tertiary"),
               ("living_street", "residential"), ("busway", "secondary"), ("road", "unclassified")):
    CLASES[_a] = CLASES[_b]
SIEMPRE = {"trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link"}
# Pendiente lateral (terreno a 40 m a cada lado del eje) desde la que una vía menor cuenta como de montaña.
UMBRAL = {"tertiary": .12, "unclassified": .18, "residential": .28}
LARGO_PUENTE = 20.0                                  # un puente de vía menor entra desde este largo
PASO = 10.0
DESVIO = 4.5                                         # el redondeo no mueve un punto más de esto
GALIBO = 6.0
CURVA_DURA = 5.0
TOPE_DURO = 5.0                                      # la pendiente máxima pesa más que los demás límites
PERALTE_MAX = .08
BOMBEO = .02
TALUD_CORTE, TALUD_LLENO, TALUD_TOPE = 1.0, 1.5, 24.0   # horizontal por vertical, y alcance máximo en metros
BYTES = 14
PRIMERO, PUENTE, TUNEL, PILA, UNVIA = 1, 2, 4, 8, 16     # la clase va en los 3 bits altos


# ---------------------------------------------------------------- relieve
def relieve_fino(fuentes):
    def cuadro(x, y):
        c = np.asarray(Image.open(fuentes / "_fuentes-relieve" / f"{x}-{y}.png").convert("RGB"), dtype=np.float64)
        return c[..., 0] * 256 + c[..., 1] + c[..., 2] / 256 - 32768
    a = np.block([[cuadro(x, y) for x in range(TX, TX + 9)] for y in range(TY, TY + 8)])
    m = median_filter(a, size=5)
    a = np.where(np.abs(a - m) > 85, median_filter(a, size=13), a)   # los mismos picos falsos que corrige escena_datos
    n = 2 ** 12 * 256

    def altura(x, z):
        x, z = np.clip(x, 0, ANCHO_M), np.clip(z, 0, ALTO_M)   # fuera de la caja la escena repite el borde
        lon, lat = L0 + x / KX, B1 - z / KZ
        px = np.clip((lon + 180) / 360 * n - TX * 256, 0, a.shape[1] - 1.001)
        py = np.clip((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - TY * 256, 0, a.shape[0] - 1.001)
        return bilineal(a, px, py)
    return altura


def bilineal(a, px, py):
    i, j = px.astype(int), py.astype(int)
    f, g = px - i, py - j
    return (a[j, i] * (1 - f) + a[j, i + 1] * f) * (1 - g) + (a[j + 1, i] * (1 - f) + a[j + 1, i + 1] * f) * g


def relieve_dibujado():
    """El suelo tal como lo dibuja la escena en calidad alta: los triángulos de relieve.png (relieve.js, enMalla)."""
    d = np.asarray(Image.open(REPO / "docs" / "geo" / "relieve.png").convert("RGB"), dtype=np.float64)
    h = (d[..., 0] * 256 + d[..., 1]) / 16
    alto, ancho = h.shape

    def altura(x, z):
        fx = np.clip(x / ANCHO_M, 0, 1) * (ancho - 1)
        fz = np.clip(z / ALTO_M, 0, 1) * (alto - 1)
        i = np.minimum(fx.astype(int), ancho - 2)
        j = np.minimum(fz.astype(int), alto - 2)
        u, v = fx - i, fz - j
        a, b, c, e = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
        return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), e + (1 - u) * (c - e) + (1 - v) * (b - e))
    return altura


# ---------------------------------------------------------------- red
def leer(fuentes):
    vias, sin = {}, Counter()
    for a in ("calles.json", "occidente/calles-1.json", "occidente/calles-2.json",
              "puentes/troncales.json", "puentes/puentes.json", "puentes/tuneles.json"):
        for e in json.load(open(fuentes / "_fuentes-osm" / a, encoding="utf8"))["elements"]:
            if e.get("type") == "way" and len(e.get("nodes", [])) == len(e.get("geometry", [])) > 1:
                vias[e["id"]] = e
            else:
                sin[a] += 1
    print("elementos descartados al leer (no son vías o no traen nodos):", dict(sin))
    return vias


def atributos(e):
    t = e.get("tags", {})
    hw = t.get("highway")
    puente = t.get("bridge", "no") != "no"
    tunel = t.get("tunnel", "no") not in ("no", "building_passage", "culvert")
    try:
        capa = int(float(t.get("layer", "")))
    except ValueError:
        capa = 1 if puente else -1 if tunel else 0
    sentido = t.get("oneway", "yes" if hw == "motorway" or t.get("junction") == "roundabout" else "no")
    k = CLASES[hw]
    try:
        carriles = max(1, min(8, int(float(t.get("lanes", "")))))
    except ValueError:
        carriles = 1 if sentido in ("yes", "-1") and k[6] == 2 and hw not in ("trunk", "primary") else k[6]
    try:
        ancho = float(t.get("width", "").replace(",", ".").split()[0])
        assert 2.5 <= ancho <= 45
    except (ValueError, IndexError, AssertionError):
        ancho = carriles * k[5]
    return {"hw": hw, "puente": puente, "tunel": tunel, "capa": capa, "sentido": sentido, "ancho": ancho,
            "nombre": t.get("bridge:name") or t.get("tunnel:name") or t.get("name") or t.get("ref") or "",
            "eje": t.get("name") or t.get("ref") or ""}


def proyectar(e):
    g = e["geometry"]
    return np.array([((p["lon"] - L0) * KX, (B1 - p["lat"]) * KZ) for p in g])


def largo_de(p):
    return float(np.hypot(*np.diff(p, axis=0).T).sum())


def encadenar(vias, P, A):
    """Une tramos contiguos del mismo eje: en cada nudo se emparejan los extremos que mejor siguen derecho."""
    puntas = defaultdict(list)
    for i, e in vias.items():
        puntas[e["nodes"][0]].append((i, 0))
        puntas[e["nodes"][-1]].append((i, 1))

    def rumbo(i, fin):                               # hacia afuera del nudo
        p = P[i] if fin == 0 else P[i][::-1]
        d = next((q - p[0] for q in p[1:] if np.hypot(*(q - p[0])) > 8), p[-1] - p[0])
        return d / (np.hypot(*d) or 1)

    pareja = {}
    for lista in puntas.values():
        pares = []
        for a in range(len(lista)):
            for b in range(a + 1, len(lista)):
                u, v = lista[a], lista[b]
                if u[0] == v[0]:
                    continue
                coseno = -float(np.dot(rumbo(*u), rumbo(*v)))
                x, y = A[u[0]], A[v[0]]
                if x["sentido"] == "yes" and y["sentido"] == "yes" and u[1] == v[1]:
                    continue
                nota = coseno + .5 * (x["eje"] == y["eje"] and x["eje"] != "") + .3 * (x["hw"] == y["hw"])
                if coseno > .5:
                    pares.append((nota, u, v))
        for _, u, v in sorted(pares, reverse=True):
            if u not in pareja and v not in pareja:
                pareja[u], pareja[v] = v, u
    vistas, cadenas = set(), []
    for solo_puntas in (True, False):
        for i in vias:
            for fin in (0, 1):
                if i in vistas or (solo_puntas and (i, fin) in pareja):
                    continue
                cadena, u = [], (i, fin)
                while u and u[0] not in vistas:
                    vistas.add(u[0])
                    cadena.append((u[0], u[1] == 1))     # (vía, al revés)
                    u = pareja.get((u[0], 1 - u[1]))
                contra = sum(largo_de(P[w]) for w, r in cadena if (A[w]["sentido"] == "yes" and r) or (A[w]["sentido"] == "-1" and not r))
                if contra > sum(largo_de(P[w]) for w, _ in cadena) / 2:
                    cadena = [(w, not r) for w, r in cadena[::-1]]
                cadenas.append(cadena)
    return cadenas


def pendiente_lateral(p, fino):
    d = np.diff(p, axis=0)
    L = np.hypot(*d.T)
    ok = L > 0
    d, L, m = d[ok], L[ok], ((p[1:] + p[:-1]) / 2)[ok]
    n = np.stack([-d[:, 1] / L, d[:, 0] / L], 1) * 40
    a, b = m + n, m - n
    return np.abs(fino(a[:, 0], a[:, 1]) - fino(b[:, 0], b[:, 1])) / 80, L


def escoger(vias, P, A, fino):
    """Ejes completos: las principales siempre; las menores si la mitad de su largo va en ladera."""
    fuera = Counter()
    cand = {}
    for i, e in vias.items():
        t = e.get("tags", {})
        hw = t.get("highway")
        p = P[i]
        if ((p[:, 0] < 0) | (p[:, 0] > ANCHO_M) | (p[:, 1] < 0) | (p[:, 1] > ALTO_M)).all():
            fuera["fuera de la caja del mapa"] += largo_de(p)
        elif hw not in CLASES:
            motivo = "en obra o propuesta" if hw in ("construction", "proposed") else "no es para carros (peatonal, sendero, ciclorruta, trocha)"
            fuera[motivo] += largo_de(p)
        elif hw == "service" and t.get("bridge", "no") == "no" and t.get("tunnel", "no") == "no":
            fuera["vía de servicio sin puente ni túnel"] += largo_de(p)
        else:
            A[i] = atributos(e)
            cand[i] = e
    dentro = set()
    for c in encadenar(cand, P, A):
        por_hw = defaultdict(list)
        for w, _ in c:
            por_hw[A[w]["hw"]].append(w)
        for hw, ws in por_hw.items():
            if hw in SIEMPRE:
                dentro.update(ws)
                continue
            u = UMBRAL.get(hw)
            if u:
                s, L = map(np.concatenate, zip(*(pendiente_lateral(P[w], fino) for w in ws)))
                if L.sum() > 150 and L[s >= u].sum() >= L.sum() / 2:
                    dentro.update(ws)
            for w in ws:
                if A[w]["tunel"] or (A[w]["puente"] and largo_de(P[w]) >= LARGO_PUENTE):
                    dentro.add(w)
    for i in cand:
        if i not in dentro:
            fuera[f"{A[i]['hw']} en terreno suave o tramo corto (bajo el umbral de montaña)"] += largo_de(P[i])
    return {i: cand[i] for i in cand if i in dentro}, fuera


# ---------------------------------------------------------------- puntos y planta
class Red:
    """Variables (puntos densos) y ejes: cada eje es una lista de variables y los datos de cada tramo."""

    def __init__(self, vias, P, A):
        self.xy, self.nudo, self.ejes = [], {}, []
        for c in encadenar(vias, P, A):
            idx, tramos = [], []
            for w, rev in c:
                nodos, p = vias[w]["nodes"], P[w]
                if rev:
                    nodos, p = nodos[::-1], p[::-1]
                for k in range(len(p) - 1):
                    a, b = p[k], p[k + 1]
                    largo = np.hypot(*(b - a))
                    if not idx:
                        idx.append(self.var(nodos[k], a))
                    n = max(1, math.ceil(largo / PASO))
                    for q in range(1, n + 1):
                        v = self.var(nodos[k + 1], b) if q == n else self.var(None, a + (b - a) * q / n)
                        if v != idx[-1]:
                            idx.append(v)
                            tramos.append((w, rev))
            if len(idx) > 1:
                self.ejes.append((np.array(idx), tramos))
        self.xy = np.array(self.xy)

    def var(self, nodo, p):
        if nodo is not None and nodo in self.nudo:
            return self.nudo[nodo]
        self.xy.append(np.array(p, dtype=float))
        if nodo is not None:
            self.nudo[nodo] = len(self.xy) - 1
        return len(self.xy) - 1

    def redondear(self):
        veces = Counter()
        for idx, _ in self.ejes:
            for k, v in enumerate(idx):
                veces[v] += 1 if 0 < k < len(idx) - 1 else 2
        ant, v_, sig = [], [], []
        for idx, _ in self.ejes:
            for k in range(1, len(idx) - 1):
                if veces[idx[k]] == 1:
                    ant.append(idx[k - 1]); v_.append(idx[k]); sig.append(idx[k + 1])
        ant, v_, sig = map(np.array, (ant, v_, sig))
        orig = self.xy.copy()
        for _ in range(60):
            p = self.xy
            nuevo = p[v_] * .5 + (p[ant] + p[sig]) * .25
            d = nuevo - orig[v_]
            r = np.hypot(*d.T)
            p[v_] = orig[v_] + d * np.minimum(1, DESVIO / np.maximum(r, 1e-9))[:, None]
        self.desvio = float(np.hypot(*(self.xy - orig).T).max())


# ---------------------------------------------------------------- rasante
def cruces(red, A):
    """Pares de tramos que se cruzan en planta sin compartir nudo y van en capas distintas: (arriba, t, abajo, s)."""
    celda = defaultdict(list)
    segs = []
    for e, (idx, tramos) in enumerate(red.ejes):
        for k in range(len(idx) - 1):
            a, b = idx[k], idx[k + 1]
            m = (red.xy[a] + red.xy[b]) / 2
            segs.append((a, b, A[tramos[k][0]]["capa"]))
            celda[(int(m[0] // 40), int(m[1] // 40))].append(len(segs) - 1)
    out, vistos = [], set()
    for (cx, cz), aqui in celda.items():
        cerca = [s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in celda.get((cx + i, cz + j), ())]
        for s in aqui:
            a, b, ca = segs[s]
            for t in cerca:
                c, d, cb = segs[t]
                if ca <= cb or len({a, b, c, d}) < 4:
                    continue
                p, r = red.xy[a], red.xy[b] - red.xy[a]
                q, u = red.xy[c], red.xy[d] - red.xy[c]
                den = r[0] * u[1] - r[1] * u[0]
                if abs(den) < 1e-9:
                    continue
                w = q - p
                x = (w[0] * u[1] - w[1] * u[0]) / den
                y = (w[0] * r[1] - w[1] * r[0]) / den
                if 0 <= x <= 1 and 0 <= y <= 1 and (s, t) not in vistos:
                    vistos.add((s, t))
                    out.append((a, b, x, c, d, y))
    return out


def rasante(red, A, fino, dibujado):
    n = len(red.xy)
    x, z = red.xy.T
    tf, td = fino(x, z), dibujado(x, z)
    normal = np.zeros(n)
    obra = np.zeros(n, dtype=int)                    # 0 superficie, 1 puente, 2 túnel (solo puntos interiores)
    for idx, tramos in red.ejes:
        for k, v in enumerate(idx):
            lados = [A[tramos[j][0]] for j in (k - 1, k) if 0 <= j < len(tramos)]
            if all(a["puente"] for a in lados):
                obra[v] = 1
            elif all(a["tunel"] for a in lados):
                obra[v] = 2
            normal[v] = max(normal[v], max(CLASES[a["hw"]][3] for a in lados))
    peso = np.where(obra == 0, normal, 1e-4)
    for idx, tramos in red.ejes:                     # junto a una boca el relieve es ladera: pesa poco
        tun = np.array([A[w]["tunel"] for w, _ in tramos])
        if tun.any():
            s = np.concatenate([[0], np.cumsum(np.hypot(*(red.xy[idx[1:]] - red.xy[idx[:-1]]).T))])
            for k in np.flatnonzero(np.diff(np.concatenate([[False], tun, [False]]).astype(int))):
                v = idx[np.abs(s - s[k]) <= 80]
                peso[v] = np.minimum(peso[v], .05)

    D2, C, lo, hi = [], [], [], []                   # filas dispersas: (columnas, valores)
    rigido = []
    for idx, tramos in red.ejes:
        h = np.maximum(np.hypot(*(red.xy[idx[1:]] - red.xy[idx[:-1]]).T), 1.0)
        for k in range(len(tramos)):
            g = CLASES[A[tramos[k][0]]["hw"]][2]
            C.append(((idx[k], idx[k + 1]), (-TOPE_DURO, TOPE_DURO))); lo.append(-g * h[k] * TOPE_DURO); hi.append(g * h[k] * TOPE_DURO)
        for k in range(1, len(idx) - 1):
            a = A[tramos[k][0]]
            r = 3e4 if a["tunel"] else 2000 if a["puente"] else CLASES[a["hw"]][4]
            e = PASO / ((h[k - 1] + h[k]) / 2)
            D2.append(((idx[k - 1], idx[k], idx[k + 1]), (e * PASO / h[k - 1], -e * PASO * (1 / h[k - 1] + 1 / h[k]), e * PASO / h[k])))
            rigido.append(r)
            if not a["tunel"] or not A[tramos[k - 1][0]]["tunel"]:    # curva vertical: tope al cambio de pendiente
                lim = (.0012 if a["hw"] in ("trunk", "primary") else .0025) * PASO * PASO
                C.append((D2[-1][0], tuple(q * CURVA_DURA for q in D2[-1][1]))); lo.append(-lim * CURVA_DURA); hi.append(lim * CURVA_DURA)
    for v in np.flatnonzero(obra == 1):              # el tablero no se mete en el suelo que se dibuja
        C.append(((v,), (1,))); lo.append(td[v] + .5); hi.append(np.inf)
    cr = cruces(red, A)
    for a, b, t, c, d, s in cr:
        C.append(((a, b, c, d), (1 - t, t, s - 1, -s))); lo.append(GALIBO); hi.append(np.inf)

    def matriz(filas):
        i = np.repeat(np.arange(len(filas)), [len(f[0]) for f in filas])
        j = np.concatenate([np.array(f[0]) for f in filas])
        v = np.concatenate([np.array(f[1], dtype=float) for f in filas])
        return sparse.csr_matrix((v, (i, j)), shape=(len(filas), n))

    D2, C = matriz(D2), matriz(C)
    lo, hi = np.array(lo), np.array(hi)
    rho = 30.0
    # Dos vueltas: en la segunda la recta de cada túnel ya es fija y son los accesos los que se acomodan a ella.
    for vuelta in range(2):
        M = sparse.diags(peso) + D2.T @ sparse.diags(rigido) @ D2 + rho * (C.T @ C) + 1e-6 * sparse.eye(n)
        lu = splu(M.tocsc(), permc_spec="MMD_AT_PLUS_A", options={"SymmetricMode": True})
        base = peso * tf + 1e-6 * tf
        y = tf.copy()
        q = np.clip(C @ y, lo, hi)
        u = np.zeros(len(lo))
        for _ in range(600 if vuelta == 0 else 400):                             # ADMM: la matriz se factoriza una sola vez
            y = lu.solve(base + rho * (C.T @ (q - u)))
            Cy = C @ y
            q = np.clip(Cy + u, lo, hi)
            u += Cy - q
        # Túneles: recta exacta entre bocas
        for idx, tramos in red.ejes:
            k = 0
            while k < len(tramos):
                if not A[tramos[k][0]]["tunel"]:
                    k += 1
                    continue
                j = k
                while j < len(tramos) and A[tramos[j][0]]["tunel"]:
                    j += 1
                s = np.concatenate([[0], np.cumsum(np.hypot(*(red.xy[idx[k + 1:j + 1]] - red.xy[idx[k:j]]).T))])
                y[idx[k:j + 1]] = np.interp(s, [0, s[-1]], [y[idx[k]], y[idx[j]]])
                k = j
        if vuelta == 0:
            fijos = np.flatnonzero(obra == 2)
            peso[fijos], tf[fijos] = 100.0, y[fijos]
    holgura = np.array([(1 - t) * y[a] + t * y[b] - (1 - s) * y[c] - s * y[d] for a, b, t, c, d, s in cr])
    return y, obra, cr, holgura


# ---------------------------------------------------------------- sección
def perfil_de(red, e, y, A, dibujado):
    """Todo lo de un eje en sus puntos densos: peralte, ancho, taludes y pilas."""
    idx, tramos = red.ejes[e]
    p, h = red.xy[idx], y[idx]
    n = len(idx)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    info = [A[tramos[min(k, n - 2)][0]] for k in range(n)]
    k = [CLASES[a["hw"]] for a in info]
    # curvatura con signo en una base de unos 36 m: positiva si gira a la derecha (z crece al sur)
    sa, sb = np.clip(s - 18, 0, s[-1]), np.clip(s + 18, 0, s[-1])
    a = np.stack([np.interp(sa, s, p[:, 0]), np.interp(sa, s, p[:, 1])], 1)
    b = np.stack([np.interp(sb, s, p[:, 0]), np.interp(sb, s, p[:, 1])], 1)
    u, v = p - a, b - p
    den = np.hypot(*u.T) * np.hypot(*v.T) * np.hypot(*(b - a).T)
    curva = np.where(den > 1, 2 * (u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) / np.maximum(den, 1), 0)
    vel = np.array([c[1] for c in k], dtype=float)
    pide = vel ** 2 * np.abs(curva) / 127               # peralte sin contar fricción
    objetivo = np.where(pide > BOMBEO / 2, np.sign(curva) * np.clip(pide, BOMBEO, PERALTE_MAX), 0)
    # transición: promedio a lo largo de unos 50 m
    g = np.arange(0, s[-1] + 4, 4.0)
    og = np.interp(g, s, objetivo)
    w = np.ones(13) / 13
    suave = np.interp(s, g, np.convolve(np.pad(og, 6, mode="edge"), w, "valid"))
    # pendiente transversal de cada media calzada, como subida del eje hacia el borde
    una = np.array([a["sentido"] in ("yes", "-1") for a in info])
    peralte = np.abs(suave)
    recto_i, recto_d = np.where(una, BOMBEO, -BOMBEO), np.full(n, -BOMBEO)
    lado = np.sign(suave)                               # +1: giro a la derecha, el borde izquierdo es el de afuera
    m = np.clip(peralte / BOMBEO, 0, 1)                 # de bombeo a peralte sin escalón
    izq = recto_i * (1 - m) + np.where(lado >= 0, 1, -1) * np.maximum(peralte, BOMBEO) * m
    der = recto_d * (1 - m) + np.where(lado >= 0, -1, 1) * np.maximum(peralte, BOMBEO) * m
    ancho = np.array([a["ancho"] for a in info])
    berma = np.array([c[7] for c in k])
    # taludes
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    derecha = np.stack([-d[:, 1], d[:, 0]], 1)
    taludes = []
    pasos = np.arange(0, TALUD_TOPE + .1, 1.0)
    for signo, pend in ((-1, izq), (1, der)):
        medio = ancho / 2 + berma
        borde = p + derecha * (signo * medio)[:, None]
        yb = h + pend * medio
        q = borde[:, None, :] + derecha[:, None, :] * (signo * pasos)[None, :, None]
        t = dibujado(q[..., 0], q[..., 1])
        corte = t[:, 0] > yb
        linea = yb[:, None] + np.where(corte[:, None], pasos / TALUD_CORTE, -pasos / TALUD_LLENO)
        toca = np.where(corte[:, None], linea >= t, linea <= t)
        j = np.where(toca.any(1), toca.argmax(1), len(pasos) - 1)
        taludes.append((pasos[j], t[np.arange(n), j] - yb))
    flags = np.array([(c[0] << 5) | (PUENTE if a["puente"] else TUNEL if a["tunel"] else 0) | (UNVIA if a["sentido"] in ("yes", "-1") else 0)
                      for a, c in zip(info, k)])
    return {"p": p, "y": h, "s": s, "izq": izq, "der": der, "ancho": ancho, "flags": flags, "curva": curva,
            "tal": taludes, "idx": idx, "vias": [w for w, _ in tramos], "info": info, "suelo": dibujado(p[:, 0], p[:, 1])}


def poner_pilas(f, abajo):
    """Marca puntos de puente con pila: cada 30 m donde el tablero queda a más de 4 m y no hay otra vía debajo."""
    ultimo = -1e9
    for k in range(1, len(f["s"]) - 1):
        if not f["flags"][k] & PUENTE or f["y"][k] - f["suelo"][k] < 4:
            continue
        if f["s"][k] - ultimo >= 30 and not abajo(f["p"][k], f["y"][k], f["idx"][k]):
            f["flags"][k] |= PILA
            ultimo = f["s"][k]


def adelgazar(f, nudos):
    """Muestreo adaptativo: se guarda un punto solo si sin él cambian la planta, la cota o la sección."""
    s, n = f["s"], len(f["s"])
    canales = [(f["p"][:, 0], .8), (f["p"][:, 1], .8), (f["y"], .5), (f["izq"], .012), (f["der"], .012)]
    sup = (f["flags"] & (PUENTE | TUNEL)) == 0
    for d, dh in f["tal"]:
        canales += [(np.where(sup, d, 0), 5.0), (np.where(sup, dh, 0), 3.0)]
    V = np.stack([c / t for c, t in canales], 1)
    fijo = np.zeros(n, bool)
    fijo[[0, -1]] = True
    fijo |= np.isin(f["idx"], nudos)                  # los empalmes se conservan en todos los ejes que pasan
    cambia = (np.diff(f["flags"] & ~PILA) != 0) | (np.abs(np.diff(f["ancho"])) > .2)
    fijo[1:] |= cambia
    fijo[:-1] |= cambia
    fijo |= (f["flags"] & PILA) > 0
    largo = np.where(f["flags"] & TUNEL, 200.0, 80.0)
    guarda = np.flatnonzero(fijo).tolist()
    pila = list(zip(guarda[:-1], guarda[1:]))
    while pila:
        a, b = pila.pop()
        if b - a < 2:
            continue
        t = (s[a + 1:b] - s[a]) / max(s[b] - s[a], 1e-9)
        err = np.abs(V[a + 1:b] - (V[a] + (V[b] - V[a]) * t[:, None])).max(1)
        k = int(err.argmax())
        if err[k] <= 1 and s[b] - s[a] <= largo[a + 1]:
            continue
        m = a + 1 + (k if err[k] > 1 else len(t) // 2)
        guarda.append(m)
        pila += [(a, m), (m, b)]
    return np.array(sorted(guarda))


# ---------------------------------------------------------------- salida
def escribir(red, perfiles):
    cuadros = defaultdict(list)
    cx, cz = ANCHO_M / NC, ALTO_M / NC
    puntos = 0
    escrito, escritas = Counter(), set()
    veces = Counter(v for idx, _ in red.ejes for v in idx.tolist())
    nudos = np.array([v for v, c in veces.items() if c > 1])
    for f in perfiles:
        g = adelgazar(f, nudos)
        p = f["p"][g]
        dentro = (p[:, 0] >= 0) & (p[:, 0] <= ANCHO_M) & (p[:, 1] >= 0) & (p[:, 1] <= ALTO_M)
        m = (p[1:] + p[:-1]) / 2
        clave = [(int(min(NC - 1, b // cz)), int(min(NC - 1, a // cx))) if dentro[i] and dentro[i + 1] else None for i, (a, b) in enumerate(m)]
        i = 0
        while i < len(clave):
            j = i
            while j < len(clave) and clave[j] == clave[i]:
                j += 1
            if clave[i] is not None:
                z, x = clave[i]
                k = g[i:j + 1]
                r = np.zeros(len(k), dtype=[("x", "<u2"), ("z", "<u2"), ("y", "<u2"), ("w", "u1"), ("i", "i1"), ("d", "i1"), ("f", "u1"),
                                            ("di", "u1"), ("hi", "i1"), ("dd", "u1"), ("hd", "i1")])
                r["x"] = np.round((f["p"][k, 0] - x * cx + MARGEN) / (cx + 2 * MARGEN) * 65535)
                r["z"] = np.round((f["p"][k, 1] - z * cz + MARGEN) / (cz + 2 * MARGEN) * 65535)
                r["y"] = np.round(f["y"][k] * 16)
                r["w"] = np.clip(np.round(f["ancho"][k] * 4), 8, 255)
                r["i"] = np.round(f["izq"][k] * 1000)
                r["d"] = np.round(f["der"][k] * 1000)
                r["f"] = f["flags"][k]
                r["f"][0] |= PRIMERO
                for (nd, nh), (dist, dh) in zip((("di", "hi"), ("dd", "hd")), f["tal"]):
                    r[nd] = np.round(dist[k] * 4)
                    r[nh] = np.clip(np.round(dh[k] * 2), -127, 127)
                cuadros[(z, x)].append(r.tobytes())
                for n_ in range(len(k) - 1):                     # km y vías que de verdad quedan en los .bin
                    a_, b_ = k[n_], k[n_ + 1]
                    d_ = f["s"][b_] - f["s"][a_]
                    escrito[f["info"][a_]["hw"]] += d_
                    escrito["puente" if f["info"][a_]["puente"] else "tunel" if f["info"][a_]["tunel"] else "superficie"] += d_
                    escritas.update(f["vias"][a_:b_])
                puntos += len(k)
            i = j
    shutil.rmtree(SALIDA, ignore_errors=True)
    SALIDA.mkdir(parents=True)
    pesos = {}
    for (z, x), trozos in sorted(cuadros.items()):
        b = b"".join(trozos)
        (SALIDA / f"{z}_{x}.bin").write_bytes(b)
        pesos[f"{z}_{x}"] = len(b)
    return pesos, puntos, escrito, escritas


def obras(perfiles):
    """Bocas de túnel y lista de puentes y túneles (los tramos seguidos cuentan como una sola obra)."""
    bocas, lista = [], []
    for f in perfiles:
        n = len(f["s"])
        for bit, tipo in ((TUNEL, "tunel"), (PUENTE, "puente")):
            esta = (f["flags"] & bit) > 0
            k = 0
            while k < n:
                if not esta[k]:
                    k += 1
                    continue
                j = k
                while j + 1 < n and esta[j + 1]:
                    j += 1
                fin = min(j + 1, n - 1)          # la bandera es del tramo que sale del punto
                largo = f["s"][fin] - f["s"][k]
                nombre = Counter(a["nombre"] for a in f["info"][k:j + 1]).most_common(1)[0][0]
                m = (k + fin) // 2
                lat, lon = round(B1 - f["p"][m, 1] / KZ, 5), round(L0 + f["p"][m, 0] / KX, 5)
                if tipo == "puente":
                    alto = float(max(0, (f["y"][k:fin + 1] - f["suelo"][k:fin + 1]).max()))
                else:
                    alto = float(max(0, (f["suelo"][k:fin + 1] - f["y"][k:fin + 1]).max()))
                    for a, b in ((k, min(k + 2, fin)), (fin, max(fin - 2, k))):
                        d = f["p"][b] - f["p"][a]          # rumbo hacia adentro, grados desde el norte
                        bocas.append([round(float(f["p"][a, 0]), 1), round(float(f["p"][a, 1]), 1), round(float(f["y"][a]), 1),
                                      round(math.degrees(math.atan2(d[0], -d[1])) % 360), round(float(f["ancho"][a]), 1), round(float(largo))])
                lista.append([tipo, nombre, round(float(largo)), round(alto, 1), lat, lon])
                k = fin if fin > j else j + 1
    return bocas, sorted(lista, key=lambda o: -o[2])


def graficas(carpeta, red, perfiles, A, fino, dibujado, y):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from scipy.sparse.csgraph import dijkstra

    def nudo_cerca(lat, lon, vale):
        t = np.array([(lon - L0) * KX, (B1 - lat) * KZ])
        ids = np.array(sorted(vale))
        return ids[np.hypot(*(red.xy[ids] - t).T).argmin()]

    def camino(a, b):
        fil, col, val, dato = [], [], [], {}
        for idx, tramos in red.ejes:
            for k in range(len(tramos)):
                i = A[tramos[k][0]]
                if i["hw"] not in ("trunk", "trunk_link"):
                    continue
                u, v = idx[k], idx[k + 1]
                d = float(np.hypot(*(red.xy[u] - red.xy[v])))
                fil += [u, v]; col += [v, u]; val += [d, d]; dato[(u, v)] = dato[(v, u)] = i
        G = sparse.csr_matrix((val, (fil, col)), shape=(len(y), len(y)))
        o, t = nudo_cerca(*a, set(fil)), nudo_cerca(*b, set(col))
        _, pred = dijkstra(G, indices=o, return_predecessors=True)
        r = [t]
        while r[-1] != o and pred[r[-1]] >= 0:
            r.append(pred[r[-1]])
        r = r[::-1]
        return (r, [dato[(u, v)] for u, v in zip(r, r[1:])]) if r[0] == o else (None, None)

    def dibujar(nombre, titulo, p, h, info):
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]) / 1000
        fig, (a1, a2) = plt.subplots(2, 1, figsize=(13, 6.5), sharex=True, gridspec_kw={"height_ratios": [3, 1]})
        a1.plot(s, fino(p[:, 0], p[:, 1]), color="#b59b7a", lw=.8, label="relieve de origen (38 m)")
        a1.plot(s, dibujado(p[:, 0], p[:, 1]), color="#5b8c4a", lw=.8, label="suelo que dibuja la escena (87 m)")
        a1.plot(s, h, color="black", lw=1.4, label="rasante calculada")
        for clave, color in (("puente", "#2a6fdb"), ("tunel", "#d9480f")):
            m = np.array([i[clave] for i in info] + [False])
            if m.any():
                a1.plot(s, np.where(m, h, np.nan), color=color, lw=3, label=clave)
        a1.set_title(titulo); a1.set_ylabel("metros sobre el mar"); a1.legend(fontsize=8)
        g = np.arange(0, s[-1], .02)
        a2.plot(g[:-1], np.diff(np.interp(g, s, h)) / 20 * 100, lw=.8)
        a2.set_ylabel("pendiente %"); a2.set_xlabel("km"); a2.grid(alpha=.3)
        fig.tight_layout(); fig.savefig(carpeta / nombre, dpi=110); plt.close(fig)

    carpeta.mkdir(parents=True, exist_ok=True)
    r, info = camino((6.3400, -75.5080), (6.2800, -75.4420))
    if r:
        dibujar("perfil_medellin_bogota.png", "Autopista Medellín Bogotá, Copacabana a Guarne (alturas calculadas)", red.xy[r], y[r], info)
    for nombre, titulo, filtro in (
            ("perfil_tunel_oriente.png", "Túnel de Oriente, Santa Elena (alturas calculadas)", lambda i: i["tunel"] and "Santa Elena" in i["nombre"]),
            ("perfil_echeverri.png", "Puente Gilberto Echeverri, 4 Sur (alturas calculadas)", lambda i: i["puente"] and "Echeverr" in i["nombre"])):
        mejor = None
        for idx, tramos in red.ejes:
            k = [j for j, (w, _) in enumerate(tramos) if filtro(A[w])]
            if k and (mejor is None or len(k) > len(mejor[2])):
                mejor = (idx, tramos, k)
        if mejor:
            idx, tramos, k = mejor
            margen = 150 if "tunel" in nombre else 30
            a, b = max(0, k[0] - margen), min(len(tramos), k[-1] + 1 + margen)
            dibujar(nombre, titulo, red.xy[idx[a:b + 1]], y[idx[a:b + 1]], [A[w] for w, _ in tramos[a:b]])
        else:
            print("sin gráfica:", nombre)


def autoprueba():
    """Arco que gira a la izquierda yendo al oriente: el borde izquierdo (adentro) debe quedar abajo."""
    class R:
        pass
    t = np.linspace(0, math.pi / 2, 25)
    r = R()
    r.xy = np.stack([200 * np.sin(t) + 1000, 200 * np.cos(t) + 1000], 1)    # z baja: hacia el norte
    r.ejes = [(np.arange(25), [(1, False)] * 24)]
    A = {1: {"hw": "trunk", "puente": False, "tunel": False, "sentido": "no", "ancho": 7.3, "nombre": ""}}
    f = perfil_de(r, 0, np.zeros(25), A, lambda x, z: np.zeros(np.shape(x)))
    assert f["curva"][12] < 0 and f["izq"][12] < -.07 and f["der"][12] > .07, (f["curva"][12], f["izq"][12], f["der"][12])


def principal():
    args = sys.argv[1:]
    g = Path(args[args.index("--graficas") + 1]) if "--graficas" in args else None
    fuentes = Path(args[0]) if args and not args[0].startswith("--") else REPO.parent
    autoprueba()
    fino, dibujado = relieve_fino(fuentes), relieve_dibujado()
    todas = leer(fuentes)
    P = {i: proyectar(e) for i, e in todas.items()}
    A = {}
    vias, fuera = escoger(todas, P, A, fino)
    red = Red(vias, P, A)
    red.redondear()
    y, obra, cr, holgura = rasante(red, A, fino, dibujado)

    perfiles = [perfil_de(red, e, y, A, dibujado) for e in range(len(red.ejes))]
    celdas = defaultdict(list)
    for f in perfiles:
        for p, h, v in zip(f["p"], f["y"], f["idx"]):
            celdas[(int(p[0] // 20), int(p[1] // 20))].append((p, h, v))

    def abajo(p, h, v):
        c = (int(p[0] // 20), int(p[1] // 20))
        return any(h - hh > 3 and np.hypot(*(p - pp)) < 12
                   for i in (-1, 0, 1) for j in (-1, 0, 1) for pp, hh, _ in celdas.get((c[0] + i, c[1] + j), ()))
    for f in perfiles:
        poner_pilas(f, abajo)

    pesos, puntos, km_bin, escritas = escribir(red, perfiles)
    bocas, lista = obras(perfiles)
    indice = {
        "version": 1, "nx": NC, "nz": NC, "bytes": BYTES, "margen": MARGEN,
        "nota": "Alturas y peralte calculados a partir del relieve y de OpenStreetMap; no son datos oficiales.",
        "credito": "© OpenStreetMap contributors (ODbL); relieve Terrain Tiles",
        "clases": ["troncal", "enlace", "primaria", "secundaria", "terciaria", "menor"],
        "berma": [1.8, 1.0, 0, 0, 0, 0], "talud": {"corte": TALUD_CORTE, "terraplen": TALUD_LLENO, "tope": TALUD_TOPE},
        "cuadros": pesos, "bocas": bocas,
        "obras": [o for o in lista if o[2] >= 80 or (o[0] == "tunel" and o[2] >= 40)],
    }
    (SALIDA / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")), encoding="utf8")

    # informe
    total = sum(pesos.values()) + (SALIDA / "indice.json").stat().st_size
    print(f"ejes {len(red.ejes)}, puntos densos {len(red.xy)}, guardados {puntos}, desvío máximo del redondeo {red.desvio:.1f} m")
    print("km escritos en los .bin:", {k: round(v / 1000, 1) for k, v in km_bin.most_common()})
    tr = json.load(open(fuentes / "_fuentes-osm" / "puentes" / "troncales.json", encoding="utf8"))["elements"]
    for nombre, grupo in (("troncales", tr), ("troncales sin nombre", [e for e in tr if not e["tags"].get("name")])):
        faltan = [e for e in grupo if e["id"] not in escritas]
        print(f"{nombre}: {len(grupo) - len(faltan)} de {len(grupo)} escritas; faltan", Counter(e["tags"].get("highway") for e in faltan),
              round(sum(largo_de(proyectar(e)) for e in faltan) / 1000, 1), "km")
    print("km por fuera:", {k: round(v / 1000, 1) for k, v in fuera.most_common()})
    print(f"peso: {total} bytes en {len(pesos)} cuadros; cuadro mayor {max(pesos.values())}; índice {(SALIDA / 'indice.json').stat().st_size}")
    pend, dif, tope = defaultdict(list), defaultdict(list), [0, 0]
    for f in perfiles:
        if f["s"][-1] < 200:
            continue
        g_ = np.arange(0, f["s"][-1], 100.0)
        h = np.interp(g_, f["s"], f["y"])
        pend[f["info"][0]["hw"]] += list(np.abs(np.diff(h)))
        sup = ((f["flags"] & (PUENTE | TUNEL)) == 0) & ((f["p"] >= 0) & (f["p"] <= [ANCHO_M, ALTO_M])).all(1)
        dif[f["info"][0]["hw"]] += list((f["y"] - f["suelo"])[sup])
        for d, _ in f["tal"]:
            tope[0] += int((d[sup] >= TALUD_TOPE).sum())
            tope[1] += int(sup.sum())
    for hw in ("trunk", "primary", "secondary", "tertiary", "unclassified", "residential"):
        if pend[hw]:
            p, d = np.array(pend[hw]), np.abs(np.array(dif[hw]))
            print(f"{hw}: pendiente p50 {np.percentile(p, 50):.1f} p95 {np.percentile(p, 95):.1f} máx {p.max():.1f} %; "
                  f"rasante contra suelo dibujado p50 {np.percentile(d, 50):.1f} p95 {np.percentile(d, 95):.1f} máx {d.max():.1f} m")
    exceso, visto = Counter(), Counter()
    for idx, tramos in red.ejes:
        for k, (w, _) in enumerate(tramos):
            a, b = idx[k], idx[k + 1]
            h_ = max(1.0, float(np.hypot(*(red.xy[a] - red.xy[b]))))
            visto[A[w]["hw"]] += h_
            if abs(y[b] - y[a]) / h_ > CLASES[A[w]["hw"]][2] + .01:
                exceso[A[w]["hw"]] += h_
    print("km con la pendiente más de un punto sobre el tope:", {k: round(v / 1000, 2) for k, v in exceso.most_common(6)})
    print(f"bordes con talud en el tope (muro): {tope[0]} de {tope[1]}")
    if len(holgura):
        print(f"cruces a desnivel {len(holgura)}: con menos de 5 m {int((holgura < 5).sum())}, mínimo {holgura.min():.1f} m, mediana {np.median(holgura):.1f} m")
    print(f"bocas {len(bocas)}, puentes {sum(o[0] == 'puente' for o in lista)}, túneles {sum(o[0] == 'tunel' for o in lista)}")
    for o in lista[:6] + [o for o in lista if "Echeverr" in o[1] or "Chivo" in o[1] or "Oriente" in o[1]][:8]:
        print("  ", o)
    if g:
        graficas(g, red, perfiles, A, fino, dibujado, y)
    # Por ruta: con python -I la carpeta del guion no está en sys.path.
    import importlib.util
    ruta = Path(__file__).with_name("vias3d_lejos.py")
    spec = importlib.util.spec_from_file_location("vias3d_lejos", ruta)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    modulo.principal()


if __name__ == "__main__":
    principal()
