"""Escribe docs/geo/vias/*.bin: los tramos de calle que se pintan sobre el suelo.

Cada tramo trae el ancho y el sentido reales de OpenStreetMap, con las mismas reglas que las vías en 3D (vias3d.atributos),
para que las dos se dibujen iguales. Donde la vía también va en 3D el tramo lo dice, y el resto de ese eje usa la misma
planta suavizada cerca del empalme: así las dos se tocan en el mismo punto. Lo llama vias3d.py al final.

Registro de 12 bytes, sobre toda la caja: x0 z0 x1 z1 (u16), clase y marcas (u8), ancho en cuartos de metro (u8) y cuatro
medios bytes con la parte fina de cada coordenada (1/16 de paso, unos 8 cm).
"""
import json
from collections import Counter

import numpy as np

UNA, EN3D, SINRAYA, CRUCE_A, CRUCE_B = 8, 16, 32, 64, 128     # los 3 bits bajos son la clase de vias3d (0 troncal a 5 menor)
FUERA = {"footway", "path", "steps", "cycleway", "proposed", "construction", "corridor"}
SIN_CARROS = {"pedestrian", "track", "platform", "bridleway", "raceway", "rest_area", "ladder", "elevator"}
CUADROS = 24
VUELVE = 80.0                                        # m en que la calle pintada pasa de la planta suavizada a la del dato
TOLERA = .4                                          # m que un punto puede salirse de la recta sin guardarse


def grados(vias):
    """Cuántas puntas de vía para carros llegan a cada nodo: desde 3 es una intersección."""
    g = Counter()
    for e in vias.values():
        if e["tags"].get("highway") in FUERA | SIN_CARROS:
            continue
        n = e.get("nodes", [])
        for k, v in enumerate(n):
            g[v] += 1 if k in (0, len(n) - 1) else 2
    return g


def simple(p, fijo):
    """Índices que se guardan: los fijos y los que cambian la planta más de TOLERA."""
    guarda = [i for i in range(len(p)) if fijo[i]]
    pila = list(zip(guarda, guarda[1:]))
    while pila:
        a, b = pila.pop()
        if b - a < 2:
            continue
        d = p[b] - p[a]
        l2 = float(d @ d)
        q = p[a + 1:b] - p[a]
        t = np.clip(q @ d / l2, 0, 1) if l2 > 1e-9 else np.zeros(len(q))
        e = np.hypot(*(q - t[:, None] * d).T)
        k = int(e.argmax())
        if e[k] > TOLERA:
            guarda.append(a + 1 + k)
            pila += [(a, a + 1 + k), (a + 1 + k, b)]
    return sorted(guarda)


