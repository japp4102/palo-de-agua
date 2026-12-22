"""Horario compacto del sistema Metro para la escena: docs/geo/metro.json.

Fuentes: GTFS 2025 de los datos abiertos del Metro de Medellin (salidas, orden de paradas y trazado de los buses) y
OpenStreetMap (trazado de trenes, tranvia y cables). Uso: python geo/metro_datos.py [CARPETA_FUENTES]
(por defecto, la carpeta que contiene al repositorio)

El GTFS pone 3 segundos de parada en todas partes. En las lineas A, B y T eso acorta el viaje (A: 27 min) y ademas los
recorridos parciales de la A traen otros tiempos. Aqui se usa el tiempo de marcha del recorrido completo y se reparte la
parada para que el total de lo que dicen las horas por estacion del sitio del Metro (diciembre de 2026).
"""
import collections, csv, io, json, math, sys, zipfile
from pathlib import Path

FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent.parent
SALIDA = Path(__file__).resolve().parent.parent / "docs" / "geo" / "metro.json"
KX, KZ = 110600.0, 111200.0
TOTAL = {"LA": 37.5, "LB": 10.5, "TA": 17.8}          # minutos de punta a punta
LINEAS = [("LA", "A", "Línea A", "tren", "0960A7"), ("LB", "B", "Línea B", "tren", "F18F06"), ("TA", "T", "Tranvía de Ayacucho", "tranvia", "00933E"),
          ("LH", "H", "Cable H", "cable", "E5097E"), ("LJ", "J", "Cable J", "cable", "FECC0B"), ("LK", "K", "Cable K", "cable", "CBD308"),
          ("LL", "L", "Cable L (Arví)", "cable", "A36A18"), ("LM", "M", "Cable M", "cable", "7030A0"), ("LP", "P", "Cable P (Picacho)", "cable", "E20026"),
          ("L1", "1", "Metroplús 1", "bus", "007385"), ("L2", "2", "Metroplús 2", "bus", "19C2DC"), ("LO", "O", "Línea O", "bus", "E5807B")]
NOMBRES = dict(p.split(":") for p in """NIQ:Niquía;BEO:Bello;MAD:Madera;ACE:Acevedo;TRI:Tricentenario;CAR:Caribe;UNI:Universidad;HOS:Hospital;PRA:Prado;BER:Parque Berrío;SAA:San Antonio;ALP:Alpujarra;XPO:Exposiciones;IND:Industriales;POB:Poblado;CAT:Aguacatala;AYU:Ayurá;ENV:Envigado;ITA:Itagüí;BAN:Sabaneta;STA:La Estrella;JAV:San Javier;LUC:Santa Lucía;FLO:Floresta;EST:Estadio;SAM:Suramericana;CIS:Cisneros;SAB:San Antonio;SAT:San Antonio;JOS:San José;PAG:Pabellón del Agua EPM;BIT:Bicentenario;BUA:Buenos Aires;MIR:Miraflores;LOY:Loyola;ALE:Alejandro Echavarría;ORI:Oriente;UDM:Universidad de Medellín;LPE:Los Alpes;PAL:La Palma;BEL:Parque Belén;ROS:Rosales;FAT:Fátima;NUT-A:Nutibara;NUT-B:Nutibara;INDA:Industriales;INDB:Industriales;PLM:Plaza Mayor;CIB:Cisneros;MIN:Minorista;CHG:Chagualo;UDA:Ruta N - U. de A.;HOB:Hospital;PED:San Pedro;PVE-A:Palos Verdes;PVE-B:Palos Verdes;GAR:Gardel;MAR:Manrique;ESM:Las Esmeraldas;LIN:Berlín;ARA:Parque Aranjuez;BCO-A:Barrio Colombia;PES-A:Perpetuo Socorro;COL-A:Barrio Colón;SJO-A:San José;PLA-A:La Playa;CAD-A:Catedral;PRC-A:Prado;PVE-BN:Palos Verdes;PRC-B:Prado;CAD-B:Catedral;PLA-B:La Playa;SJO-B:San José;COL-B:Barrio Colón;PES-B:Perpetuo Socorro;BCO-B:Barrio Colombia;ITCA:Caribe;CUN:Cementerio Universal;COR:Córdoba;PIL:Pilarica;CIU:Ciudadela Universitaria;FAM:Facultad de Minas;LCO:Los Colores;CAL:Calasanz;IFLO:Floresta;LPI:Los Pinos;LAU:Laureles;GEM:Santa Gema;ABU:Villa de Aburrá;IPAL:La Palma;JAV-J:San Javier;JUAN-XXIII:Juan XXIII;VAL:Vallejuelos;AUR:La Aurora;ACE-K:Acevedo;AND:Andalucía;POP:Popular;DOM:Santo Domingo;ORI-H:Oriente;TOR:Las Torres;VIS:Villa Sierra;MIR-M:Miraflores;PIN:El Pinal;13NOV:Trece de Noviembre;DOM-L:Santo Domingo;ARV:Arví;ACEP:Acevedo;SEN:SENA;OCT:Doce de Octubre;PRO:El Progreso""".split(";"))
SERVICIO = {"Laboral": 0, "Sabado": 1, "Domingo-Festivo": 2}

