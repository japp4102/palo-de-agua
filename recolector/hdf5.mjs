// Lector minimo de HDF5 para los archivos GLM-L2-LCFA de GOES (NetCDF4). Sin dependencias:
// solo zlib de Node. No es un lector general: cubre lo que esos archivos usan (superbloque 2,
// cabeceras de objeto v2, grupos y atributos en monton fractal con arbol B v2, datos
// compactos, contiguos o en trozos con arbol B v1, filtros deflate, shuffle y fletcher32).
// Cualquier cosa distinta lanza ErrorHdf5 con su nombre: el archivo se cuenta como fallido
// y nunca se rellena con datos supuestos.
import { inflateSync } from 'node:zlib';

export class ErrorHdf5 extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorHdf5';
  }
}
const falla = (m) => {
  throw new ErrorHdf5(m);
};

const FIRMA = '\x89HDF\r\n\x1a\n';
const MAX_ELEMENTOS = 2_000_000; // un archivo de 20 s trae unos miles; mas es archivo danado

/** Suma de control de los metadatos de HDF5 (lookup3 de Bob Jenkins, valor inicial 0). */
export function lookup3(b) {
  const rot = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;
  let n = b.length;
  let a = (0xdeadbeef + n) >>> 0;
  let c = a;
  let bb = a;
  let i = 0;
  const palabra = (o) => ((b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16) | ((b[o + 3] ?? 0) << 24)) >>> 0;
  while (n > 12) {
    a = (a + palabra(i)) >>> 0;
    bb = (bb + palabra(i + 4)) >>> 0;
    c = (c + palabra(i + 8)) >>> 0;
    a = (a - c) >>> 0; a = (a ^ rot(c, 4)) >>> 0; c = (c + bb) >>> 0;
    bb = (bb - a) >>> 0; bb = (bb ^ rot(a, 6)) >>> 0; a = (a + c) >>> 0;
    c = (c - bb) >>> 0; c = (c ^ rot(bb, 8)) >>> 0; bb = (bb + a) >>> 0;
    a = (a - c) >>> 0; a = (a ^ rot(c, 16)) >>> 0; c = (c + bb) >>> 0;
    bb = (bb - a) >>> 0; bb = (bb ^ rot(a, 19)) >>> 0; a = (a + c) >>> 0;
    c = (c - bb) >>> 0; c = (c ^ rot(bb, 4)) >>> 0; bb = (bb + a) >>> 0;
    i += 12;
    n -= 12;
  }
  if (n === 0) return c >>> 0;
  const resto = Buffer.alloc(12);
  b.copy(resto, 0, i, i + n);
  a = (a + resto.readUInt32LE(0)) >>> 0;
  bb = (bb + resto.readUInt32LE(4)) >>> 0;
  c = (c + resto.readUInt32LE(8)) >>> 0;
  c = (c ^ bb) >>> 0; c = (c - rot(bb, 14)) >>> 0;
  a = (a ^ c) >>> 0; a = (a - rot(c, 11)) >>> 0;
  bb = (bb ^ a) >>> 0; bb = (bb - rot(a, 25)) >>> 0;
  c = (c ^ bb) >>> 0; c = (c - rot(bb, 16)) >>> 0;
  a = (a ^ c) >>> 0; a = (a - rot(c, 4)) >>> 0;
  bb = (bb ^ a) >>> 0; bb = (bb - rot(a, 14)) >>> 0;
  c = (c ^ bb) >>> 0; c = (c - rot(bb, 24)) >>> 0;
  return c >>> 0;
}

const bytesPara = (v) => {
  let n = 1;
  while (v >= 256 ** n) n += 1;
  return n;
};

/** Recorre un bloque de bytes de izquierda a derecha, sin salirse. */
class Cursor {
  constructor(b) {
    this.b = b;
    this.p = 0;
  }
  bytes(n) {
    if (n < 0 || this.p + n > this.b.length) falla('estructura cortada');
    const s = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return s;
  }
  u(n) {
    const s = this.bytes(n);
    let v = 0;
    for (let i = n - 1; i >= 0; i -= 1) v = v * 256 + s[i];
    return v;
  }
  /** Direccion de 8 bytes: null si es la direccion indefinida (todo en unos). */
  dir() {
    const s = this.bytes(8);
    if (s.every((x) => x === 0xff)) return null;
    const v = s.readUInt32LE(4) * 2 ** 32 + s.readUInt32LE(0);
    if (!Number.isSafeInteger(v)) falla('direccion imposible');
    return v;
  }
  saltar(n) {
    this.bytes(n);
  }
  get quedan() {
    return this.b.length - this.p;
  }
}

