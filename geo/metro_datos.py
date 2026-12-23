"""Horario compacto del sistema Metro para la escena: docs/geo/metro.json.

Fuentes: GTFS 2025 de los datos abiertos del Metro de Medellin (salidas, orden de paradas y trazado de los buses) y
OpenStreetMap (trazado de trenes, tranvia y cables, y las calles a las que se ajustan los buses).
Uso: python geo/metro_datos.py [CARPETA_FUENTES [perfil.png]]
(por defecto, la carpeta que contiene al repositorio)

El GTFS pone 3 segundos de parada en todas partes. En las lineas A, B y T eso acorta el viaje (A: 27 min) y ademas los
recorridos parciales de la A traen otros tiempos. Aqui se usa el tiempo de marcha del recorrido completo y se reparte la
parada para que el total de lo que dicen las horas por estacion del sitio del Metro (diciembre de 2026).
"""
import collections, csv, heapq, io, json, math, struct, sys, zipfile
from pathlib import Path

from rasante import grafica, rasante

FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent.parent
SALIDA = Path(__file__).resolve().parent.parent / "docs" / "geo" / "metro.json"
KX, KZ = 110600.0, 111200.0
TOTAL = {"LA": 37.5, "LB": 10.5, "TA": 17.8}          # minutos de punta a punta
PASO, CERCA, PREFIERE = 25, 35, 25                     # buses: metros entre muestras, radio para buscar calle y metros de calle
# comun que pesan como un punto de costo frente al carril del Metroplus
MEDIA = {1: 3.2, 2: 5.0, 3: 7.5}                      # media calzada que cabe en cada código de calle, en metros (mediaCalzada de docs/metro.js)
ARRIMA, CABE = 6.0, 1.3                               # buses: lo más que se corre un punto para entrar a la calzada, y medio bus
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