def escribir(salida, vistas, V, red=None, perfiles=()):
    """vistas: las vías que se pintan (id -> elemento de OpenStreetMap). V: el módulo vias3d."""
    W, H = V.ANCHO_M, V.ALTO_M
    g = grados(vistas)
    filas = []

    def poner(p, fijo, cruce, w, en3d):
        e = vistas[w]
        hw = e["tags"]["highway"]
        a = V.atributos(e) if hw in V.CLASES else None
        base = (V.CLASES[hw][0] if a else 5) | (UNA if a and a["sentido"] in ("yes", "-1") else 0) | (EN3D if en3d else 0)
        base |= 0 if a and hw != "service" else SINRAYA
        ancho = int(np.clip(round((a["ancho"] if a else 4.7) * 4), 8, 255))
        k = simple(p, fijo)
        for i, j in zip(k, k[1:]):
            q = (*p[i], *p[j])
            if p[i].tolist() != p[j].tolist() and all(0 <= v <= m for v, m in zip(q, (W, H, W, H))):
                filas.append((*q, base | (CRUCE_A if cruce[i] else 0) | (CRUCE_B if cruce[j] else 0), ancho))

    hechas = set()
    if red is not None:
        nodo = {v: n for n, v in red.nudo.items()}
        for (idx, tramos), f in zip(red.ejes, perfiles):
            s, si = f["s"], np.flatnonzero(~f["sobra"])
            lejos = np.full(len(s), np.inf)
            if len(si):
                c = np.searchsorted(s[si], s).clip(0, len(si) - 1)
                lejos = np.minimum(np.abs(s - s[si[c]]), np.abs(s - s[si[(c - 1).clip(0)]]))
            t = np.clip(1 - lejos / VUELVE, 0, 1)[:, None]          # en el empalme, la planta de la vía en 3D; lejos, la del dato
            p = red.orig[idx] + (red.xy[idx] - red.orig[idx]) * t * t * (3 - 2 * t)
            cruce = np.array([g.get(nodo.get(int(v)), 0) >= 3 for v in idx])
            k = 0
            while k < len(tramos):
                w = tramos[k][0]
                en3d = not (f["sobra"][k] or f["sobra"][k + 1])
                j = k
                while j < len(tramos) and tramos[j][0] == w and (not (f["sobra"][j] or f["sobra"][j + 1])) == en3d:
                    j += 1
                hechas.add(w)
                if w in vistas:
                    fijo = cruce[k:j + 1].copy()
                    fijo[[0, -1]] = True
                    poner(p[k:j + 1], fijo, cruce[k:j + 1], w, en3d)
                k = j
    for w, e in vistas.items():
        if w in hechas or e["tags"]["highway"] in FUERA:
            continue
        ok = [i for i, q in enumerate(e["geometry"]) if q]
        p = np.array([((e["geometry"][i]["lon"] - V.L0) * V.KX, (V.B1 - e["geometry"][i]["lat"]) * V.KZ) for i in ok])
        cruce = np.array([g.get(e["nodes"][i], 0) >= 3 for i in ok])
        fijo = cruce.copy()
        fijo[[0, -1]] = True
        poner(p, fijo, cruce, w, False)

    F = np.array(filas)
    q = np.zeros(len(F), dtype=[("p", "<u2", 4), ("k", "u1"), ("w", "u1"), ("fino", "<u2")])
    en = np.minimum(np.round(F[:, :4] / [W, H, W, H] * 65535 * 16).astype(np.int64), 65535 * 16 + 15)
    q["p"] = en >> 4
    q["fino"] = ((en & 15) << np.array([0, 4, 8, 12])).sum(1)
    q["k"], q["w"] = F[:, 4], F[:, 5]
    carpeta = salida / "vias"
    carpeta.mkdir(parents=True, exist_ok=True)
    for viejo in carpeta.glob("*.bin"):
        viejo.unlink()
    c = np.minimum(np.minimum(q["p"][:, :2], q["p"][:, 2:]).astype(int) * CUADROS // 65535, CUADROS - 1)
    c2 = np.minimum(np.maximum(q["p"][:, :2], q["p"][:, 2:]).astype(int) * CUADROS // 65535, CUADROS - 1)
    claves, peso = [], 0
    for z in range(CUADROS):
        for x in range(CUADROS):
            i = (c[:, 0] <= x) & (c2[:, 0] >= x) & (c[:, 1] <= z) & (c2[:, 1] >= z)
            if i.any():
                b = q[i].tobytes()
                (carpeta / f"{z}_{x}.bin").write_bytes(b)
                claves.append(f"{z}_{x}")
                peso += len(b)
    (carpeta / "indice.json").write_text(json.dumps({"nx": CUADROS, "nz": CUADROS, "cuadros": claves}, separators=(",", ":")), encoding="utf8")
    m = np.hypot(F[:, 2] - F[:, 0], F[:, 3] - F[:, 1])
    print(f"calles pintadas: {len(q)} tramos en {len(claves)} cuadros, {peso} bytes; {m[(q['k'] & EN3D) > 0].sum() / 1000:.0f} de {m.sum() / 1000:.0f} km también van en 3D")