function tipoDato(c) {
  const inicio = c.p;
  const cv = c.u(1);
  const clase = cv & 0x0f;
  const bits = c.u(3);
  const tam = c.u(4);
  const t = { clase, tam, grande: false, conSigno: false, inicio };
  if (clase === 0) {
    t.grande = (bits & 1) === 1;
    t.conSigno = (bits & 8) === 8;
  } else if (clase === 1) t.grande = (bits & 1) === 1;
  return t;
}

function dimensiones(c) {
  const version = c.u(1);
  const rango = c.u(1);
  c.u(1); // banderas
  if (version === 1) c.saltar(5);
  else if (version === 2) c.u(1);
  else falla(`dataspace version ${version}`);
  const d = [];
  for (let i = 0; i < rango; i += 1) d.push(c.u(8));
  return d;
}

function valores(b, tipo, n) {
  const { clase, tam, grande, conSigno } = tipo;
  if (b.length < n * tam) falla('datos mas cortos que lo que dice el dataspace');
  const sal = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const o = i * tam;
    if (clase === 0 && tam <= 4) {
      sal[i] = conSigno ? (grande ? b.readIntBE(o, tam) : b.readIntLE(o, tam)) : grande ? b.readUIntBE(o, tam) : b.readUIntLE(o, tam);
    } else if (clase === 0 && tam === 8) {
      const x = conSigno ? (grande ? b.readBigInt64BE(o) : b.readBigInt64LE(o)) : grande ? b.readBigUInt64BE(o) : b.readBigUInt64LE(o);
      sal[i] = Number(x);
    } else if (clase === 1 && tam === 4) sal[i] = grande ? b.readFloatBE(o) : b.readFloatLE(o);
    else if (clase === 1 && tam === 8) sal[i] = grande ? b.readDoubleBE(o) : b.readDoubleLE(o);
    else falla(`tipo de dato clase ${clase} de ${tam} bytes`);
  }
  return sal;
}

export class ArchivoHdf5 {
  /** @param {Buffer} buf  @param {(desde:number, largo:number) => void} [alLeer] para recortar archivos de ejemplo */
  constructor(buf, alLeer = null) {
    this.buf = buf;
    this.alLeer = alLeer;
    const c = new Cursor(this.tramo(0, 48));
    if (c.bytes(8).toString('latin1') !== FIRMA) falla('no es un archivo HDF5');
    const version = c.u(1);
    if (version !== 2 && version !== 3) falla(`superbloque version ${version}`);
    const [tamDir, tamLargo] = [c.u(1), c.u(1)];
    if (tamDir !== 8 || tamLargo !== 8) falla('tamanos de direccion distintos de 8');
    c.u(1);
    if (c.dir() !== 0) falla('direccion base distinta de cero');
    c.dir(); // extension
    const fin = c.dir();
    const raiz = c.dir();
    this.comprobar(this.tramo(0, 48), 'superbloque');
    if (fin === null || fin > buf.length) falla('archivo truncado');
    this.raiz = this.objeto(raiz);
    this.hijos = this.enlaces(this.raiz);
  }

  tramo(desde, largo) {
    if (desde === null || desde < 0 || largo < 0 || desde + largo > this.buf.length) falla('lectura fuera del archivo');
    this.alLeer?.(desde, largo);
    return this.buf.subarray(desde, desde + largo);
  }

  /** Los ultimos 4 bytes del bloque son la suma de control del resto. */
  comprobar(bloque, que) {
    if (lookup3(bloque.subarray(0, bloque.length - 4)) !== bloque.readUInt32LE(bloque.length - 4)) falla(`suma de control mala en ${que}`);
  }

