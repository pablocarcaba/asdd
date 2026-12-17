// Guardián de las puertas y del estado de las specs (regla
// estado-pipeline.md del marco, «Guardián de las puertas»).
//
// Ningún agente puede, con una herramienta (Write, Edit, MultiEdit o Bash):
//   - escribir `aprobada` (spec o tarea): solo la persona, desde su terminal;
//   - poner `puertas.validacion` en `pasada` o `avisos` sin que
//     spec-validation-report.md tenga una revisión de esa versión con esa
//     decisión;
//   - poner `puertas.qa` o `puertas.seguridad` en `pasada` o `avisos` sin un
//     informe de QA (qa*.md, spec-coverage*.md) o de seguridad
//     (security-gate*.md) en la carpeta de la spec que cite esa versión y esa
//     decisión.
// Las órdenes que la persona escribe con «!» no pasan por los hooks: el
// guardián nunca bloquea a la persona, solo a los agentes. Se desactiva con
// "guardianDePuertas": false en .claude/asdd.config.json.
//
// A prueba de fallos: si algo no se puede leer o interpretar, se permite y se
// avisa. Solo se deniega cuando la prueba de que falta la evidencia es clara.

import fs from 'node:fs'
import path from 'node:path'

import { leerCabecera } from './cabecera.mjs'

export const PUERTAS_CON_EVIDENCIA = Object.freeze({
  validacion: { ficheros: /^spec-validation-report\.md$/, porSeccion: true, nombre: 'spec-validation-report.md' },
  qa: { ficheros: /^(qa|spec-coverage)[\w.-]*\.md$/, porSeccion: false, nombre: 'qa*.md o spec-coverage*.md' },
  seguridad: { ficheros: /^security-gate[\w.-]*\.md$/, porSeccion: false, nombre: 'security-gate*.md' },
})

const DECISIONES = Object.freeze({
  pasada: [/\bPASSED\b(?!_WITH)/, /puertas\.\w+:\s*`?pasada\b/],
  avisos: [/\bPASSED_WITH_WARNINGS\b/, /puertas\.\w+:\s*`?avisos\b/],
})

const normalizar = v => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : v == null ? null : String(v))

const escapar = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** ¿El texto cita la versión de la spec? `7` → «version: 7», «versión 7» o «v0.1.7»; `0.9.49` → «v0.9.49» o «0.9.49». */
export function mencionaVersion(texto, version) {
  if (version === null || version === undefined || version === '') return false
  const v = String(version).trim()
  const re = /^\d+$/.test(v)
    ? // «versión 7», «version: 7» o la forma larga que usan los informes, «v0.1.7»
      new RegExp(`(\\bversi[oó]n\\b\\W{0,3}${escapar(v)}|\\bv\\d+\\.\\d+\\.${escapar(v)})(?![\\d.])`, 'i')
    : new RegExp(`(?<![\\d.])v?${escapar(v)}(?![\\d])`)
  return re.test(texto)
}

/** ¿El texto da esa decisión de puerta? */
export function mencionaDecision(texto, resultado) {
  return (DECISIONES[resultado] ?? []).some(re => re.test(texto))
}

/**
 * Busca la evidencia de una puerta en la carpeta de la spec.
 * @returns {{ ok: boolean, motivo: string, fichero?: string }}
 */
