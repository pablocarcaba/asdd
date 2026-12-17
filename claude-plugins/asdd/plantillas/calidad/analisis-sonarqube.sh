#!/usr/bin/env bash
# Plantilla ASDD: análisis de calidad con SonarQube Community, SOLO en el equipo de una persona. Copie a
# tools/scripts/ del proyecto, el Compose a infra/calidad/sonarqube/compose.yml y sonar-project.properties a la raíz.
#
# Arranca SonarQube (solo en 127.0.0.1:9000) si no está en marcha, espera a que esté listo y analiza el commit con
# sonar-scanner-cli (imagen fijada por digest) sobre un clon local desechable (así el análisis tiene la historia de
# git y no escribe nada en el repositorio). La configuración del análisis está en sonar-project.properties. La
# primera vez hay que cambiar la contraseña de admin y crear un token (README.md de las plantillas de calidad).
#
# Uso: analisis-sonarqube.sh [--commit REF] [--solo-comprobar] [--parar]
#   --commit REF       el commit que se analiza (por defecto HEAD)
#   --solo-comprobar   valida el Compose y el token sin arrancar nada ni analizar
#   --parar            para SonarQube (los volúmenes, con los análisis, se conservan)
#   -h, --ayuda        esta ayuda
# Sale con 0 si el análisis se ha enviado, con 1 si falla y con 2 si se usa mal o falta el token.
#
# Variables: SONARQUBE_COMPOSE (por defecto infra/calidad/sonarqube/compose.yml), IMAGEN_ESCANER (imagen de
# sonar-scanner-cli fijada por digest; obligatoria para analizar), SONAR_TOKEN o SONAR_TOKEN_FICHERO.
# El token NUNCA se versiona: se lee de SONAR_TOKEN o de SONAR_TOKEN_FICHERO (por defecto
# ~/.config/asdd/sonarqube-token, permisos 0600 o 0400, fuera del repositorio). Se pasa al contenedor por el
# entorno, no en la línea de órdenes.
set -euo pipefail

uso() { sed -n '/^# Uso:/,/^# Sale con/p' "$0" | sed 's/^# \{0,1\}//'; }

COMMIT_ARG=HEAD
ACCION=analizar
while [ $# -gt 0 ]; do
  case "$1" in
    --commit) [ $# -ge 2 ] || { echo "ERROR: --commit necesita un commit." >&2; exit 2; }; COMMIT_ARG="$2"; shift 2 ;;
    --solo-comprobar) ACCION=comprobar; shift ;;
    --parar) ACCION=parar; shift ;;
    -h | --ayuda) uso; exit 0 ;;
    *) echo "ERROR: opción desconocida: $1" >&2; uso >&2; exit 2 ;;
  esac
done

RAIZ="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel 2>/dev/null)" || { echo "ERROR: no es un repositorio git." >&2; exit 2; }
COMPOSE="${SONARQUBE_COMPOSE:-$RAIZ/infra/calidad/sonarqube/compose.yml}"
PROYECTO_COMPOSE=calidad-sonarqube
URL_LOCAL=http://127.0.0.1:9000
FICHERO_TOKEN="${SONAR_TOKEN_FICHERO:-$HOME/.config/asdd/sonarqube-token}"
PROPIEDADES="$RAIZ/sonar-project.properties"

compose() { docker compose -p "$PROYECTO_COMPOSE" -f "$COMPOSE" "$@"; }

[ -f "$COMPOSE" ] || { echo "ERROR: no existe $COMPOSE (SONARQUBE_COMPOSE)." >&2; exit 2; }
if [ "$ACCION" = parar ]; then compose down; exit 0; fi

if grep -q '<versión>\|<digest>' "$COMPOSE"; then
  echo "ERROR: fije la imagen de SonarQube en $COMPOSE (sustituya <versión> y <digest>)." >&2; exit 2
fi
compose config -q || { echo "ERROR: $COMPOSE no es válido." >&2; exit 1; }
if grep -Eq '^[[:space:]]*-[[:space:]]*.?[0-9]+:9000' "$COMPOSE"; then
  echo "ERROR: el puerto de SonarQube tiene que publicarse solo en 127.0.0.1." >&2; exit 1
fi