  /** Mensajes de la cabecera de un objeto (con sus continuaciones). */
  objeto(dir) {
    const cab = this.tramo(dir, 6);
    if (cab.toString('latin1', 0, 4) !== 'OHDR' || cab[4] !== 2) falla('cabecera de objeto que no es version 2');
    const banderas = cab[5];
    let p = 6 + (banderas & 0x20 ? 16 : 0) + (banderas & 0x10 ? 4 : 0);
    const nTam = 1 << (banderas & 3);
    const tam0 = new Cursor(this.tramo(dir + p, nTam)).u(nTam);
    p += nTam;
    const primero = this.tramo(dir, p + tam0 + 4);
    this.comprobar(primero, 'OHDR');
    const mensajes = [];
    const bloques = [primero.subarray(p, p + tam0)];
    const cabMsg = banderas & 0x04 ? 6 : 4;
    for (let i = 0; i < bloques.length; i += 1) {
      if (bloques.length > 64) falla('demasiadas continuaciones');
      const c = new Cursor(bloques[i]);
      while (c.quedan >= cabMsg) {
        const tipo = c.u(1);
        const largo = c.u(2);
        const bm = c.u(1);
        if (banderas & 0x04) c.u(2);
        const datos = c.bytes(largo);
        if (tipo === 0x10) {
          const cc = new Cursor(datos);
          const d = cc.dir();
          const n = cc.u(8);
          const otro = this.tramo(d, n);
          if (otro.toString('latin1', 0, 4) !== 'OCHK') falla('continuacion sin firma OCHK');
          this.comprobar(otro, 'OCHK');
          bloques.push(otro.subarray(4, n - 4));
        } else if (tipo !== 0) mensajes.push({ tipo, banderas: bm, datos });
      }
    }
    return mensajes;
  }

  // ---- monton fractal y arbol B v2 ----------------------------------------

  monton(dir) {
    const largoFijo = 146; // sin informacion de filtros
    const b = this.tramo(dir, largoFijo);
    const c = new Cursor(b);
    if (c.bytes(4).toString('latin1') !== 'FRHP' || c.u(1) !== 0) falla('monton fractal desconocido');
    const largoId = c.u(2);
    if (c.u(2) !== 0) falla('monton fractal con filtros');
    const banderas = c.u(1);
    const maxObjeto = c.u(4);
    c.saltar(8 + 8 + 8 + 8 + 8 * 8);
    const ancho = c.u(2);
    const inicial = c.u(8);
    const maxDirecto = c.u(8);
    const bitsHeap = c.u(2);
    c.u(2);
    const raiz = c.dir();
    const filas = c.u(2);
    this.comprobar(b, 'FRHP');
    const nOff = Math.ceil(bitsHeap / 8);
    const nLen = Math.min(bytesPara(maxDirecto), bytesPara(maxObjeto));
    const bloques = [];
    const filasDirectas = Math.log2(maxDirecto / inicial) + 2;
    const tamFila = (r) => (r < 2 ? inicial : inicial * 2 ** (r - 1));

    const directo = (d, tam) => {
      const cb = new Cursor(this.tramo(d, tam));
      if (cb.bytes(4).toString('latin1') !== 'FHDB') falla('bloque directo sin firma');
      cb.u(1);
      cb.dir();
      const desde = cb.u(nOff);
      if (banderas & 2) {
        const suma = cb.p;
        const copia = Buffer.from(cb.b);
        const esperada = copia.readUInt32LE(suma);
        copia.writeUInt32LE(0, suma);
        if (lookup3(copia) !== esperada) falla('suma de control mala en FHDB');
      }
      bloques.push({ desde, tam, bytes: cb.b });
    };
    const indirecto = (d, nFilas, nivel) => {
      if (nivel > 8) falla('monton fractal demasiado hondo');
      const nD = Math.min(nFilas, filasDirectas) * ancho;
      const nI = Math.max(0, nFilas - filasDirectas) * ancho;
      const bi = this.tramo(d, 4 + 1 + 8 + nOff + (nD + nI) * 8 + 4);
      const ci = new Cursor(bi);
      if (ci.bytes(4).toString('latin1') !== 'FHIB') falla('bloque indirecto sin firma');
      this.comprobar(bi, 'FHIB');
      ci.u(1);
      ci.dir();
      ci.u(nOff);
      for (let i = 0; i < nD; i += 1) {
        const h = ci.dir();
        if (h !== null) directo(h, tamFila(Math.floor(i / ancho)));
      }
      for (let i = 0; i < nI; i += 1) {
        const h = ci.dir();
        const tam = tamFila(filasDirectas + Math.floor(i / ancho));
        if (h !== null) indirecto(h, Math.round(Math.log2(tam / (inicial * ancho))) + 1, nivel + 1);
      }
    };
    if (raiz !== null) {
      if (filas === 0) directo(raiz, inicial);
      else indirecto(raiz, filas, 0);
    }

    return (id) => {
      if ((id[0] >> 4) !== 0) falla('objeto de monton que no es administrado (huge o tiny)');
      const ci = new Cursor(id.subarray(1, largoId));
      const off = ci.u(nOff);
      const largo = ci.u(nLen);
      const blk = bloques.find((x) => off >= x.desde && off < x.desde + x.tam);
      if (!blk || off - blk.desde + largo > blk.tam) falla('objeto fuera del monton');
      return blk.bytes.subarray(off - blk.desde, off - blk.desde + largo);
    };
  }