class Calles:
    """Las calles de OSM: las que se dibujan (las mismas de escena_datos.py) y la red por donde puede ir un bus."""

    def __init__(self):
        vias = {}
        for a in ("calles.json", "occidente/calles-1.json", "occidente/calles-2.json"):
            for e in json.load(open(FUENTES / "_fuentes-osm" / a, encoding="utf8"))["elements"]:
                vias[e["id"]] = e
        self.dibujo, self.red, self.sale, self.arcos = collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(list), []
        for e in vias.values():
            g = e["tags"]
            t = g["highway"]
            if t in ("footway", "path", "steps", "cycleway", "proposed", "construction", "corridor"):
                continue
            sentido = g.get("oneway") or ("yes" if g.get("junction") in ("roundabout", "circular") else "no")
            doble = sentido not in ("yes", "-1")
            p = [(n, m((q["lat"], q["lon"]))) for n, q in zip(e["nodes"], e["geometry"]) if q]
            if sentido == "-1":
                p.reverse()
            for (na, a), (nb, b) in zip(p, p[1:]):
                if t in ("pedestrian", "platform", "track", "elevator", "ladder", "bridleway", "raceway", "rest_area") or a == b:
                    continue
                # En OSM parte del carril del Metroplus no es highway=busway sino service: se reconoce por el nombre.
                carril = t == "busway" or g.get("name") == "Metroplús"
                peso = 0.6 if carril else 1.5 if t == "service" else 1.0
                for u, v, pu, pv in [(na, nb, a, b)] + ([(nb, na, b, a)] if doble else []):
                    k = len(self.arcos)
                    self.arcos.append((u, v, pu, pv, dist(pu, pv), peso))
                    self.sale[u].append(k)
                    self._poner(self.red, pu, pv, k)
        # La calzada, tal como se dibuja: docs/geo/vias (lo escribe calles_pintadas.py), con la cuenta de mediaDe en calle.js.
        vistos = set()
        for f in sorted((SALIDA.parent / "vias").glob("*.bin")):
            b = f.read_bytes()
            for q in struct.iter_unpack("<4HBBH", b):
                if q in vistos or q[4] & 7 == 7:
                    continue
                vistos.add(q)
                x0, z0, x1, z1 = [(q[k] + (q[6] >> 4 * k & 15) / 16) / 65535 * (.72 * KX if k % 2 == 0 else .63 * KZ) for k in range(4)]
                a, c = (x0 - 75.92 * KX, 6.62 * KZ - z0), (x1 - 75.92 * KX, 6.62 * KZ - z1)
                hw, berma = q[5] / 8, (1.8, 1.0, .7, .7, .7, .7)[q[4] & 7]
                media = hw * (hw * 1.35 + berma) / (hw + berma)
                clase = 3 if media >= MEDIA[3] else 2 if media >= MEDIA[2] else 1
                if a != c:
                    self._poner(self.dibujo, a, c, (a, c, media, clase, not q[4] & 8))

    def arrimar(self, q):
        """El punto, corrido hacia el eje de la calle más cercana si el bus no cabía entero en ninguna calzada."""
        mejor = None
        for u, v, media, _, _ in self.dibujo.get((int(q[0] // 100), int(q[1] // 100)), ()):
            x = proyectar(q, u, v)[0]
            d, cabe = dist(q, x), max(.3, media - CABE)
            if d <= cabe:
                return q
            if d - cabe <= ARRIMA and (not mejor or d - cabe < mejor[0]):
                mejor = (d - cabe, x[0] + (q[0] - x[0]) * cabe / d, x[1] + (q[1] - x[1]) * cabe / d)
        return mejor[1:] if mejor else q

    @staticmethod
    def _poner(rejilla, a, b, cosa):
        for i in range(int(min(a[0], b[0]) // 100) - 1, int(max(a[0], b[0]) // 100) + 2):
            for j in range(int(min(a[1], b[1]) // 100) - 1, int(max(a[1], b[1]) // 100) + 2):
                rejilla[i, j].append(cosa)

    def codigo(self, a, b):
        """0 si el pedazo a-b se sale de la calzada dibujada; si no, clase de la calle (1 a 3), mas 3 si es de doble sentido."""
        peor = 0
        n = max(1, math.ceil(dist(a, b) / 3))
        for i in range(n + 1):
            q = (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
            hay = [(dist(q, proyectar(q, u, v)[0]), media, clase, doble) for u, v, media, clase, doble in self.dibujo.get((int(q[0] // 100), int(q[1] // 100)), ())]
            dentro = [(d / media, clase + 3 * doble) for d, media, clase, doble in hay if d <= media]
            if not dentro:
                return 0
            c = min(dentro)[1]
            if not peor or (c - 1) % 3 < (peor - 1) % 3 or ((c - 1) % 3 == (peor - 1) % 3 and c > peor):
                peor = c                                      # manda la mas angosta, y en empate la de doble sentido
        return peor

    def ruta(self, desde, hasta, tope):
        """Camino mas barato del arco `desde` al arco `hasta` sin voltearse en U: (metros, costo, puntos intermedios)."""
        u0, v0 = self.arcos[desde][:2]
        cola, visto = [(0.0, 0.0, desde, ())], set()
        while cola:
            costo, largo, k, pasos = heapq.heappop(cola)
            if k in visto:
                continue
            visto.add(k)
            u, v = self.arcos[k][:2]
            for s in self.sale[v]:
                if self.arcos[s][1] == u:
                    continue
                if s == hasta:
                    return largo, costo, [self.arcos[q][2] for q in pasos + (s,)]
                l = largo + self.arcos[s][4]
                if l <= tope and s not in visto:
                    heapq.heappush(cola, (costo + self.arcos[s][4] * self.arcos[s][5], l, s, pasos + (s,)))
        return None


def proyectar(q, a, b):
    """Punto de a-b mas cercano a q, y en que parte del tramo cae (0 a 1)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = max(0.0, min(1.0, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) if l2 else 0.0
    return (a[0] + dx * t, a[1] + dy * t), t


def sin_regresos(p, paradas):
    """Quita uno a uno los puntos donde el recorrido se regresa, salvo los que una parada necesita (quedaria a mas de 40 m).
    Sirve para la forma del GTFS, que trae puntos fuera de orden, y para el trazo ya ajustado."""
    p, i = list(p), 1
    while i < len(p) - 1:
        a, b, c = p[i - 1], p[i], p[i + 1]
        v, w = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
        regresa = v[0] * w[0] + v[1] * w[1] < -0.7 * math.hypot(*v) * math.hypot(*w)
        resto = p[:i] + p[i + 1:]
        if regresa and all(dist(b, q) > 80 or min(dist(q, proyectar(q, x, y)[0]) for x, y in zip(resto, resto[1:])) <= 40 for q in paradas):
            p, i = resto, max(1, i - 1)
        else:
            i += 1
    return p


def emparejar(calles, forma, paradas):
    """Ajusta la forma del GTFS (lat, lon) a las calles: el recorrido que menos cuesta, punto a punto cada PASO metros
    (modelo oculto de Markov). Cuesta alejarse de la forma, rodear y salirse de la red; el busway cuesta menos."""
    p = [m(q) for q in forma]
    p = sin_regresos(p, paradas)
    muestras = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, math.ceil(dist(a, b) / PASO))
        muestras += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1) if a != b]
    capas = []
    for i, q in enumerate(muestras):
        a, b = muestras[max(0, i - 2)], muestras[min(len(muestras) - 1, i + 2)]
        rumbo = math.atan2(b[1] - a[1], b[0] - a[0])
        cand = []
        for k in calles.red.get((int(q[0] // 100), int(q[1] // 100)), ()):
            u, v, pu, pv, largo, peso = calles.arcos[k]
            x, t = proyectar(q, pu, pv)
            d = dist(q, x)
            giro = abs((math.atan2(pv[1] - pu[1], pv[0] - pu[0]) - rumbo + math.pi) % (2 * math.pi) - math.pi)
            if d <= CERCA and giro < math.radians(100):
                cand.append(((d * (0.6 if peso < 1 else 1) / 8) ** 2 + (giro / 1.2) ** 2, k, t, x))
        cand = sorted(cand)[:8]
        cand.append(((CERCA / 8) ** 2 + 3, None, 0, q))        # fuera de la red: se queda la forma del GTFS
        capas.append(cand)
    costo = [c[0] for c in capas[0]]
    atras = []
    for i in range(1, len(capas)):
        recto = dist(muestras[i - 1], muestras[i])
        nuevo, fila = [], []
        for e, k, t, x in capas[i]:
            mejor = (1e18, 0, [])
            for j, (_, k0, t0, x0) in enumerate(capas[i - 1]):
                if costo[j] >= mejor[0]:
                    continue
                via = []
                if k is None or k0 is None:
                    paso = 0 if k is None and k0 is None else abs(dist(x0, x) - recto) / 5 + 4
                elif k == k0 and t >= t0 - 8 / max(1, calles.arcos[k][4]):
                    largo = max(0, t - t0) * calles.arcos[k][4]
                    paso = abs(largo - recto) / 6 + largo * (calles.arcos[k][5] - 0.6) / PREFIERE
                else:
                    r = calles.ruta(k0, k, 3 * PASO + 60)
                    if not r:
                        continue
                    antes, ahora = (1 - t0) * calles.arcos[k0][4], t * calles.arcos[k][4]
                    paso = abs(r[0] + antes + ahora - recto) / 6 + (r[1] - 0.6 * r[0] + antes * (calles.arcos[k0][5] - 0.6) + ahora * (calles.arcos[k][5] - 0.6)) / PREFIERE
                    via = r[2]
                if costo[j] + paso < mejor[0]:
                    mejor = (costo[j] + paso, j, via)
            nuevo.append(mejor[0] + e)
            fila.append(mejor[1:])
        costo = nuevo
        atras.append(fila)
    j = min(range(len(costo)), key=costo.__getitem__)
    camino = []
    for i in range(len(capas) - 1, -1, -1):
        _, k, _, x = capas[i][j]
        camino.append((x, k is None))
        if i:
            j, via = atras[i - 1][j]
            camino += [(q, False) for q in reversed(via)]
    camino.reverse()
    # Lo que quedo fuera de la red se suaviza con sus vecinos (promedio de 5 puntos).
    suave = [x if not fuera else tuple(sum(camino[k][0][c] for k in range(max(0, i - 2), min(len(camino), i + 3))) / (min(len(camino), i + 3) - max(0, i - 2)) for c in (0, 1))
             for i, (x, fuera) in enumerate(camino)]
    # Sin devolverse. Los puntos pegados se juntan antes para que un giro corto no se esconda entre ellos.
    limpio = []
    for q in suave:
        if not limpio or dist(q, limpio[-1]) >= 3:
            limpio.append(q)
    return [(y / KZ, x / KX) for x, y in sin_regresos(limpio, paradas)]


def calzada(calles, c, paradas):
    """Redondea el trazo del bus, lo parte en pedazos de 20 m o menos, marca cada uno con su calle y quita lo que sobra."""
    r = []
    for a, b in zip(c, c[1:]):
        n = max(1, math.ceil(dist(m(a), m(b)) / 20))
        r += [(round((a[0] + (b[0] - a[0]) * i / n) * 1e5), round((a[1] + (b[1] - a[1]) * i / n) * 1e5)) for i in range(n)]
    r.append((round(c[-1][0] * 1e5), round(c[-1][1] * 1e5)))
    corridos = [calles.arrimar(m((a / 1e5, b / 1e5))) for a, b in r]
    r = [(round(z / KZ * 1e5), round(x / KX * 1e5)) for x, z in corridos]
    r = [q for i, q in enumerate(r) if not i or q != r[i - 1]]
    xy = [m((a / 1e5, b / 1e5)) for a, b in r]
    cod = [calles.codigo(a, b) for a, b in zip(xy, xy[1:])]
    quedan, i = [0], 0
    while i < len(cod):
        j = i + 1                                   # estira mientras sea la misma calle y la recta no se aparte 0,8 m
        while j < len(cod) and cod[j] == cod[i] and dist(xy[i], xy[j + 1]) <= 60 and all(dist(xy[k], proyectar(xy[k], xy[i], xy[j + 1])[0]) < 0.8 for k in range(i + 1, j + 1)) and calles.codigo(xy[i], xy[j + 1]) == cod[i]:
            j += 1
        quedan.append(j)
        i = j
    fin = sin_regresos([xy[k] for k in quedan], paradas)         # al simplificar puede aparecer otro regreso
    r = [r[k] for k in quedan if xy[k] in fin]
    xy = [m((a / 1e5, b / 1e5)) for a, b in r]
    return [(a / 1e5, b / 1e5) for a, b in r], [calles.codigo(a, b) for a, b in zip(xy, xy[1:])]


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
    est, trazos, lugar, viajes = [], [], {}, []
    nest = {}
    def estacion(k):
        if k not in nest:
            nest[k] = len(est)
            est.append([NOMBRES[k], round(par[k][0], 5), round(par[k][1], 5)])
        return nest[k]
    base = {}
    calles, con_calle = Calles(), []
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
                # Con las dos relaciones de OSM, cada sentido va por su propia via; con una sola, la vuelta es la ida al reves.
                c = min(osm[l] if len(osm[l]) > 1 and l in TOTAL else osm[l] + [q[::-1] for q in osm[l]], key=lambda c: dist(m(c[0]), e[0]) + dist(m(c[-1]), e[-1]))
            else:
                c = limpiar([(a, b) for _, a, b in sorted(formas[v[0][2]])])
                if dist(m(c[0]), e[0]) > dist(m(c[-1]), e[0]):
                    c.reverse()
            cod = []
            if l[1] in "12O":            # buses: la forma del GTFS se ajusta a las calles
                c, cod = calzada(calles, emparejar(calles, c, e), e)
                sin = sum(dist(m(a), m(b)) for a, b, x in zip(c, c[1:], cod) if not x)
                print(l, d, f"sin calle dibujada {sin:.0f} m")
            rle2 = []
            for x in cod:
                if rle2 and rle2[-2] == x:
                    rle2[-1] += 1
                else:
                    rle2 += [x, 1]
            con_calle.append(rle2)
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
            if ids.index(l) >= ids.index("L1"):                  # el bus se dibuja sobre el trazo ajustado
                q = trazos[lugar[l, d]]
                forma = [(sum(q[0:i + 1:2]) / 1e5, sum(q[1:i + 2:2]) / 1e5) for i in range(0, len(q), 2)]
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
    D = {"vigencia": "2025-12-31", "lineas": [list(l[1:]) for l in LINEAS], "estaciones": est, "trazos": trazos, "calzada": con_calle, "viajes": viajes}
    D["rasante"], D["pilas"], cifras = rasante(D, FUENTES, MEDIA)
    for l, c in cifras.items():
        print(l, {k: v for k, v in c.items() if k != "_grafica"})
    if len(sys.argv) > 2:                                          # grafica del perfil de la linea A
        p = {}
        for v in viajes:
            if v[1] == 0:
                p.update({e: k for e, k in zip(v[3], v[4])})
        grafica(sys.argv[2], cifras["A"], [est[e][0] for e, _ in sorted(p.items(), key=lambda q: q[1])])
    SALIDA.write_text(json.dumps(D, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    import gzip
    print(len(est), "estaciones,", len(viajes), "recorridos,", SALIDA.stat().st_size, "bytes,", len(gzip.compress(SALIDA.read_bytes())), "comprimido")
    n = 0
    for v in viajes:                                             # comprobacion: las salidas se recuperan completas
        n += 1 + sum(v[7][2::2])
    assert n == len(viaje) - quitadas, (n, len(viaje), quitadas)
    print("salidas", n)


main()
