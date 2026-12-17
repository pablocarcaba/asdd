#!/usr/bin/env bash
# Plantilla ASDD: análisis estático de seguridad (SAST) con Semgrep CE. Copie a tools/scripts/ del proyecto.
#
# Reglas del registro público de Semgrep (por defecto TypeScript, Node, React y el OWASP Top 10; los secretos los
# busca el detector de secretos). Las reglas se descargan en cada ejecución y cambian casi a diario: por eso, en
# la puerta, solo cuentan los hallazgos NUEVOS frente a la base (`--baseline-commit`), y en el espejo local de la
# CI va al final, justo antes del push (ci-sin-fallos-evitables.md, CI-05). Lo que no se analiza está en
# `.semgrepignore`.
#
# Uso: analisis-semgrep.sh [--base REF] [--commit REF] [--informe FICHERO]
#   --base REF        puerta: solo los hallazgos nuevos frente a REF, de severidad ERROR; sale con 1 si hay alguno.
#                     Sin --base, informe completo de todas las severidades (nunca falla)
#   --commit REF      el commit que se analiza (por defecto HEAD)
#   --informe FICHERO JSON con todos los hallazgos (por defecto tmp/calidad/semgrep.json, fuera de git)
#   -h, --ayuda       esta ayuda
# Sale con 0 si no hay hallazgos que bloqueen, con 1 si los hay o falla Semgrep y con 2 si se usa mal.
#
# Variables: IMAGEN_SEMGREP (imagen fijada por digest; obligatoria), SEMGREP_REGLAS (por defecto
# "p/typescript p/nodejs p/react p/owasp-top-ten"), SEMGREP_OBJETIVOS (por defecto
# "src apps libs packages tools db infra .github Dockerfile"; los que no existen se saltan).
# Sin secretos ni cuenta de Semgrep; métricas desactivadas. Si el repositorio es un worktree, analiza un clon
# local desechable del commit, para no montar el `.git` común en el contenedor.
set -euo pipefail

uso() { sed -n '/^# Uso:/,/^# Sale con/p' "$0" | sed 's/^# \{0,1\}//'; }

BASE=""
COMMIT_ARG=HEAD
INFORME=""
while [ $# -gt 0 ]; do
  case "$1" in
    --base) [ $# -ge 2 ] || { echo "ERROR: --base necesita una referencia." >&2; exit 2; }; BASE="$2"; shift 2 ;;
    --commit) [ $# -ge 2 ] || { echo "ERROR: --commit necesita un commit." >&2; exit 2; }; COMMIT_ARG="$2"; shift 2 ;;
    --informe) [ $# -ge 2 ] || { echo "ERROR: --informe necesita un fichero." >&2; exit 2; }; INFORME="$2"; shift 2 ;;
    -h | --ayuda) uso; exit 0 ;;
    *) echo "ERROR: opción desconocida: $1" >&2; uso >&2; exit 2 ;;
  esac
done

RAIZ="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel 2>/dev/null)" || { echo "ERROR: no es un repositorio git." >&2; exit 2; }
COMMIT="$(git -C "$RAIZ" rev-parse --verify --quiet "$COMMIT_ARG^{commit}")" || { echo "ERROR: no existe el commit $COMMIT_ARG." >&2; exit 2; }
BASE_SHA=""
if [ -n "$BASE" ]; then
  BASE_SHA="$(git -C "$RAIZ" rev-parse --verify --quiet "$BASE^{commit}")" || { echo "ERROR: no existe la base $BASE." >&2; exit 2; }
fi
IMAGEN="${IMAGEN_SEMGREP:-}"
case "$IMAGEN" in
  *@sha256:*) ;;
  *) echo "ERROR: IMAGEN_SEMGREP tiene que ser una imagen fijada por digest (docker.io/semgrep/semgrep:<versión>@sha256:<digest>), la misma que usa la CI." >&2; exit 2 ;;
esac

read -r -a NOMBRES_REGLAS <<< "${SEMGREP_REGLAS:-p/typescript p/nodejs p/react p/owasp-top-ten}"
REGLAS=()
for r in "${NOMBRES_REGLAS[@]}"; do REGLAS+=(--config "$r"); done
read -r -a CANDIDATOS <<< "${SEMGREP_OBJETIVOS:-src apps libs packages tools db infra .github Dockerfile}"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/semgrep.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

# Repositorio que ve el contenedor: el propio si `.git` es una carpeta y se analiza su HEAD (el checkout de la
# CI); si no, un clon local del directorio común (enlaces duros, unos segundos) con el commit.
if [ -d "$RAIZ/.git" ] && [ "$COMMIT" = "$(git -C "$RAIZ" rev-parse HEAD)" ]; then
  REPO="$RAIZ"
else
  COMUN="$(git -C "$RAIZ" rev-parse --path-format=absolute --git-common-dir)"
  REPO="$TMP/repo"
  git clone --quiet --no-checkout "$COMUN" "$REPO"
  git -C "$REPO" checkout --quiet --detach "$COMMIT"
fi

OBJETIVOS=()
for objetivo in "${CANDIDATOS[@]}"; do [ -e "$REPO/$objetivo" ] && OBJETIVOS+=("$objetivo"); done
[ "${#OBJETIVOS[@]}" -gt 0 ] || { echo "ERROR: ninguno de SEMGREP_OBJETIVOS existe en el repositorio." >&2; exit 2; }

mkdir -p "$TMP/salida"
chmod 0777 "$TMP/salida"
# Con el usuario del equipo o del runner, no root: así no quedan en `.git` ficheros que luego no se pueden borrar.
ejecutar() {
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e SEMGREP_SEND_METRICS=off \
    -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0='*' \
    -v "$REPO:/src" -v "$TMP/salida:/salida" -w /src "$IMAGEN" \
    semgrep scan --metrics=off --disable-version-check "${REGLAS[@]}" "$@" "${OBJETIVOS[@]}"
}

if [ -n "$BASE_SHA" ]; then
  echo "Semgrep: hallazgos nuevos de severidad ERROR frente a $BASE ($BASE_SHA), commit $COMMIT."
  if ejecutar --baseline-commit "$BASE_SHA" --severity ERROR --error; then
    echo "Correcto: ningún hallazgo nuevo de severidad ERROR."
    exit 0
  fi
  echo "ERROR: Semgrep encuentra hallazgos nuevos de severidad ERROR (o no ha podido analizar). Si es un falso"
  echo "positivo, se justifica en el código con \`// nosemgrep: <regla> -- <motivo>\` y se dice a la persona responsable."
  exit 1
fi

INFORME="${INFORME:-$RAIZ/tmp/calidad/semgrep.json}"
mkdir -p "$(dirname "$INFORME")"
echo "Semgrep: informe completo (todas las severidades) del commit $COMMIT."
ejecutar --json --output /salida/semgrep.json --quiet || true
[ -s "$TMP/salida/semgrep.json" ] || { echo "ERROR: Semgrep no ha dejado informe." >&2; exit 1; }
cp "$TMP/salida/semgrep.json" "$INFORME"
if command -v jq >/dev/null 2>&1; then
  jq -r '"Hallazgos: \(.results | length) · ficheros analizados: \(.paths.scanned | length) · errores de análisis: \(.errors | length)",
    (.results | group_by(.extra.severity) | map("  \(.[0].extra.severity): \(length)") | .[]),
    (.results[] | "  \(.extra.severity) \(.check_id) \(.path):\(.start.line)")' "$INFORME"
fi
echo "Informe en $INFORME."