  registrosArbolB(dir) {
    const b = this.tramo(dir, 38);
    const c = new Cursor(b);
    if (c.bytes(4).toString('latin1') !== 'BTHD' || c.u(1) !== 0) falla('arbol B v2 desconocido');
    c.u(1);
    const tamNodo = c.u(4);
    const tamReg = c.u(2);
    const hondo = c.u(2);
    c.u(2);
    const raiz = c.dir();
    const nRaiz = c.u(2);
    const total = c.u(8);
    this.comprobar(b, 'BTHD');
    if (hondo > 4 || total > 10000) falla('arbol B demasiado grande');
    const maxHoja = Math.floor((tamNodo - 10) / tamReg);
    const nNum = bytesPara(maxHoja);
    const niveles = [{ acum: maxHoja, nAcum: 0 }];
    for (let d = 1; d <= hondo; d += 1) {
      const puntero = 8 + nNum + niveles[d - 1].nAcum;
      const max = Math.floor((tamNodo - 10 - puntero) / (tamReg + puntero));
      const acum = (max + 1) * niveles[d - 1].acum + max;
      niveles.push({ acum, nAcum: bytesPara(acum) });
    }
    const sal = [];
    const nodo = (d, n, nivel) => {
      const nAcum = nivel > 1 ? niveles[nivel - 1].nAcum : 0;
      const largo = 6 + n * tamReg + (nivel > 0 ? (n + 1) * (8 + nNum + nAcum) : 0) + 4;
      const bn = this.tramo(d, largo);
      const cn = new Cursor(bn);
      if (cn.bytes(4).toString('latin1') !== (nivel > 0 ? 'BTIN' : 'BTLF')) falla('nodo de arbol B sin firma');
      this.comprobar(bn, 'nodo de arbol B');
      cn.saltar(2);
      for (let i = 0; i < n; i += 1) sal.push(cn.bytes(tamReg));
      if (nivel > 0) {
        for (let i = 0; i <= n; i += 1) {
          const h = cn.dir();
          const m = cn.u(nNum);
          cn.saltar(nAcum);
          nodo(h, m, nivel - 1);
        }
      }
    };
    if (raiz !== null && nRaiz > 0) nodo(raiz, nRaiz, hondo);
    if (sal.length !== total) falla('el arbol B no trae todos sus registros');
    return sal;
  }

  /** Objetos guardados densos: monton + indice. desdeReg = donde empieza el id dentro del registro. */
  densos(mensajeInfo, saltoMax, desdeReg) {
    const c = new Cursor(mensajeInfo);
    if (c.u(1) !== 0) falla('mensaje de informacion desconocido');
    const banderas = c.u(1);
    if (banderas & 1) c.saltar(saltoMax);
    const dMonton = c.dir();
    const dArbol = c.dir();
    if (dMonton === null || dArbol === null) return [];
    const leer = this.monton(dMonton);
    return this.registrosArbolB(dArbol).map((r) => leer(r.subarray(desdeReg)));
  }

  // ---- enlaces y atributos -------------------------------------------------