m = lambda p: (p[1] * KX, p[0] * KZ)
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
seg = lambda h: sum(int(a) * b for a, b in zip(h.split(":"), (3600, 60, 1)))
z = zipfile.ZipFile(FUENTES / "_fuentes-metro" / "gtfs-2025.zip")
def tabla(n):
    for x in csv.DictReader(io.TextIOWrapper(z.open(f"GTFS-2025/{n}.txt"), "utf-8-sig")):
        yield {k: (v or "").strip() for k, v in x.items() if k}


def trazos_osm():
    """Une los tramos de cada relacion en el orden en que se recorren."""
    r = collections.defaultdict(list)
    for e in json.load(open(FUENTES / "_fuentes-osm" / "metro" / "rutas.json", encoding="utf8"))["elements"]:
        c = []
        for w in (w for w in e["members"] if w["type"] == "way" and w.get("geometry") and w.get("role") in ("", "forward", "backward")):
            g = [(p["lat"], p["lon"]) for p in w["geometry"]]
            if c:
                if len(c) and min(dist(m(c[-1]), m(g[0])), dist(m(c[-1]), m(g[-1]))) > 30 > min(dist(m(c[0]), m(g[0])), dist(m(c[0]), m(g[-1]))):
                    c.reverse()
                if dist(m(c[-1]), m(g[-1])) < dist(m(c[-1]), m(g[0])):
                    g.reverse()
                assert dist(m(c[-1]), m(g[0])) < 30, (e["id"], "corte")
            c += [p for p in g if not c or p != c[-1]]
        r["TA" if e["tags"]["ref"] == "T-A" else "L" + e["tags"]["ref"]].append(c)
    return r


def limpiar(c):
    """Quita puntos sueltos: los que quedan a mas de 1,5 km de los dos vecinos (el trazo de la linea 1 trae uno)."""
    return [p for i, p in enumerate(c) if not (0 < i < len(c) - 1 and dist(m(p), m(c[i - 1])) > 1500 and dist(m(p), m(c[i + 1])) > 1500)]


def ubicar(linea, est):
    """Metros a lo largo del trazo de cada parada, siempre hacia adelante. Devuelve (metros, peor desvio)."""
    p = [m(q) for q in linea]
    ac = [0.0]
    for a, b in zip(p, p[1:]):
        ac.append(ac[-1] + dist(a, b))
    opciones = []
    for e in est:
        o = []
        for i, (a, b) in enumerate(zip(p, p[1:])):
            l = dist(a, b)
            if l:
                t = max(0, min(1, ((e[0] - a[0]) * (b[0] - a[0]) + (e[1] - a[1]) * (b[1] - a[1])) / l**2))
                o.append((dist(e, (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))), ac[i] + t * l))
        d0 = min(o)[0]
        opciones.append([(d, k) for d, k in o if d < d0 + 60])
    mejor = {k: (d**2, [k]) for d, k in opciones[0]}          # camino mas corto con metros crecientes
    for o in opciones[1:]:
        nuevo = {}
        for d, k in o:
            c = min(((v[0], v[1]) for q, v in mejor.items() if q < k - 20), default=None, key=lambda v: v[0])
            if c and (k not in nuevo or c[0] + d**2 < nuevo[k][0]):
                nuevo[k] = (c[0] + d**2, c[1] + [k])
        mejor = nuevo
        assert mejor, "sin orden"
    s = min(mejor.values(), key=lambda v: v[0])[1]
    return s, max(min(d for d, k in o if abs(k - q) < 0.01) for o, q in zip(opciones, s)), ac[-1]


