// publicar.sh contra un repositorio local de juguete: rama de un solo commit, sin pisar
// a otra corrida y sin borrar la historia si el remoto no responde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const guion = join(dirname(fileURLToPath(import.meta.url)), '../recolector/publicar.sh').replace(/\\/g, '/');
// En Windows "bash" puede ser el de WSL, que no ve estas rutas: se busca el de Git.
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const saltar = process.platform === 'win32' && !existsSync(bash) ? 'sin Git Bash' : false;

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function montar() {
  const raiz = mkdtempSync(join(tmpdir(), 'lluvia-pub-'));
  const remoto = join(raiz, 'remoto.git').replace(/\\/g, '/');
  git(raiz, 'init', '--quiet', '--bare', remoto);
  const clon = join(raiz, 'clon');
  git(raiz, 'clone', '--quiet', remoto, clon);
  // recolector de mentira: agrega una linea a un archivo de la carpeta de salida
  writeFileSync(join(raiz, 'falso.sh'), 'echo "$LINEA" >> "$2/lecturas.txt"\n');
  const correr = (linea, extra = {}) =>
    spawnSync(bash, [guion], {
      cwd: clon,
      encoding: 'utf8',
      env: { ...process.env, LINEA: linea, RECOLECTOR: `bash ${join(raiz, 'falso.sh').replace(/\\/g, '/')}`, ...extra },
    });
  const leer = () => git(remoto, 'show', 'datos:lecturas.txt').split('\n');
  return { raiz, remoto, clon, correr, leer };
}

test('publicar.sh: crea la rama, conserva lo anterior y la deja en un solo commit', { skip: saltar }, () => {
  const { raiz, remoto, correr, leer } = montar();
  for (const l of ['uno', 'dos', 'tres']) {
    const r = correr(l);
    assert.equal(r.status, 0, r.stderr);
  }
  assert.deepEqual(leer(), ['uno', 'dos', 'tres']);
  assert.equal(git(remoto, 'rev-list', '--count', 'datos'), '1');
  rmSync(raiz, { recursive: true, force: true });
});

test('publicar.sh: si otra corrida publico entre tanto, se rechaza y no la pisa', { skip: saltar }, () => {
  const { raiz, correr, leer } = montar();
  assert.equal(correr('uno').status, 0);
  // la corrida lenta lee la rama y, antes de publicar, otra corrida completa la suya
  const lento = join(raiz, 'lento.sh').replace(/\\/g, '/');
  writeFileSync(lento, `echo lenta >> "$2/lecturas.txt"\nLINEA=rapida RECOLECTOR="bash ${raiz.replace(/\\/g, '/')}/falso.sh" bash "${guion}"\n`);
  const r = correr('', { RECOLECTOR: `bash ${lento}` });
  assert.notEqual(r.status, 0);
  assert.deepEqual(leer(), ['uno', 'rapida']);
  rmSync(raiz, { recursive: true, force: true });
});

test('publicar.sh: si fallan el modelo y los rayos (codigo 3) publica y termina en rojo; otra falla no publica', { skip: saltar }, () => {
  const { raiz, correr, leer } = montar();
  const sale = (n) => {
    const g = join(raiz, `sale${n}.sh`).replace(/\\/g, '/');
    writeFileSync(g, `echo "$LINEA" >> "$2/lecturas.txt"\nexit ${n}\n`);
    return { RECOLECTOR: `bash ${g}` };
  };
  assert.equal(correr('uno').status, 0);
  assert.equal(correr('dos', sale(3)).status, 3);
  assert.deepEqual(leer(), ['uno', 'dos']);
  assert.equal(correr('tres', sale(1)).status, 1);
  assert.deepEqual(leer(), ['uno', 'dos']);
  rmSync(raiz, { recursive: true, force: true });
});

test('publicar.sh: remoto caido o rama principal, no publica nada', { skip: saltar }, () => {
  const { raiz, correr, leer } = montar();
  assert.equal(correr('uno').status, 0);
  assert.notEqual(correr('dos', { REMOTO: join(raiz, 'no-existe.git') }).status, 0);
  assert.notEqual(correr('dos', { RAMA: 'main' }).status, 0);
  assert.deepEqual(leer(), ['uno']);
  rmSync(raiz, { recursive: true, force: true });
});

test('publicar.sh: el recolector corre sin el permiso de escritura en su entorno', { skip: saltar }, () => {
  const { raiz, correr, leer } = montar();
  const mira = join(raiz, 'mira.sh').replace(/\\/g, '/');
  writeFileSync(mira, 'if env | grep -q secreto-de-prueba; then echo visto; else echo limpio; fi >> "$2/lecturas.txt"\n');
  const r = correr('', { PUBLICAR_TOKEN: 'secreto-de-prueba', RECOLECTOR: `bash ${mira}` });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(leer(), ['limpio']);
  assert.ok(!`${r.stdout}${r.stderr}`.includes('secreto-de-prueba'));
  rmSync(raiz, { recursive: true, force: true });
});