  enlaces(mensajes) {
    const crudos = mensajes.filter((m) => m.tipo === 0x06).map((m) => m.datos);
    const info = mensajes.find((m) => m.tipo === 0x02);
    if (info) crudos.push(...this.densos(info.datos, 8, 4));
    const mapa = new Map();
    for (const b of crudos) {
      const c = new Cursor(b);
      if (c.u(1) !== 1) falla('enlace de version desconocida');
      const f = c.u(1);
      const tipo = f & 0x08 ? c.u(1) : 0;
      if (f & 0x04) c.saltar(8);
      if (f & 0x10) c.saltar(1);
      const nombre = c.bytes(c.u(1 << (f & 3))).toString('utf8');
      if (tipo === 0) mapa.set(nombre, c.dir());
    }
    if (mapa.size === 0) falla('grupo raiz sin variables');
    return mapa;
  }

  atributos(mensajes) {
    const crudos = mensajes.filter((m) => m.tipo === 0x0c).map((m) => m.datos);
    const info = mensajes.find((m) => m.tipo === 0x15);
    if (info) crudos.push(...this.densos(info.datos, 2, 0));
    const sal = {};
    for (const b of crudos) {
      const c = new Cursor(b);
      const version = c.u(1);
      if (version < 1 || version > 3) falla(`atributo version ${version}`);
      const banderas = c.u(1);
      const [nNom, nTipo, nEsp] = [c.u(2), c.u(2), c.u(2)];
      if (version === 3) c.u(1);
      const relleno = (n) => (version === 1 ? Math.ceil(n / 8) * 8 : n);
      const nombre = c.bytes(relleno(nNom)).subarray(0, nNom).toString('utf8').replace(/\0.*$/, '');
      const bTipo = c.bytes(relleno(nTipo));
      const bEsp = c.bytes(relleno(nEsp));
      // Listas de referencias de las escalas de dimension: no se necesitan.
      if (version > 1 && (banderas & 3) !== 0) continue;
      const tipo = tipoDato(new Cursor(bTipo));
      if (![0, 1, 3].includes(tipo.clase)) continue;
      const cd = new Cursor(bEsp);
      if (bEsp[0] === 2 && bEsp[3] === 2) continue; // dataspace nulo
      const n = dimensiones(cd).reduce((p, x) => p * x, 1);
      const datos = c.b.subarray(c.p);
      if (tipo.clase === 3) sal[nombre] = { tipo, valor: datos.subarray(0, n * tipo.tam).toString('utf8').replace(/\0+$/, '') };
      else sal[nombre] = { tipo, valor: valores(datos, tipo, n) };
    }
    return sal;
  }

  // ---- datos ----------------------------------------------------------------

  filtros(mensaje) {
    if (!mensaje) return [];
    const c = new Cursor(mensaje.datos);
    const version = c.u(1);
    const n = c.u(1);
    if (version === 1) c.saltar(6);
    else if (version !== 2) falla(`tuberia de filtros version ${version}`);
    const sal = [];
    for (let i = 0; i < n; i += 1) {
      const id = c.u(2);
      const nNombre = version === 1 || id >= 256 ? c.u(2) : 0;
      c.u(2);
      const nDatos = c.u(2);
      c.saltar(nNombre);
      c.saltar(4 * nDatos);
      if (version === 1 && nDatos % 2) c.saltar(4);
      if (![1, 2, 3].includes(id)) falla(`filtro ${id} no soportado`);
      sal.push(id);
    }
    return sal;
  }

  deshacerFiltros(bytes, filtros, mascara, tamElem, esperado) {
    let b = bytes;
    for (let i = filtros.length - 1; i >= 0; i -= 1) {
      if (mascara & (1 << i)) continue;
      if (filtros[i] === 3) b = b.subarray(0, b.length - 4);
      else if (filtros[i] === 1) {
        try {
          b = inflateSync(b, { maxOutputLength: esperado + 16 });
        } catch {
          falla('trozo comprimido danado');
        }
      } else {
        const n = Math.floor(b.length / tamElem);
        const sal = Buffer.from(b);
        for (let e = 0; e < n; e += 1) for (let k = 0; k < tamElem; k += 1) sal[e * tamElem + k] = b[k * n + e];
        b = sal;
      }
    }
    if (b.length !== esperado) falla('trozo de tamano inesperado');
    return b;
  }

