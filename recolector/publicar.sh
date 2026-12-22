#!/usr/bin/env bash
# Baja la rama de datos, corre el recolector sobre ella y la publica como un solo commit.
#
# La rama "datos" no guarda versiones: la historia de lluvia vive dentro de sus archivos.
# Con un commit cada 15 minutos la rama creceria cientos de MB al anio; con uno solo pesa
# lo que pesan los archivos. El push usa --force-with-lease: si otra corrida publico entre
# tanto, se rechaza y esta se descarta sin pisar nada. Solo toca la rama de datos.
set -euo pipefail

RAMA="${RAMA:-datos}"
REMOTO="${REMOTO:-origin}"
RECOLECTOR="${RECOLECTOR:-node recolector/recolectar.mjs}"
# El permiso de escritura solo lo usan las ordenes de git que hablan con el remoto. Se saca del
# entorno antes de correr el recolector, que lee respuestas de internet y no lo necesita.
PERMISO="${PUBLICAR_TOKEN:-}"
unset PUBLICAR_TOKEN
git_remoto() {
  [ -n "$PERMISO" ] || { git "$@"; return; }
  GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0='http.https://github.com/.extraheader' \
    GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$PERMISO" | base64 | tr -d '\n')" git "$@"
}

[ "$RAMA" != "main" ] && [ "$RAMA" != "master" ] || { echo "La rama de datos no puede ser $RAMA." >&2; exit 2; }

trabajo="$(mktemp -d)"
trap 'rm -rf "$trabajo"' EXIT
salida="$trabajo/datos"
mkdir -p "$salida"

# 2 = la rama no existe todavia. Cualquier otra falla detiene todo: no se publica a ciegas.
codigo=0
git_remoto ls-remote --exit-code --heads "$REMOTO" "refs/heads/$RAMA" >/dev/null || codigo=$?
base=""
if [ "$codigo" -eq 0 ]; then
  git_remoto fetch --quiet --depth=1 "$REMOTO" "refs/heads/$RAMA"
  base="$(git rev-parse FETCH_HEAD)"
  git archive "$base" | tar -x -C "$salida"
elif [ "$codigo" -ne 2 ]; then
  echo "No se pudo consultar el remoto (codigo $codigo)." >&2
  exit "$codigo"
fi

# 3 = fallaron el modelo y los rayos a la vez: se publica lo que haya y la corrida termina en rojo.
fallas=0
$RECOLECTOR --salida "$salida" || fallas=$?
[ "$fallas" -eq 0 ] || [ "$fallas" -eq 3 ] || exit "$fallas"

export GIT_INDEX_FILE="$trabajo/indice"
git --work-tree="$salida" add --all --force
arbol="$(git write-tree)"
unset GIT_INDEX_FILE

if [ -n "$base" ] && [ "$arbol" = "$(git rev-parse "$base^{tree}")" ]; then
  echo "Sin cambios: no se publica."
  exit "$fallas"
fi

export GIT_AUTHOR_NAME="${GIT_AUTHOR_NAME:-recolector}" GIT_AUTHOR_EMAIL="${GIT_AUTHOR_EMAIL:-recolector@localhost.invalid}"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
commit="$(git commit-tree "$arbol" -m "datos: $(date -u +%Y-%m-%dT%H:%MZ)")"
git_remoto push --quiet --force-with-lease="refs/heads/$RAMA:$base" "$REMOTO" "$commit:refs/heads/$RAMA"
echo "Publicado $commit en $RAMA."
exit "$fallas"
