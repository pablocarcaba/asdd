#!/usr/bin/env bash
# Plantilla ASDD: accesibilidad completa SOLO en las versiones mayores (n.0.0), no en cada pull request (opción
# por defecto del marco; un proyecto puede pasarla en cada versión). Copie a tools/scripts/ del proyecto y
# a11y.eslint.mjs a tools/accesibilidad/.
#
# 1. Análisis estático de la interfaz con eslint-plugin-jsx-a11y (reglas recomendadas), con una configuración propia
#    (a11y.eslint.mjs). ESLint, el plugin y el analizador de TypeScript, en versiones exactas, se instalan en una
#    carpeta temporal que se borra al terminar: no entran en package.json ni en el lockfile (así no dependen de la
#    versión de ESLint del proyecto).
# 2. Recuerda la pasada en el navegador (axe y Lighthouse sobre el entorno local de aceptación), que hace el agente
#    asdd-uat-e2e-agent con «accesibilidad: si».
# Las pruebas unitarias con axe-core del día a día no cambian.
#
# Uso: accesibilidad-version-mayor.sh [--solo-informe] [--salida CARPETA]
#   --solo-informe   no sale con 1 aunque haya errores (para ver el estado antes de la versión mayor)
#   --salida CARPETA carpeta del informe (por defecto tmp/calidad/accesibilidad, fuera de git)
#   -h, --ayuda      esta ayuda
# Sale con 0 sin errores de jsx-a11y (o con --solo-informe), con 1 si los hay o falla la instalación y con 2 si se
# usa mal. Necesita red (registro de npm), Node y jq.
#
# Variables: A11Y_ARCHIVOS (glob de los componentes, por defecto 'src/**/*.{tsx,jsx}'), A11Y_CONFIG (por defecto
# tools/accesibilidad/a11y.eslint.mjs).
set -euo pipefail

uso() { sed -n '/^# Uso:/,/^# Sale con/p' "$0" | sed 's/^# \{0,1\}//'; }

# Versiones exactas: actualícelas a propósito, no por rango.
ESLINT=eslint@9.39.5
JSX_A11Y=eslint-plugin-jsx-a11y@6.10.2
TS_ESLINT=typescript-eslint@8.75.0

SOLO_INFORME=no
SALIDA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --solo-informe) SOLO_INFORME=si; shift ;;
    --salida) [ $# -ge 2 ] || { echo "ERROR: --salida necesita una carpeta." >&2; exit 2; }; SALIDA="$2"; shift 2 ;;
    -h | --ayuda) uso; exit 0 ;;
    *) echo "ERROR: opción desconocida: $1" >&2; uso >&2; exit 2 ;;
  esac
done

RAIZ="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel 2>/dev/null)" || { echo "ERROR: no es un repositorio git." >&2; exit 2; }
cd "$RAIZ"
command -v jq >/dev/null 2>&1 || { echo "ERROR: hace falta jq." >&2; exit 2; }
SALIDA="${SALIDA:-$RAIZ/tmp/calidad/accesibilidad}"
CONFIG="${A11Y_CONFIG:-$RAIZ/tools/accesibilidad/a11y.eslint.mjs}"
export A11Y_ARCHIVOS="${A11Y_ARCHIVOS:-src/**/*.{tsx,jsx}}"
[ -f "$CONFIG" ] || { echo "ERROR: no existe $CONFIG (plantilla a11y.eslint.mjs)." >&2; exit 2; }
mkdir -p "$SALIDA"

version="$(jq -r '.version // "?"' package.json 2>/dev/null || echo '?')"
case "$version" in
  *.0.0) echo "Versión $version: versión mayor, toca la pasada de accesibilidad." ;;
  *) echo "AVISO: la versión $version no es mayor (n.0.0); por defecto la pasada solo es obligatoria en las mayores." ;;
esac

A11Y_MODULOS="$(mktemp -d "${TMPDIR:-/tmp}/a11y.XXXXXX")"
trap 'rm -rf "$A11Y_MODULOS"' EXIT
export A11Y_MODULOS
printf '{"name":"a11y-temporal","private":true}\n' > "$A11Y_MODULOS/package.json"
TYPESCRIPT="typescript@$(jq -r '.devDependencies.typescript // .dependencies.typescript // "5"' package.json)"
echo "Instalando $ESLINT, $JSX_A11Y, $TS_ESLINT y $TYPESCRIPT en una carpeta temporal..."
npm install --prefix "$A11Y_MODULOS" --no-save --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$ESLINT" "$JSX_A11Y" "$TS_ESLINT" "$TYPESCRIPT" >/dev/null

# --no-inline-config: los comentarios eslint-disable del código nombran reglas que esta configuración no carga.
estado=0
"$A11Y_MODULOS/node_modules/.bin/eslint" --no-config-lookup --no-inline-config --config "$CONFIG" \
  --format json --output-file "$SALIDA/jsx-a11y.json" "$A11Y_ARCHIVOS" || estado=$?
[ -s "$SALIDA/jsx-a11y.json" ] || { echo "ERROR: ESLint no ha dejado informe (salida $estado)." >&2; exit 1; }
"$A11Y_MODULOS/node_modules/.bin/eslint" --no-config-lookup --no-inline-config --config "$CONFIG" \
  "$A11Y_ARCHIVOS" > "$SALIDA/jsx-a11y.txt" 2>&1 || true

errores="$(jq '[.[].errorCount] | add // 0' "$SALIDA/jsx-a11y.json")"
avisos="$(jq '[.[].warningCount] | add // 0' "$SALIDA/jsx-a11y.json")"
echo "jsx-a11y: $errores errores y $avisos avisos en $(jq 'length' "$SALIDA/jsx-a11y.json") ficheros. Por regla:"
jq -r '[.[].messages[].ruleId] | group_by(.) | map("  \(length) \(.[0])") | .[]' "$SALIDA/jsx-a11y.json" | sort -rn
echo "Detalle en $SALIDA/jsx-a11y.txt."
echo
echo "Falta la pasada en el navegador (axe y Lighthouse sobre el entorno local de aceptación): la hace el agente"
echo "asdd-uat-e2e-agent con «accesibilidad: si»."

if [ "$errores" -gt 0 ] && [ "$SOLO_INFORME" != si ]; then exit 1; fi
exit 0