  /** Trozos de un arbol B v1 (una sola dimension de datos o escalar). */
  trozos(dir, rango) {
    const sal = [];
    const nodo = (d, nivelEsperado) => {
      const cab = new Cursor(this.tramo(d, 24));
      if (cab.bytes(4).toString('latin1') !== 'TREE' || cab.u(1) !== 1) falla('indice de trozos sin firma');
      const nivel = cab.u(1);
      const usados = cab.u(2);
      if (nivel > 8 || (nivelEsperado !== null && nivel !== nivelEsperado)) falla('indice de trozos incoherente');
      const tamLlave = 8 + 8 * (rango + 1);
      const c = new Cursor(this.tramo(d + 24, usados * (tamLlave + 8) + tamLlave));
      for (let i = 0; i < usados; i += 1) {
        const tam = c.u(4);
        const mascara = c.u(4);
        const desde = [];
        for (let k = 0; k < rango; k += 1) desde.push(c.u(8));
        c.saltar(8);
        const hijo = c.dir();
        if (nivel > 0) nodo(hijo, nivel - 1);
        else sal.push({ tam, mascara, desde, dir: hijo });
        if (sal.length > 10000) falla('demasiados trozos');
      }
    };
    nodo(dir, null);
    return sal;
  }

  /** Lee una variable del grupo raiz: { dims, crudo: number[], tipo, atributos }. */
  variable(nombre) {
    if (!this.hijos.has(nombre)) falla(`falta la variable ${nombre}`);
    const msgs = this.objeto(this.hijos.get(nombre));
    const de = (t) => msgs.find((m) => m.tipo === t);
    if (!de(0x01) || !de(0x03) || !de(0x08)) falla(`${nombre} no es una variable`);
    const dims = dimensiones(new Cursor(de(0x01).datos));
    const tipo = tipoDato(new Cursor(de(0x03).datos));
    const atributos = this.atributos(msgs);
    if (dims.length > 1) falla(`${nombre} tiene ${dims.length} dimensiones`);
    const n = dims.length ? dims[0] : 1;
    if (n > MAX_ELEMENTOS) falla(`${nombre} demasiado grande`);
    if (n === 0) return { dims, tipo, atributos, crudo: [] };
    const total = n * tipo.tam;

    const c = new Cursor(de(0x08).datos);
    const version = c.u(1);
    if (version !== 3) falla(`disposicion de datos version ${version}`);
    const clase = c.u(1);
    let bytes;
    if (clase === 0) bytes = c.bytes(c.u(2));
    else if (clase === 1) {
      const d = c.dir();
      if (d === null) falla(`${nombre} no tiene datos escritos`);
      bytes = this.tramo(d, total);
    } else if (clase === 2) {
      const nd = c.u(1);
      const rango = nd - 1;
      if (rango !== 1) falla(`${nombre}: trozos de ${rango} dimensiones`);
      const d = c.dir();
      if (d === null) falla(`${nombre} no tiene datos escritos`);
      const porTrozo = c.u(4);
      if (porTrozo <= 0 || porTrozo > MAX_ELEMENTOS) falla('tamano de trozo imposible');
      const filtros = this.filtros(de(0x0b));
      bytes = Buffer.alloc(total);
      let escritos = 0;
      for (const t of this.trozos(d, rango)) {
        const desde = t.desde[0];
        if (desde >= n) continue;
        const plano = this.deshacerFiltros(this.tramo(t.dir, t.tam), filtros, t.mascara, tipo.tam, porTrozo * tipo.tam);
        const cuantos = Math.min(porTrozo, n - desde);
        plano.copy(bytes, desde * tipo.tam, 0, cuantos * tipo.tam);
        escritos += cuantos;
      }
      if (escritos !== n) falla(`${nombre}: faltan trozos (${escritos} de ${n})`);
    } else falla(`disposicion de datos clase ${clase}`);
    return { dims, tipo, atributos, crudo: valores(bytes, tipo, n) };
  }
}

/**
 * Aplica las convenciones de NetCDF: primero _Unsigned, despues _FillValue (sobre el valor
 * sin escalar) y por ultimo scale_factor y add_offset. Los faltantes quedan en null.
 */
