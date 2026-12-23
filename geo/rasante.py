"""Rasante y pilas del Metro (A, B y tranvia) para metro.json. Lo llama metro_datos.py. Alturas en metros reales.

Es un calculo propio, no un dato del Metro: programa lineal sobre el relieve que se dibuja (relieve.png), con andenes
horizontales, sin subir y bajar entre dos estaciones, pendiente maxima de 3,5 % (tranvia 12 %), nunca bajo el suelo y,
en viaducto, 5 m libres sobre calle y agua. Supuestos sin fuente: tablero de 1,2 m, andenes de 130 m (tranvia 40).
metro_datos.py imprime las cifras y, con un segundo argumento, dibuja el perfil de la linea A.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import sparse
from scipy.optimize import linprog
from scipy.spatial import cKDTree

import rio

GEO = Path(__file__).resolve().parent.parent / "docs" / "geo"
ANCHO, ALTO = (rio.L1 - rio.L0) * rio.KX, (rio.B1 - rio.B0) * rio.KZ
TOPE, MARGEN = {"A": 3.5, "B": 3.5, "T": 12.0}, 0.7          # %, y lo que suman el redondeo y pasar la cota a la otra via
ANDEN = {"A": 130, "B": 130, "T": 40}
TABLERO, GALIBO = 1.2, 5.0
RIEL_TRAM = 0.1                                              # m del riel sobre el suelo dibujado
LIBRE = GALIBO + TABLERO                                     # cara superior del tablero sobre la calle o el agua
CRUCE = (6.247172, -75.569699)                                # San Antonio: la B (layer 3) cruza sobre la A (layer 2)
CURVA = 0.3                                                  # m de mas que se piden: los que se come la curva vertical
PISO, PASO, VANO, PILA = 0.9, 25, 30, 1.1                    # m; PILA: medio ancho de la columna dibujada
# Puentes viales sobre el tren a ras: (lat, lon, cota de la calzada en docs/geo/vias3d). El riel tiene que pasar GALIBO
# por debajo en las tres mallas; corredor.py baja el suelo de las mallas gruesas para que quepa (bajar_cruces).
BAJO_PUENTE = [(6.31049, -75.55730, 1440.0)]
HOLGURA = 0.6                                                # m: lo que se comen la curva vertical y el redondeo
NO_CARRO = ("footway", "path", "steps", "cycleway", "proposed", "construction", "corridor")


def suelo_dibujado(salto):
    """Altura del suelo como la dibuja la pagina (enMalla) con la malla de esa calidad: 1 alta, 2 media, 3 liviana."""
    d = np.asarray(Image.open(GEO / "relieve.png").convert("RGB"), float)
    h = (d[..., 0] * 256 + d[..., 1]) / 16
    alto, ancho = h.shape

    def alt(q):
        fx = np.clip(q[:, 0] / ANCHO, 0, 1) * (ancho - 1)
        fz = np.clip(q[:, 1] / ALTO, 0, 1) * (alto - 1)
        i = np.minimum((fx // salto).astype(int) * salto, ancho - 2)
        k = np.minimum((fz // salto).astype(int) * salto, alto - 2)
        i1, k1 = np.minimum(i + salto, ancho - 1), np.minimum(k + salto, alto - 1)
        u, v = (fx - i) / (i1 - i), (fz - k) / (k1 - k)
        a, b, c, e = h[k, i], h[k, i1], h[k1, i], h[k1, i1]
        return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), e + (1 - u) * (c - e) + (1 - v) * (b - e))
    return alt


def a_xz(lat, lon):
    return np.c_[(np.asarray(lon) - rio.L0) * rio.KX, (rio.B1 - np.asarray(lat)) * rio.KZ]


class Franja:
    """Ejes con medio ancho, muestreados cada 1,5 m: cuanto le falta a un punto para quedar fuera."""

    def __init__(self, ejes):
        p, w = [], []
        for q, media in ejes:
            if len(q) > 1:
                d, _ = rio.densificar(q, 1.5)
                p.append(d)
                w.append(np.full(len(d), media))
        self.w = np.concatenate(w)
        self.arbol = cKDTree(np.concatenate(p))

    def toca(self, q, radio=0.0):
        d, i = self.arbol.query(q, distance_upper_bound=20 + radio)
        ok = np.isfinite(d)
        r = np.zeros(len(q), bool)
        r[ok] = d[ok] < self.w[i[ok]] + radio
        return r


def franjas(fuentes, medias, cajas):
    """Calles a ras de suelo (las que dibuja la pagina, sin puentes ni tuneles) y quebradas a la vista, junto al Metro."""
    cerca = lambda p: any((p.min(0) < b + 100).all() and (p.max(0) > a - 100).all() for a, b in cajas)
    vias = {}
    for n in ("calles.json", "occidente/calles-1.json", "occidente/calles-2.json"):
        for e in json.load(open(Path(fuentes) / "_fuentes-osm" / n, encoding="utf8"))["elements"]:
            vias[e["id"]] = e
    calles = []
    for e in vias.values():
        t = e["tags"]
        h = t["highway"]
        if h in NO_CARRO or t.get("bridge", "no") != "no" or t.get("tunnel", "no") != "no":
            continue
        p = rio.xz(e["geometry"])
        clase = 3 if h.split("_")[0] in ("motorway", "trunk", "primary") else 2 if h in ("secondary", "tertiary") else 1
        if len(p) > 1 and cerca(p):
            calles.append((p, medias[clase]))
    aguas = []
    for e in rio.leer(fuentes, "quebradas"):
        t = e.get("tags", {})
        p = rio.xz(e["geometry"])
        if len(p) > 1 and t.get("tunnel", "no") == "no" and cerca(p):
            aguas.append((p, 2.0))
    return Franja(calles), Franja(aguas)


def trazo_xz(plano):
    a = np.cumsum(np.array(plano).reshape(-1, 2), 0) / 1e5
    return a_xz(a[:, 0], a[:, 1])


def cada(p, paso):
    """Puntos cada `paso` m con sus metros, medidos como en docs/metro.js."""
    m = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    s = np.r_[np.arange(0, m[-1], paso), m[-1]]
    return s, np.c_[np.interp(s, m, p[:, 0]), np.interp(s, m, p[:, 1])]


def metro_de(q, s, eje):
    """Metros sobre el eje (muestras s, eje) del punto mas cercano a cada q, sin devolverse."""
    fino = np.arange(0, s[-1], 1.0)
    _, i = cKDTree(np.c_[np.interp(fino, s, eje[:, 0]), np.interp(fino, s, eje[:, 1])]).query(q)
    return np.maximum.accumulate(fino[i])


def resolver(linea, s, piso, deseo, techo, libre, peso, andenes, duro, signos=None):
    """Nodos cada 100 m y en los extremos de cada anden. Duro: piso, pendiente, anden plano. Blando: lo demas."""
    ventana = 9 if linea != "T" else 5                       # muestras de 10 m: curva vertical de 80 o 40 m
    nod = sorted({0.0, float(s[-1]), *[v for ab in andenes for v in ab]})
    x = [nod[0]]
    for a, b in zip(nod, nod[1:]):
        plano = any(abs(a - p) < 1e-6 and abs(b - r) < 1e-6 for p, r in andenes)
        n = 1 if plano else max(1, int(np.ceil((b - a) / (100 if linea != "B" else 60))))
        x += list(np.linspace(a, b, n + 1)[1:])
    x = np.array(x)
    n, N = len(x), len(s)
    i = np.clip(np.searchsorted(x, s, "right") - 1, 0, n - 2)
    t = (s - x[i]) / (x[i + 1] - x[i])
    M = sparse.csr_matrix((np.r_[1 - t, t], (np.r_[np.arange(N), np.arange(N)], np.r_[i, i + 1])), (N, n))
    dx = np.diff(x)
    G = sparse.diags([-1 / dx, 1 / dx], [0, 1], (n - 1, n)).tocsr()
    G2 = (G[1:] - G[:-1]).tocsr()
    nd = n - 2
    I, O = sparse.identity(N), sparse.csr_matrix((N, N))
    fila = lambda bloques: sparse.hstack(bloques).tocsr()
    cero = lambda f, c: sparse.csr_matrix((f, c))
    # variables: z(n), u >= |z - deseo|, h >= z - techo, f >= lo que falta de galibo (ya lo exige el piso), w >= |cambio de pendiente|
    A = [fila([M, -I, O, O, cero(N, nd)]), fila([-M, -I, O, O, cero(N, nd)]), fila([M, O, -I, O, cero(N, nd)]),
         fila([-M, O, O, -I, cero(N, nd)]), fila([G2, cero(nd, 3 * N), -sparse.identity(nd)]),
         fila([-G2, cero(nd, 3 * N), -sparse.identity(nd)]), fila([G, cero(n - 1, 3 * N + nd)]), fila([-G, cero(n - 1, 3 * N + nd)])]
    tope = (TOPE[linea] - MARGEN) / 100
    b = [deseo, -deseo, techo, -libre, np.zeros(2 * nd), np.full(2 * (n - 1), tope)]
    if signos is not None:
        for (_, a1), (b0, _), g in zip(andenes, andenes[1:], signos):
            ks = np.where((x[:-1] >= a1 - 1e-6) & (x[1:] <= b0 + 1e-6))[0]
            A.append(fila([-g * G[ks], cero(len(ks), 3 * N + nd)]))
            b.append(np.zeros(len(ks)))
    E = np.zeros((len(andenes), n + 3 * N + nd))
    for k, (a, c) in enumerate(andenes):
        E[k, np.argmin(abs(x - a))], E[k, np.argmin(abs(x - c))] = 1, -1
    # El piso y el galibo se exigen en las muestras.
    A.append(fila([-M, cero(N, 3 * N + nd)]))
    b.append(-np.maximum(piso, libre + CURVA))
    bajo = np.isfinite(duro)
    if bajo.any():
        A.append(fila([M[bajo], cero(int(bajo.sum()), 3 * N + nd)]))
        b.append(duro[bajo])
    c = np.r_[np.zeros(n), peso, np.full(N, 20.0), np.full(N, 300.0), np.full(nd, 8000.0)]
    r = linprog(c, A_ub=sparse.vstack(A).tocsr(), b_ub=np.r_[tuple(b)], A_eq=sparse.csr_matrix(E), b_eq=np.zeros(len(andenes)),
                bounds=[(None, None)] * n + [(0, None)] * (3 * N + nd), method="highs")
    if r.status == 2 and signos is not None:                # ese sentido no cabe
        return None, np.inf
    assert r.status == 0, (linea, r.message)
    z = M @ r.x[:n]
    z = np.convolve(np.pad(z, ventana // 2, mode="edge"), np.ones(ventana) / ventana, "valid")
    return z, r.fun


def rasante(D, fuentes, medias):
    """Devuelve (rasante, pilas, cifras). rasante.dm: un perfil por trazo de A, B y T, en dm, por diferencias."""
    mallas = [suelo_dibujado(s) for s in (1, 2, 3)]
    via = json.load(open(Path(fuentes) / "_fuentes-osm" / "metro" / "vias.json", encoding="utf8"))["elements"]
    puentes = cKDTree(np.vstack([rio.densificar(rio.xz(e["geometry"]), 5)[0] for e in via
                                 if e["tags"].get("bridge") and e["tags"].get("railway") == "subway" and not e["tags"].get("service")]))
    T = [trazo_xz(t) for t in D["trazos"][:6]]
    calles, quebradas = franjas(fuentes, medias, [(p.min(0), p.max(0)) for p in T])
    en_rio = rio.cauce(fuentes)
    salida, pilas, cifras = [[], [], []], [], {}
    bajo = None                                              # eje y cotas de la A, para pasar la B por encima
    for k, linea in enumerate("ABT"):
        ida, vuelta = T[2 * k], T[2 * k + 1]
        s, q0 = cada(ida, 10.0)
        _, v = cada(vuelta, 2.0)
        q1 = v[cKDTree(v).query(q0)[1]]
        eje = (q0 + q1) / 2
        d = np.gradient(eje, axis=0)
        lado = np.c_[-d[:, 1], d[:, 0]] / np.hypot(*d.T)[:, None]
        orillas = [p + lado * o for p in (q0, q1) for o in (-2.2, 0, 2.2)]
        suelos = [np.max([alt(p) for p in orillas], 0) for alt in mallas]
        alto = (puentes.query(eje)[0] < 14) & (linea != "T")
        i = 0
        while i < len(s):                                    # cierra huecos de menos de 150 m entre puentes
            f = i
            while f < len(s) and not alto[f]:
                f += 1
            if 0 < i < f < len(s) and s[f] - s[i] < 150:
                alto[i:f] = True
            i = f + 1
        calle = np.any([calles.toca(p) for p in orillas], 0)
        rios = np.any([en_rio(p[:, 0], p[:, 1]) for p in orillas], 0)
        queb = np.any([quebradas.toca(p) for p in orillas], 0)
        nivel_rio = int((rios & ~alto).sum()) * 10
        paradas = {}
        for t in (0, 1):
            m = {e: met for l, trazo, _, par, mts, *_ in D["viajes"] if trazo == 2 * k + t for e, met in zip(par, mts)}
            p = T[2 * k + t]
            ac = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
            sv, pv = cada(p, 1.0)
            for e, met in m.items():
                xy = pv[min(len(sv) - 1, int(round(min(met, ac[-1]))))]
                paradas.setdefault(e, []).append(float(metro_de(xy[None], s, eje)[0]))
        an = json.load(open(GEO / "andenes.json", encoding="utf8"))["tren"]     # el centro medido de cada estación
        for e in an:
            xy = a_xz([e[2]], [e[3]])
            if e[0] == linea and cKDTree(eje).query(xy[0])[0] < 80 and e[-1] in {D["estaciones"][i][0] for i in paradas}:
                paradas[next(i for i in paradas if D["estaciones"][i][0] == e[-1])].append(float(metro_de(xy, s, eje)[0]))
        medio = ANDEN[linea] / 2 + (45 if linea != "T" else 25)   # lo plano se alarga lo que come la curva vertical
        andenes = []
        for a, b in sorted((max(0.0, min(v) - medio), min(float(s[-1]), max(v) + medio)) for v in paradas.values()):
            if andenes and a <= andenes[-1][1]:
                andenes[-1] = (andenes[-1][0], max(b, andenes[-1][1]))
            else:
                andenes.append((a, b))
        zetas, signos = [], None
        if linea == "T":                                     # el tranvía no es elevado: va pegado al suelo, sin pilas
            for n_malla, alt in enumerate(mallas):
                for t in (0, 1):
                    st, qt = cada(T[2 * k + t], PASO)
                    y = np.rint((alt(qt) + RIEL_TRAM) * 10).astype(int)
                    salida[n_malla].append([int(y[0]), *map(int, np.diff(y))])
                gr = alt(eje)
                cifras[f"T{n_malla + 1}"] = dict(riel_sobre_suelo=RIEL_TRAM,
                    pendiente_max=round(float(np.abs(gr[5:] - gr[:-5]).max() * 2), 1))
                if not n_malla:
                    cifras[linea] = dict(km=round(s[-1] / 1000, 1), viaducto_km=0.0, andenes=len(andenes), pilas=0,
                                         _grafica=(s, gr, gr + RIEL_TRAM, alto, andenes))
            pilas.append([])
            continue
        duro = np.full(len(s), np.inf)                       # tope bajo los puentes viales
        for lat, lon, calzada in BAJO_PUENTE:
            cerca_de = np.hypot(*(eje - a_xz([lat], [lon])[0]).T) < 30
            duro[cerca_de] = calzada - GALIBO - HOLGURA
        for n_malla, gr in enumerate(suelos):
            # Galibo duro: en viaducto, sobre calle y quebrada; sobre el rio (su agua va 4 m bajo la orilla), en todo caso.
            libre = np.where(alto & (calle | queb), gr + LIBRE, -1e4)
            libre = np.maximum(libre, np.where(rios, gr - 4 + LIBRE, -1e4))
            deseo = gr + np.where(alto, 9.0, 1.2)
            techo = gr + np.where(alto, 14.0, 2.5)
            if linea == "B":                                 # galibo libre sobre el tablero de la A (altura supuesta)
                ea, sa, za = bajo
                cerca, i = cKDTree(ea).query(eje)
                enc = (cerca < 20) & (np.hypot(*(eje - a_xz(*[[q] for q in CRUCE])[0]).T) < 150)
                assert enc.any(), "San Antonio sin cruce"
                libre = np.where(enc, np.maximum(libre, za[n_malla][i] + LIBRE), libre)
            args = (linea, s, gr + PISO, deseo, techo, libre, np.where(alto, 0.3, 6.0), andenes, duro)
            if signos is None:                               # el sentido de cada tramo sale de la malla fina
                z0, _ = resolver(*args)
                cotas = [float(np.interp((a + b) / 2, s, z0)) for a, b in andenes]
                signos = [1.0 if b >= a else -1.0 for a, b in zip(cotas, cotas[1:])]
                z, costo = resolver(*args, signos)
                for _ in range(2):                           # voltea los tramos de a uno si con eso mejora
                    for j in range(len(signos)):
                        prueba = signos[:j] + [-signos[j]] + signos[j + 1:]
                        z1, c1 = resolver(*args, prueba)
                        if c1 < costo - 1:
                            z, costo, signos = z1, c1, prueba
            else:
                z, _ = resolver(*args, signos)
            assert not (libre - z > 0.2).any(), (linea, n_malla + 1, "galibo", float(np.max(libre - z)))
            zetas.append(z)
            perfiles = []
            for t in (0, 1):
                st, qt = cada(T[2 * k + t], PASO)
                m = metro_de(qt, s, eje) if t == 0 else metro_de(qt[::-1], s, eje)[::-1]
                perfiles.append(np.rint(np.interp(m, s, z) * 10).astype(int))
            for y in perfiles:
                salida[n_malla].append([int(y[0]), *map(int, np.diff(y))])
            h = z - gr
            fuera = h[~alto]
            cifras[f"{linea}{n_malla + 1}"] = dict(
                h_max=round(float(h.max()), 1), h_min=round(float(h.min()), 2), h_med=round(float(np.median(h)), 1),
                nivel_h_p95=round(float(np.percentile(fuera, 95)), 1), nivel_km_sobre_4=round(float((fuera > 4).sum()) / 100, 2),
                galibo_falta_m=int((libre - z > 0.2).sum()) * 10, galibo_medidos_m=int((libre > 0).sum()) * 10,
                estaciones_h=[round(float(np.interp((a + b) / 2, s, h)), 1) for a, b in andenes])
            if not n_malla:
                cifras[linea] = dict(km=round(s[-1] / 1000, 1), viaducto_km=round(float(alto.sum()) / 100, 2), andenes=len(andenes),
                                     nivel_en_cauce_m=nivel_rio, _grafica=(s, gr, z, alto, andenes))
        if linea == "A":
            bajo = (eje, s, zetas)
        # Pilas cada 30 m donde el tablero queda a mas de 2,5 m, corridas a lo largo o a un lado si caen en calle o agua.
        lista, ultima, vano = [], 0.0, 0.0
        hay = np.any([z - gr > 2.5 for z, gr in zip(zetas, suelos)], 0)
        for m0 in np.arange(VANO / 2, s[-1], VANO):
            if not np.interp(m0, s, hay.astype(float)) > 0.5:
                ultima = m0
                continue
            cand = sorted((abs(dm) + abs(o) * 2, m0 + dm, o) for dm in (0, 3, -3, 6, -6, 9, -9, 12, -12) for o in (0, 2, -2, 3.5, -3.5))
            m = np.array([c[1] for c in cand])
            p = np.c_[np.interp(m, s, eje[:, 0]), np.interp(m, s, eje[:, 1])] + np.c_[np.interp(m, s, lado[:, 0]), np.interp(m, s, lado[:, 1])] * np.array([c[2] for c in cand])[:, None]
            mal = calles.toca(p, PILA + 0.8) | en_rio(p[:, 0], p[:, 1]) | quebradas.toca(p, PILA + 1)
            for o in (-PILA - 0.8, PILA + 0.8):
                mal |= en_rio(p[:, 0] + o, p[:, 1]) | en_rio(p[:, 0], p[:, 1] + o)
            for j in np.flatnonzero(~mal)[:1]:
                # metros sobre el trazo 0, que es con los que la pagina busca la cota
                lista.append((p[j], float(np.interp(m[j], metro_de(cada(ida, 1.0)[1], s, eje), np.arange(len(cada(ida, 1.0)[0]))))))
                vano = max(vano, m[j] - ultima)
                ultima = m[j]
        plano, ya = [], (0, 0, 0)
        for p, en in lista:
            a = (round((rio.B1 - p[1] / rio.KZ) * 1e5), round((p[0] / rio.KX + rio.L0) * 1e5), round(en))
            plano += [a[0] - ya[0], a[1] - ya[1], a[2] - ya[2]]
            ya = a
        pilas.append(plano)
        cifras[linea].update(pilas=len(lista), vano_max=round(float(vano)))
    return {"paso": PASO, "dm": salida}, pilas, cifras


def grafica(ruta, c, nombres):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    s, gr, z, alto, andenes = c["_grafica"]
    fig, ejes = plt.subplots(3, 1, figsize=(16, 10))
    for ax, (lo, hi) in zip(ejes, ((0, s[-1]), (7500, 15500), (17000, s[-1]))):
        d = (s >= lo) & (s <= hi)
        x = s[d] / 1000
        ax.fill_between(x, gr[d].min() - 5, gr[d], color="0.85", label="suelo dibujado")
        ax.plot(x, z[d], "b", lw=1.5, label="rasante calculada")
        ax.fill_between(x, gr[d], z[d], where=alto[d], color="b", alpha=0.15, label="puente en OpenStreetMap")
        for (a, b), n in zip(andenes, nombres):
            if lo <= (a + b) / 2 <= hi:
                ax.axvspan(a / 1000, b / 1000, color="orange", alpha=0.25)
                ax.text((a + b) / 2000, ax.get_ylim()[1], n, rotation=90, fontsize=8, va="top")
        ax.set_ylabel("m")
        ax.legend(fontsize=8, loc="lower right")
    ejes[0].set_title("Línea A: perfil calculado, completo y dos ampliaciones (km desde el inicio del trazo 0)")
    plt.tight_layout()
    plt.savefig(ruta, dpi=100)
