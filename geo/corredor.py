"""Amolda el suelo (relieve.png) al corredor del tranvía y del tren a ras. Cálculo propio, no es un levantamiento.

Toca lo mínimo los puntos del relieve que usan las tres mallas para que: el tranvía, que va pegado al suelo, no pase de
12 % de pendiente; y el suelo suba hasta quedar a menos de 3 m bajo el riel donde el tren va a ras. Se corre después de
escena_datos.relieve(); correrlo otra vez no cambia nada si ya se cumple. Después: relieve_ligero.py y metro_datos.py.

Uso: python geo/corredor.py [carpeta_fuentes]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import sparse
from scipy.optimize import linprog
from scipy.spatial import cKDTree

import rasante as R
import rio

PENDIENTE, VENTANA = 0.113, 25.0        # tranvía: tope que se pide (el encargo admite 0,12) y largo en que se mide
BAJO_RIEL = (0.9, 2.8)                  # m entre el suelo y el riel del tren a ras
SUBE, BAJA = 9.0, 7.0                   # m que un punto puede subir o bajar junto al tren
SUAVE = 3.0                             # costo de cada metro de diferencia entre puntos vecinos
TRAM = 14.0                             # y en el corredor del tranvía, donde la malla gruesa hace dientes


def pesos(q, salto, alto, ancho):
    """Los tres puntos del relieve y sus pesos que dan la altura dibujada en q (relieve.js, enMalla)."""
    fx = np.clip(q[:, 0] / R.ANCHO, 0, 1) * (ancho - 1)
    fz = np.clip(q[:, 1] / R.ALTO, 0, 1) * (alto - 1)
    i = np.minimum((fx // salto).astype(int) * salto, ancho - 2)
    k = np.minimum((fz // salto).astype(int) * salto, alto - 2)
    i1, k1 = np.minimum(i + salto, ancho - 1), np.minimum(k + salto, alto - 1)
    u, v = (fx - i) / (i1 - i), (fz - k) / (k1 - k)
    abajo = u + v <= 1
    a, b, c, e = k * ancho + i, k * ancho + i1, k1 * ancho + i, k1 * ancho + i1
    nodos = np.where(abajo, np.c_[a, b, c].T, np.c_[e, c, b].T).T
    w = np.where(abajo, np.c_[1 - u - v, u, v].T, np.c_[u + v - 1, 1 - u, 1 - v].T).T
    return nodos, w


def aplicar(fuentes):
    ruta = R.GEO / "relieve.png"
    d = np.asarray(Image.open(ruta).convert("RGB"), float)
    h = (d[..., 0] * 256 + d[..., 1]) / 16
    alto, ancho = h.shape
    plano = h.ravel()
    D = json.load(open(R.GEO / "metro.json", encoding="utf8"))
    via = json.load(open(Path(fuentes) / "_fuentes-osm" / "metro" / "vias.json", encoding="utf8"))["elements"]
    puentes = cKDTree(np.vstack([rio.densificar(rio.xz(e["geometry"]), 5)[0] for e in via
                                 if e["tags"].get("bridge") and e["tags"].get("railway") == "subway" and not e["tags"].get("service")]))
    filas, lo, hi, costo = [], [], [], []          # lo <= fila·(h + delta) <= hi, con holgura que cuesta `costo`
    for salto in (1, 2, 3):
        for k in (4, 5):
            _, q = R.cada(R.trazo_xz(D["trazos"][k]), 5.0)
            n, w = pesos(q, salto, alto, ancho)
            paso = int(VENTANA / 5)
            for j in range(len(q) - paso):
                filas.append((np.r_[n[j + paso], n[j]], np.r_[w[j + paso], -w[j]]))
                lo.append(-PENDIENTE * VENTANA)
                hi.append(PENDIENTE * VENTANA)
                costo.append(50.0)
        for k in (0, 1):
            s, q = R.cada(R.trazo_xz(D["trazos"][k]), 20.0)
            y = np.cumsum(D["rasante"]["dm"][salto - 1][k]) / 10
            riel = np.interp(s, np.arange(len(y)) * D["rasante"]["paso"], y)
            n, w = pesos(q, salto, alto, ancho)
            libre = puentes.query(q)[0] >= 30
            for j in np.flatnonzero(libre):
                filas.append((n[j], w[j]))
                lo.append(riel[j] - BAJO_RIEL[1])
                hi.append(riel[j] - BAJO_RIEL[0])
                costo.append(9.0)
    lo, hi = np.array(lo), np.array(hi)
    m = len(filas)
    fi = np.repeat(np.arange(m), [len(f[0]) for f in filas])
    co = np.concatenate([f[0] for f in filas])
    va = np.concatenate([f[1] for f in filas])
    A = sparse.csr_matrix((va, (fi, co)), shape=(m, alto * ancho))
    A.sum_duplicates()
    nodos = np.unique(A.indices)
    vecinos = np.unique(np.concatenate([nodos + o for o in (0, -1, 1, -ancho, ancho, -ancho - 1, ancho + 1, -ancho + 1, ancho - 1)]))
    nodos = vecinos[(vecinos >= 0) & (vecinos < alto * ancho)]     # un anillo más: el ajuste se reparte, sin picos
    ya = A @ plano
    A = A[:, nodos]
    n = len(nodos)
    pares = [(i, j) for o in (1, ancho) for i, j in zip(np.arange(n), np.searchsorted(nodos, nodos + o).clip(0, n - 1)) if nodos[j] == nodos[i] + o]
    P = len(pares)
    G = sparse.csr_matrix((np.tile([1.0, -1.0], P), (np.repeat(np.arange(P), 2), np.array(pares).ravel())), shape=(P, n))
    I, K = sparse.identity(m), sparse.identity(P)
    # variables: subir, bajar, lo que falta, lo que sobra, diferencia con el vecino
    M = sparse.bmat([[A, -A, -I, None, None], [-A, A, None, -I, None], [G, -G, None, None, -K], [-G, G, None, None, -K]]).tocsr()
    b = np.r_[hi - ya, ya - lo, np.zeros(2 * P)]
    c = np.r_[np.ones(n), np.full(n, 1.2), costo, costo, np.full(P, SUAVE)]
    del_tranvia = np.isin(nodos, np.unique(np.concatenate([f[0] for f, w in zip(filas, costo) if w == 50.0])))
    topes = np.where(del_tranvia, TRAM, SUBE), np.where(del_tranvia, TRAM, BAJA)
    r = linprog(c, A_ub=M, b_ub=b, bounds=[(0, t) for t in np.r_[topes[0], topes[1]]] + [(0, None)] * (2 * m + P), method="highs")
    assert r.status == 0, r.message
    delta = r.x[:n] - r.x[n:2 * n]
    plano = plano.copy()
    plano[nodos] += np.round(delta * 16) / 16
    u = np.round(plano.reshape(alto, ancho) * 16).astype("u2")
    Image.fromarray(np.dstack([u >> 8, u & 255, np.zeros_like(u)]).astype("u1")).save(ruta, optimize=True)
    k = np.abs(delta) > 0.1
    print(f"relieve amoldado: {int(k.sum())} puntos, sube máx {delta.max():.1f} m, baja máx {-delta.min():.1f} m, "
          f"media de los tocados {np.abs(delta[k]).mean() if k.any() else 0:.1f} m")
    at = np.argsort(delta)
    for i in (*at[:4], *at[-4:]):
        k_, c_ = divmod(int(nodos[i]), ancho)
        print(f"   {delta[i]:+.1f} m en {rio.B1 - k_ / (alto - 1) * R.ALTO / rio.KZ:.5f},{rio.L0 + c_ / (ancho - 1) * R.ANCHO / rio.KX:.5f}")
    viol = np.maximum(A @ delta + ya - hi, lo - A @ delta - ya).clip(0)
    cual = np.array(costo)
    print("   holgura: tranvía max %.2f m de desnivel en 25 m, %d filas; tren max %.1f m, %d filas" % (viol[cual == 50].max(), (viol[cual == 50] > .1).sum(), viol[cual == 9].max(), (viol[cual == 9] > 1).sum()))
    return delta


if __name__ == "__main__":
    aplicar(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2])