export function desempacar(v) {
  const a = v.atributos;
  const sinSigno = String(a._Unsigned?.valor ?? '').toLowerCase() === 'true' && v.tipo.clase === 0 && v.tipo.conSigno;
  const ajustar = (x) => (sinSigno && x < 0 ? x + 2 ** (8 * v.tipo.tam) : x);
  const uno = (nombre, porDefecto) => (a[nombre] ? a[nombre].valor[0] : porDefecto);
  const relleno = a._FillValue ? ajustar(a._FillValue.valor[0]) : null;
  const escala = uno('scale_factor', 1);
  const base = uno('add_offset', 0);
  const rango = a.valid_range ? a.valid_range.valor.map(ajustar) : null;
  const fisico = (x) => x * escala + base;
  return {
    valores: v.crudo.map((x) => {
      const u = ajustar(x);
      return relleno !== null && u === relleno ? null : fisico(u);
    }),
    crudos: v.crudo.map(ajustar),
    relleno,
    rango,
    escala,
    base,
    fisico,
  };
}

/** Milisegundos Unix de "seconds since AAAA-MM-DD hh:mm:ss". */
export function epocaDeUnidades(unidades) {
  const m = /^seconds since (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(unidades ?? '');
  if (!m) falla(`unidades de tiempo inesperadas: ${unidades}`);
  return Date.parse(`${m[1]}T${m[2]}Z`);
}

/**
 * Destellos de un archivo GLM-L2-LCFA. El tiempo es product_time (inicio de la ventana de
 * 20 s del archivo). Comprueba el archivo contra lo que el mismo declara y falla si algo
 * no cuadra: largos, rangos validos, campo de vision y banderas conocidas.
 */
export function leerGLM(buf, alLeer = null) {
  const h = new ArchivoHdf5(buf, alLeer);
  const nombres = ['flash_lat', 'flash_lon', 'flash_energy', 'flash_quality_flag'];
  const vars = nombres.map((n) => h.variable(n));
  const n = vars[0].crudo.length;
  if (vars.some((v) => v.crudo.length !== n)) falla('las variables de destellos no tienen el mismo largo');
  const [lat, lon, ene, cal] = vars.map(desempacar);

  const conteo = h.variable('flash_count');
  const declarados = desempacar(conteo).valores[0];
  if (declarados !== n) falla(`el archivo declara ${declarados} destellos y trae ${n}`);

  const pt = h.variable('product_time');
  const seg = pt.crudo[0];
  if (!Number.isFinite(seg) || seg <= 0) falla('product_time vacio');
  const tMs = epocaDeUnidades(pt.atributos.units?.valor) + Math.round(seg * 1000);

  const limites = (nombre) => {
    const v = h.variable(nombre).crudo;
    if (v.length !== 2 || !v.every(Number.isFinite)) falla(`${nombre} ilegible`);
    return [Math.min(...v), Math.max(...v)];
  };
  const limLat = limites('lat_field_of_view_bounds');
  const limLon = limites('lon_field_of_view_bounds');
  const banderas = cal.crudos.length ? vars[3].atributos.flag_values?.valor : null;
  if (n > 0 && !banderas) falla('flash_quality_flag sin flag_values');

  const destellos = [];
  for (let i = 0; i < n; i += 1) {
    const [la, lo, e, q] = [lat.valores[i], lon.valores[i], ene.valores[i], cal.valores[i]];
    if (la === null || lo === null || q === null) falla('destello sin posicion o sin calidad');
    // Los limites vienen en float32: se deja una decima de grado de holgura.
    if (la < limLat[0] - 0.1 || la > limLat[1] + 0.1 || lo < limLon[0] - 0.1 || lo > limLon[1] + 0.1) falla('destello fuera del campo de vision');
    const crudo = ene.crudos[i];
    if (e !== null && ene.rango && (crudo < ene.rango[0] || crudo > ene.rango[1])) falla('energia fuera del rango valido');
    if (!banderas.includes(cal.crudos[i])) falla(`bandera de calidad desconocida: ${cal.crudos[i]}`);
    destellos.push({ lat: la, lon: lo, energiaJ: e, calidad: q });
  }
  const sig = String(vars[3].atributos.flag_meanings?.valor ?? '');
  return { tMs, destellos, declarados, limites: { lat: limLat, lon: limLon }, significadoBanderas: sig, unidadesEnergia: ene ? vars[2].atributos.units?.valor ?? null : null, rangoEnergiaJ: ene.rango ? ene.rango.map(ene.fisico) : null };
}