export function evidenciaDePuerta(carpetaSpec, puerta, resultado, version) {
  const regla = PUERTAS_CON_EVIDENCIA[puerta]
  if (!regla || !DECISIONES[resultado]) return { ok: true, motivo: 'no aplica' }
  let nombres
  try {
    nombres = fs.readdirSync(carpetaSpec).filter(n => regla.ficheros.test(n))
  } catch {
    return { ok: false, motivo: `no se puede leer la carpeta de la spec` }
  }
  if (!nombres.length) return { ok: false, motivo: `no hay ${regla.nombre} en la carpeta de la spec` }
  for (const n of nombres) {
    let texto
    try {
      texto = fs.readFileSync(path.join(carpetaSpec, n), 'utf8')
    } catch {
      continue
    }
    const trozos = regla.porSeccion ? texto.split(/^(?=## )/m) : [texto]
    if (trozos.some(t => mencionaVersion(t, version) && mencionaDecision(t, resultado))) return { ok: true, motivo: 'evidencia', fichero: n }
  }
  const decision = resultado === 'avisos' ? 'PASSED_WITH_WARNINGS' : 'PASSED'
  return {
    ok: false,
    motivo: `${regla.nombre} no tiene ${regla.porSeccion ? 'una revisión' : 'un informe'} de la versión ${version} con la decisión ${decision}`,
  }
}

/** ¿Es la cabecera de una spec (requirements.md o requirements/requirements.md) o de un plan (tasks…)? */
export function clasificarRuta(specs, absoluta) {
  const rel = path.relative(specs, absoluta).split(path.sep)
  if (rel[0] === '..' || path.isAbsolute(rel.join('/')) || rel.length < 2) return null
  const carpeta = path.join(specs, rel[0])
  const resto = rel.slice(1).join('/')
  if (resto === 'requirements.md' || resto === 'requirements/requirements.md') return { tipo: 'spec', carpeta }
  if (resto === 'tasks.md' || resto === 'tasks/tasks.md') return { tipo: 'tareas', carpeta }
  return null
}

/** El contenido que quedaría tras la herramienta, o null si no se puede saber. */
export function contenidoNuevo(herramienta, entrada, actual) {
  if (herramienta === 'Write') return typeof entrada.content === 'string' ? entrada.content : null
  const ediciones = herramienta === 'Edit' ? [entrada] : herramienta === 'MultiEdit' ? entrada.edits : null
  if (!Array.isArray(ediciones) || actual === null) return null
  let texto = actual
  for (const e of ediciones) {
    if (typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string') return null
    if (!texto.includes(e.old_string)) return null
    texto = e.replace_all ? texto.split(e.old_string).join(e.new_string) : texto.replace(e.old_string, () => e.new_string)
  }
  return texto
}

function cabecera(texto) {
  if (texto === null) return { datos: {} }
  const c = leerCabecera(texto)
  return { datos: c?.datos ?? {} }
}

const estadosDeTareas = datos => (Array.isArray(datos.tareas) ? datos.tareas.map(t => [String(t?.id ?? ''), normalizar(t?.estado)]) : [])

const RE_BASH_APROBADA = /aprobad[ao]/
// Solo las formas de editar un fichero en su sitio (una búsqueda con grep o un mensaje de commit no cuentan).
const RE_BASH_ESCRIBE = /(\bsed\b[^|;&]*\s-i|\bperl\b[^|;&]*\s-p?i|\btee\b[^|;&]*(requirements|tasks)|>{1,2}\s*\S*(requirements|tasks)|\bpython3?\b\s+-c|\bnode\b\s+-e|\bawk\b[^|;&]*-i\s*inplace)/
const RE_BASH_SPEC = /(requirements|tasks)(\/|\.md\b)/

/**
 * Revisa una llamada a una herramienta antes de ejecutarla.
 * @param {object} p
 * @param {string} p.herramienta   Write | Edit | MultiEdit | Bash
 * @param {object} p.entrada       tool_input
 * @param {string} p.specs         carpeta absoluta de las specs
 * @param {string} p.raiz          raíz del proyecto
 * @returns {{ decision: 'permitir'|'denegar', motivo?: string, avisos: string[] }}
 */
export function revisarHerramienta({ herramienta, entrada, specs, raiz }) {
  const avisos = []
  const permitir = () => ({ decision: 'permitir', avisos })
  const denegar = motivo => ({ decision: 'denegar', motivo, avisos })
  try {
    if (herramienta === 'Bash') {
      const orden = String(entrada?.command ?? '')
      if (RE_BASH_APROBADA.test(orden) && RE_BASH_ESCRIBE.test(orden) && RE_BASH_SPEC.test(orden) && /\bestado\b/.test(orden)) {
        return denegar(
          'Ningún agente escribe `estado: aprobada` (estado-pipeline.md, regla 3). La aprobación la hace la persona desde su terminal (por ejemplo, `! sed -i ... && git commit`), que no pasa por este hook.',
        )
      }
      return permitir()
    }
    if (!['Write', 'Edit', 'MultiEdit'].includes(herramienta)) return permitir()
    const ruta = entrada?.file_path ?? entrada?.path
    if (typeof ruta !== 'string') return permitir()
    const absoluta = path.resolve(raiz, ruta)
    const tipo = clasificarRuta(specs, absoluta)
    if (!tipo) return permitir()

    let actual = null
    try {
      actual = fs.readFileSync(absoluta, 'utf8')
    } catch {
      actual = null
    }
    const nuevo = contenidoNuevo(herramienta, entrada, actual)
    if (nuevo === null) {
      if (herramienta !== 'Write' && actual !== null) avisos.push('guardián de las puertas: no se pudo calcular el contenido nuevo; no se comprueba')
      return permitir()
    }
    let antes
    let despues
    try {
      antes = cabecera(actual).datos
      despues = cabecera(nuevo).datos
    } catch (e) {
      avisos.push(`guardián de las puertas: cabecera no válida (${e.message}); no se comprueba`)
      return permitir()
    }

    if (tipo.tipo === 'tareas') {
      const previas = new Map(estadosDeTareas(antes))
      const nuevas = estadosDeTareas(despues).filter(([id, e]) => e === 'aprobada' && previas.get(id) !== 'aprobada')
      if (nuevas.length) return denegar(`Ningún agente escribe \`aprobada\` en una tarea (${nuevas.map(([id]) => id).join(', ')}): lo aprueba la persona.`)
      return permitir()
    }

    if (normalizar(despues.estado) === 'aprobada' && normalizar(antes.estado) !== 'aprobada') {
      return denegar(
        'Ningún agente escribe `estado: aprobada` (estado-pipeline.md, regla 3). Si el paso necesita la spec aprobada, díselo a la persona: la aprueba ella desde su terminal.',
      )
    }
    const puertasAntes = antes.puertas && typeof antes.puertas === 'object' && !Array.isArray(antes.puertas) ? antes.puertas : {}
    const puertasDespues = despues.puertas && typeof despues.puertas === 'object' && !Array.isArray(despues.puertas) ? despues.puertas : {}
    const version = despues.version
    for (const puerta of Object.keys(PUERTAS_CON_EVIDENCIA)) {
      const r = normalizar(puertasDespues[puerta])
      if (r !== 'pasada' && r !== 'avisos') continue
      // Una puerta que no cambia no se comprueba, salvo la validación si cambia la versión: reescribir la spec la
      // devuelve a `pendiente` (estado-pipeline.md). QA y seguridad siguen: «Reapertura de una spec» lo avisa.
      const mismaVersion = String(antes.version ?? '') === String(version ?? '')
      if (normalizar(puertasAntes[puerta]) === r && (mismaVersion || puerta !== 'validacion')) continue
      const ev = evidenciaDePuerta(tipo.carpeta, puerta, r, version)
      if (!ev.ok) {
        return denegar(
          `\`puertas.${puerta}: ${r}\` necesita evidencia: ${ev.motivo}. Escribe antes el informe de la puerta (con la versión ${version} y la decisión) y después la cabecera (estado-pipeline.md, «Guardián de las puertas»).`,
        )
      }
    }
    return permitir()
  } catch (e) {
    avisos.push(`guardián de las puertas: ${e.message}; no se comprueba`)
    return permitir()
  }
}