# Token: variable o fichero propio, fuera del repositorio y solo legible por su dueño.
if [ -z "${SONAR_TOKEN:-}" ] && [ -f "$FICHERO_TOKEN" ]; then
  case "$(cd "$(dirname "$FICHERO_TOKEN")" && pwd)/" in
    "$RAIZ"/*) echo "ERROR: el token no puede estar dentro del repositorio ($FICHERO_TOKEN)." >&2; exit 2 ;;
  esac
  permisos="$(stat -f '%Lp' "$FICHERO_TOKEN" 2>/dev/null || stat -c '%a' "$FICHERO_TOKEN")"
  [ "$permisos" = 600 ] || [ "$permisos" = 400 ] || { echo "ERROR: $FICHERO_TOKEN tiene permisos $permisos; use chmod 600." >&2; exit 2; }
  SONAR_TOKEN="$(tr -d ' \n\r' < "$FICHERO_TOKEN")"
fi
if [ -z "${SONAR_TOKEN:-}" ]; then
  echo "Falta el token de SonarQube: SONAR_TOKEN o el fichero $FICHERO_TOKEN." >&2
  [ "$ACCION" = comprobar ] && { echo "Compose válido; sin token todavía."; exit 0; }
  exit 2
fi
export SONAR_TOKEN
if [ "$ACCION" = comprobar ]; then echo "Compose válido y token presente."; exit 0; fi

IMAGEN="${IMAGEN_ESCANER:-}"
case "$IMAGEN" in
  *@sha256:*) ;;
  *) echo "ERROR: IMAGEN_ESCANER tiene que ser sonar-scanner-cli fijada por digest (docker.io/sonarsource/sonar-scanner-cli:<versión>@sha256:<digest>)." >&2; exit 2 ;;
esac
[ -f "$PROPIEDADES" ] || { echo "ERROR: falta $PROPIEDADES (plantilla en sonarqube/sonar-project.properties)." >&2; exit 2; }
CLAVE="$(sed -n 's/^sonar\.projectKey=//p' "$PROPIEDADES" | head -n 1)"

COMMIT="$(git -C "$RAIZ" rev-parse --verify --quiet "$COMMIT_ARG^{commit}")" || { echo "ERROR: no existe el commit $COMMIT_ARG." >&2; exit 2; }

# Arranque y espera (la primera vez tarda 1-2 minutos).
compose up -d
echo "Esperando a SonarQube en $URL_LOCAL..."
estado=""
for _ in $(seq 1 90); do
  estado="$(curl -fsS "$URL_LOCAL/api/system/status" 2>/dev/null | sed -n 's/.*"status":"\([A-Z_]*\)".*/\1/p')"
  [ "$estado" = UP ] && break
  sleep 5
done
[ "$estado" = UP ] || { echo "ERROR: SonarQube no está listo (estado: ${estado:-sin respuesta})." >&2; exit 1; }

TMP="$(mktemp -d "${TMPDIR:-/tmp}/sonarqube.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
git clone --quiet --no-checkout "$(git -C "$RAIZ" rev-parse --path-format=absolute --git-common-dir)" "$TMP/repo"
git -C "$TMP/repo" checkout --quiet --detach "$COMMIT"

# Cobertura, si hay lcov.info de una pasada anterior de las pruebas con cobertura.
lcov=""
while IFS= read -r f; do
  mkdir -p "$TMP/repo/$(dirname "$f")" && cp "$RAIZ/$f" "$TMP/repo/$f"
  lcov="${lcov:+$lcov,}$f"
done < <(cd "$RAIZ" && find . -name lcov.info -not -path '*/node_modules/*' 2>/dev/null | sed 's|^\./||')

red="$(docker inspect --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$(compose ps -q sonarqube)")"
version="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$TMP/repo/package.json" 2>/dev/null | head -n 1)"
echo "Analizando el commit $COMMIT (red $red)."
# La imagen del escáner suele existir solo para linux/amd64: en equipos arm64 corre con emulación (más lenta).
docker run --rm --platform linux/amd64 --network "$red" -e SONAR_TOKEN -e SONAR_HOST_URL=http://sonarqube:9000 \
  -v "$TMP/repo:/usr/src" -w /usr/src "$IMAGEN" \
  -Dsonar.working.directory=/tmp/scannerwork \
  -Dsonar.projectVersion="${version:-sin-version}" \
  -Dsonar.scm.revision="$COMMIT" \
  ${lcov:+-Dsonar.javascript.lcov.reportPaths="$lcov"}
echo "Análisis enviado: $URL_LOCAL/dashboard?id=${CLAVE:-<clave-del-proyecto>}"
