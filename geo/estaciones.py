"""Estaciones del sistema Metro para la escena: docs/geo/andenes.json.

Sale de _fuentes-metro/estaciones-modelo.json (posicion y largo medidos en OpenStreetMap; donde no habia anden ni huella,
supuestos). Forma, techo y color no vienen de aqui: son genericos y los pone la pagina (docs/escena/andenes.js).
Uso: python geo/estaciones.py [CARPETA_FUENTES]
"""
import json, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
FUENTES = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO.parent
M = json.loads((FUENTES / "_fuentes-metro" / "estaciones-modelo.json").read_text(encoding="utf8"))
punto = lambda e: [round(e["lat"], 6), round(e["lon"], 6)]
D = {
    "campos": {"tren": "linea, tipo, lat, lon, largo m, largo medido 1/0, nombre", "cable": "linea, lat, lon, largo m, ancho m, largo medido 1/0, nombre",
               "bus": "lat, lon, rumbo rad (atan2 dz,dx), largo m, ancho m, largo medido 1/0, nombre"},
    "tren": [[e["linea"], e["tipo"], *punto(e), e["largo"], int(e["confianza"]["largo"] == "M"), e["nombre"]] for e in M["estaciones"] if e["tipo"] != "T4"],
    "cable": [[e["linea"], *punto(e), e["largo"], e["ancho"], int(e["confianza"]["largo"] == "M"), e["nombre"]] for e in M["estaciones"] if e["tipo"] == "T4"],
    "bus": [[*punto(e), round(e["rumbo"], 4), e["largo"], e["ancho"], int(e["confianza"]["largo"] == "M"), e["nombre"]] for e in M["metroplus"]],
}
sal = REPO / "docs" / "geo" / "andenes.json"
sal.write_text(json.dumps(D, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
import gzip
print({k: (len(v), sum(x[-2] for x in v)) for k, v in D.items() if k != "campos"}, sal.stat().st_size, "bytes,", len(gzip.compress(sal.read_bytes())), "comprimido")