def main():
    viaje = {x["trip_id"]: x for x in tabla("trips")}
    par = {x["stop_id"]: (float(x["stop_lat"]), float(x["stop_lon"])) for x in tabla("stops")}
    formas = collections.defaultdict(list)
    for x in tabla("shapes"):
        formas[x["shape_id"]].append((int(x["shape_pt_sequence"]), float(x["shape_pt_lat"]), float(x["shape_pt_lon"])))
    horas = collections.defaultdict(list)
    for x in tabla("stop_times"):
        horas[x["trip_id"]].append((int(x["stop_sequence"]), x["stop_id"], seg(x["arrival_time"]), seg(x["departure_time"])))
    grupos = collections.defaultdict(list)
    for t, h in horas.items():
        h.sort()
        v = viaje[t]
        grupos[v["route_id"], int(v["direction_id"]), SERVICIO[v["service_id"]], tuple(q[1] for q in h)].append((h[0][3], tuple(b[2] - a[3] for a, b in zip(h, h[1:])), v["shape_id"]))
    osm, ids = trazos_osm(), [l[0] for l in LINEAS]
    est, trazos, lugar, viajes, altos = [], [], {}, [], []
    puentes = [[m((p["lat"], p["lon"])) for p in e["geometry"]] for e in json.load(open(FUENTES / "_fuentes-osm" / "metro" / "vias.json", encoding="utf8"))["elements"] if e["tags"].get("bridge")]
    def cerca(q, w):
        for a, b in zip(w, w[1:]):
            l2 = dist(a, b) ** 2
            u = max(0, min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / l2)) if l2 else 0
            if dist(q, (a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]))) < 9:
                return True
        return False
    nest = {}
    def estacion(k):
        if k not in nest:
            nest[k] = len(est)
            est.append([NOMBRES[k], round(par[k][0], 5), round(par[k][1], 5)])
        return nest[k]
    base = {}
    for l in ids:
        for d in (0, 1):
            g = [(len(k[3]), len(v), k[3], v) for k, v in grupos.items() if k[0] == l and k[1] == d]
            _, _, paradas, v = max(g, key=lambda q: q[:2])
            marcha = v[0][1]
            assert all(x[1] == marcha for x in v)
            n = len(paradas)
            parada = 3
            if l in TOTAL:               # lo que falta es parada, hasta 40 s; si sobra (tranvia), marcha mas lenta
                parada = min(40, (TOTAL[l] * 60 - sum(marcha)) / (n - 2))
                f = (TOTAL[l] * 60 - parada * (n - 2)) / sum(marcha)
                marcha = [q * f for q in marcha]
            if l[1] in "12O":            # buses: 8 s de parada que salen del tiempo de marcha
                parada, marcha = 8, [max(q - 5, q * 0.6) for q in marcha]
            assert 0 < parada < 60, (l, parada)
            e = [m(par[k]) for k in paradas]
            if osm.get(l):
                c = min(osm[l] + [q[::-1] for q in osm[l]], key=lambda c: dist(m(c[0]), e[0]) + dist(m(c[-1]), e[-1]))
            else:
                c = limpiar([(a, b) for _, a, b in sorted(formas[v[0][2]])])
                if dist(m(c[0]), e[0]) > dist(m(c[-1]), e[0]):
                    c.reverse()
            k, desvio, largo = ubicar(c, e)
            vel = max((b - a) / t * 3.6 for a, b, t in zip(k, k[1:], marcha))
            print(l, d, f"{n} paradas, {largo / 1000:.1f} km, desvio max {desvio:.0f} m, parada {parada:.0f} s, total {(sum(marcha) + parada * (n - 2)) / 60:.1f} min, tramo mas rapido {vel:.0f} km/h")
            base[l, d] = {q: i for i, q in enumerate(paradas)}, k, marcha, parada
            plano, ya = [], (0, 0)
            for a, b in c:
                q = (round(a * 1e5), round(b * 1e5))
                plano += [q[0] - ya[0], q[1] - ya[1]]
                ya = q
            lugar[l, d] = len(trazos)
            altos.append([i for i, q in enumerate(c) if any(cerca(m(q), w) for w in puentes)] if l in ("LA", "LB", "TA") else [])
            trazos.append(plano)
    # Las salidas parciales de los trenes se pensaron para otro tiempo de viaje. Si al corregirlo una queda a menos de
    # 100 s de otro tren en su estacion de origen, se corre al centro del hueco (nunca mas de 3 minutos).
    corridas = []
    for l in ("LA", "LB", "TA"):
        for d in (0, 1):
            idx, k, marcha, parada = base[l, d]
            hasta = [0]
            for i, q in enumerate(marcha):
                hasta.append(hasta[-1] + q + (parada if i else 0))
            for s in (0, 1, 2):
                g = [(p, i) for (l2, d2, s2, p), v in grupos.items() if (l2, d2, s2) == (l, d, s) for i in range(len(v))]
                eje = lambda p, x: x - hasta[idx[p[0]]] - (parada if idx[p[0]] else 0)     # hora equivalente en la cabecera
                fijos = []
                for h, p, i in sorted((eje(p, grupos[l, d, s, p][i][0]), p, i) for p, i in g if len(p) == len(idx)):
                    if fijos and h - fijos[-1] < 45:          # el GTFS repite algunas salidas completas a la misma hora
                        corridas.append(None)
                        grupos[l, d, s, p][i] = None
                    else:
                        fijos.append(h)
                for p, i in sorted((q for q in g if len(q[0]) < len(idx)), key=lambda q: eje(q[0], grupos[l, d, s, q[0]][q[1]][0])):
                    x = grupos[l, d, s, p][i]
                    h = eje(p, x[0])
                    if min(abs(h - f) for f in fijos) < 100:
                        huecos = [((a + b) / 2, b - a) for a, b in zip(fijos, fijos[1:]) if b - a >= 200 and abs((a + b) / 2 - h) <= 180]
                        if not huecos:
                            corridas.append(None)
                            grupos[l, d, s, p][i] = None
                            continue
                        n2 = round(min(huecos, key=lambda q: abs(q[0] - h))[0])
                        corridas.append(n2 - h)
                        grupos[l, d, s, p][i] = (round(x[0] + n2 - h), *x[1:])
                        h = n2
                    fijos = sorted(fijos + [h])
    grupos = {k: [x for x in v if x] for k, v in grupos.items()}
    grupos = {k: v for k, v in grupos.items() if v}
    quitadas = corridas.count(None)
    print("parciales corridas", len(corridas) - quitadas, "max", max((abs(x) for x in corridas if x is not None), default=0), "s; repetidas o sin hueco, quitadas", quitadas)
    for (l, d, s, paradas), v in sorted(grupos.items(), key=lambda q: (ids.index(q[0][0]), q[0][1:])):
        idx, k, marcha, parada = base[l, d]
        if all(q in idx for q in paradas) and [idx[q] for q in paradas] == list(range(idx[paradas[0]], idx[paradas[-1]] + 1)):
            i0 = idx[paradas[0]]
            km, mar = k[i0:i0 + len(paradas)], marcha[i0:i0 + len(paradas) - 1]
        else:                                                    # recorrido con otras paradas: se ubica aparte
            forma = limpiar([(a, b) for _, a, b in sorted(formas[v[0][2]])])
            km, desvio, _ = ubicar(forma, [m(par[q]) for q in paradas])
            mar = [max(q - 5, q * 0.6) for q in v[0][1]]
            print("  aparte", l, d, s, paradas[0], ">", paradas[-1], len(paradas), f"desvio {desvio:.0f} m")
        llega, t = [0], 0
        for i, q in enumerate(mar):
            t += q + (parada if i else 0)
            llega.append(round(t))
        sale = sorted(x[0] for x in v)
        rle = [sale[0]]
        for a, b in zip(sale, sale[1:]):
            if len(rle) > 1 and rle[-2] == b - a:
                rle[-1] += 1
            else:
                rle += [b - a, 1]
        viajes.append([ids.index(l), lugar[l, d], s, [estacion(q) for q in paradas], [round(q) for q in km], llega, round(parada), rle])
    D = {"vigencia": "2025-12-31", "lineas": [list(l[1:]) for l in LINEAS], "estaciones": est, "trazos": trazos, "altos": altos, "viajes": viajes}
    SALIDA.write_text(json.dumps(D, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    import gzip
    print(len(est), "estaciones,", len(viajes), "recorridos,", SALIDA.stat().st_size, "bytes,", len(gzip.compress(SALIDA.read_bytes())), "comprimido")
    n = 0
    for v in viajes:                                             # comprobacion: las salidas se recuperan completas
        n += 1 + sum(v[7][2::2])
    assert n == len(viaje) - quitadas, (n, len(viaje), quitadas)
    print("salidas", n)


main()
