#!/usr/bin/env node
// Medida del retrabajo de una ola o de un tramo de la historia. Compara lo planificado con lo que hubo
// que arreglar después (aceptación, hotfix), para ver en cada cierre de ola si el retrabajo sube o baja.
//
// Uso: node asdd-retrabajo.mjs [--rango A..B] [--olas O45,O46] [--sin-gh] [--json] [--raiz CARPETA]
//   --rango A..B   fusiones y líneas cambiadas de ese tramo de git (p. ej. v1.2.0..v1.3.0 o
//                  origin/main..origin/develop); también da las fechas para las incidencias
//   --olas LISTA   tareas de esas olas en los planes de las specs (<specs>/*/tasks*)
//   --sin-gh       no consulta las incidencias de GitHub
// Con solo --olas no mira git; con solo --rango, cuenta las tareas que citan los commits del tramo
// (TASK-NNN en sus mensajes). Solo lee: git log/diff y `gh issue list` (si existe).
//
// Qué es retrabajo:
//   - tarea: su título lleva «UAT-», «#NNN» (una incidencia) o empieza por «Arreglo», «Corrige», «Fix» o «Hotfix»;
//   - fusión «hoja» (la que trae una rama sin otras fusiones dentro): su rama es fix/…, hotfix/… o de la
//     aceptación (uat), o su mensaje es de un arreglo: merge(uat), «arreglo», «fix», «hotfix», «#NNN» sin «feat»;
//   - incidencias: las de GitHub con la etiqueta de aceptación abiertas en las fechas del tramo, por tipo.
// Las líneas son las de código (rutas de "retrabajo.rutasDeCodigo") de cada fusión hoja frente a su primer
// padre; sin fusiones hoja en el tramo, las de cada commit.
//
// Configuración opcional, clave "retrabajo" de .claude/asdd.config.json:
//   { "rutasDeCodigo": ["src", "libs", "apps", …], "etiqueta": "uat", "tipos": ["defecto", "ajuste", "duda"] }

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { cargarConfig, resolverRaiz } from './lib/config.mjs'
import { leerTareasDelCuerpo, olaDelNombre } from './lib/estado.mjs'

export const POR_DEFECTO = Object.freeze({
  rutasDeCodigo: ['src', 'lib', 'libs', 'app', 'apps', 'packages', 'modules', 'server', 'client', 'db', 'infra', 'tools'],
  etiqueta: 'uat',
  tipos: ['defecto', 'ajuste', 'duda'],
})

/** Valida la clave "retrabajo" de la configuración y la completa con los valores por defecto. */
export function configRetrabajo(propia = {}) {
  if (propia === null || typeof propia !== 'object' || Array.isArray(propia)) throw new Error('"retrabajo" debe ser un objeto')
  for (const clave of Object.keys(propia)) {
    if (!Object.hasOwn(POR_DEFECTO, clave)) throw new Error(`clave desconocida en "retrabajo": ${clave}`)
  }
  const c = { ...POR_DEFECTO, ...propia }
  for (const clave of ['rutasDeCodigo', 'tipos']) {
    if (!Array.isArray(c[clave]) || !c[clave].length || !c[clave].every(x => typeof x === 'string' && x.trim() && !x.startsWith('-') && !x.startsWith('/') && !x.includes('..'))) {
      throw new Error(`"retrabajo.${clave}" debe ser una lista de textos relativos`)
    }
  }
  if (typeof c.etiqueta !== 'string' || !/^[\w .:/-]+$/.test(c.etiqueta)) throw new Error('"retrabajo.etiqueta" debe ser el nombre de una etiqueta')
  return c
}

export function esTareaDeRetrabajo(titulo) {
  return /\bUAT-\d+|#\d{2,}\b/.test(titulo) || /^(arreglo|corrige|corregir|fix|hotfix)\b/i.test(titulo.trim())
}

export function esRamaDeRetrabajo(rama) {
  return /^(fix|hotfix)\/|(^|[/-])uat([/-]|$)/i.test(rama)
}

export function esFusionDeRetrabajo(asunto) {
  const limpio = asunto.replace(/pull request #\d+/gi, '')
  if (/^(feat|merge\(feat)/i.test(limpio)) return false
  return /\b(fix|hotfix)\/|\bmerge\(uat\)|\barreglos?\b|\bhotfix\b|^fix\b|#\d{2,}/i.test(limpio)
}

/** Ficheros de tareas de una carpeta de spec: tasks.md, tasks/**.md. */
function ficherosDeTareas(carpeta) {
  const res = []
  const plano = path.join(carpeta, 'tasks.md')
  if (fs.existsSync(plano)) res.push(plano)
  const dir = path.join(carpeta, 'tasks')
  const recorrer = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) recorrer(p)
      else if (e.name.endsWith('.md')) res.push(p)
    }
  }
  if (fs.existsSync(dir)) recorrer(dir)
  return res
}

/** Tareas del cuerpo de los planes: [{ id, titulo, ola, hecha }] (sin repetir id). */
export function leerTareas(specs) {
  const vistas = new Map()
  if (!fs.existsSync(specs)) return []
  for (const e of fs.readdirSync(specs, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    for (const f of ficherosDeTareas(path.join(specs, e.name))) {
      const olaDelFichero = olaDelNombre(f)
      for (const t of leerTareasDelCuerpo(fs.readFileSync(f, 'utf8').split(/\r?\n/))) {
        if (vistas.has(t.id)) continue
        vistas.set(t.id, { id: t.id, titulo: t.titulo, ola: t.ola ?? olaDelFichero, hecha: t.marca === 'hecha', spec: e.name })
      }
    }
  }
  return [...vistas.values()]
}

const git = (raiz, args) => execFileSync('git', args, { cwd: raiz, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })

function lineasDeCodigo(raiz, desde, hasta, rutas) {
  const salida = git(raiz, ['diff', '--numstat', desde, hasta, '--', ...rutas])
  let n = 0
  for (const l of salida.split('\n')) {
    const [a, b] = l.split('\t')
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) n += Number(a) + Number(b)
  }
  return n
}

/**
 * Fusiones «hoja» del tramo (las que traen una rama sin otras fusiones dentro: un arreglo, un lote, una tarea),
 * clasificadas, con sus líneas de código frente al primer padre. Las fusiones contenedor (release, uat, el pull
 * request a develop) no cuentan: sus líneas ya están en sus hojas. Sin fusiones hoja, cada commit.
 */
export function leerHistoria(raiz, rango, rutasDeCodigo = POR_DEFECTO.rutasDeCodigo) {
  const formato = '%H%x09%P%x09%cI%x09%s'
  let filas = git(raiz, ['log', '--merges', `--format=${formato}`, rango])
    .split('\n')
    .filter(Boolean)
    .filter(f => {
      const [sha, padres] = f.split('\t')
      const [p1, p2] = padres.split(' ')
      return p2 && git(raiz, ['rev-list', '--merges', '--max-count=1', `${p1}..${p2}`]).trim() === '' && sha
    })
  const conFusiones = filas.length > 0
  if (!conFusiones) filas = git(raiz, ['log', '--no-merges', `--format=${formato}`, rango]).split('\n').filter(Boolean)
  const cambios = filas.map(f => {
    const [sha, padres, fecha, asunto] = f.split('\t')
    const [padre, segundo] = padres.split(' ')
    // Las TASK citadas en la fusión y en los commits que trae.
    const cuerpo = git(raiz, ['log', '--format=%B', segundo ? `${padre}..${sha}` : `-1`, ...(segundo ? [] : [sha])])
    const rama = /^Merge (?:pull request #\d+ from [^/\s]+\/|branch ')([^'\s]+)/.exec(asunto)?.[1]
    return {
      sha,
      fecha,
      asunto,
      retrabajo: rama ? esRamaDeRetrabajo(rama) : esFusionDeRetrabajo(asunto),
      lineas: padre ? lineasDeCodigo(raiz, padre, sha, rutasDeCodigo) : 0,
      tareas: [...new Set(cuerpo.match(/TASK-\d+/g) ?? [])],
    }
  })
  const fechas = cambios.map(c => c.fecha).sort()
  return { conFusiones, cambios, desde: fechas[0]?.slice(0, 10) ?? null, hasta: fechas.at(-1)?.slice(0, 10) ?? null }
}

/** Incidencias de aceptación de GitHub abiertas entre dos fechas (solo lectura); null si gh no responde. */
export function leerIncidencias(raiz, desde, hasta, { etiqueta = POR_DEFECTO.etiqueta, tipos = POR_DEFECTO.tipos } = {}) {
  try {
    const filtro = desde && hasta ? `created:${desde}..${hasta}` : ''
    const json = execFileSync('gh', ['issue', 'list', '--label', etiqueta, '--state', 'all', '--limit', '1000', '--search', filtro, '--json', 'number,labels'], {
      cwd: raiz,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 30000,
    })
    const lista = JSON.parse(json)
    const porTipo = Object.fromEntries([...tipos, 'otras'].map(t => [t, 0]))
    for (const i of lista) {
      const nombres = i.labels.map(l => l.name)
      const tipo = tipos.find(t => nombres.includes(t)) ?? 'otras'
      porTipo[tipo]++
    }
    return { total: lista.length, porTipo, etiqueta }
  } catch {
    return null
  }
}

const pct = (a, total) => (total ? `${Math.round((100 * a) / total)} %` : '—')

/** Junta las piezas en la tabla de resultados. */
export function medir({ tareas, historia, incidencias, olas }) {
  let elegidas = tareas
  if (olas?.length) elegidas = tareas.filter(t => olas.includes(t.ola))
  else if (historia) {
    const citadas = new Set(historia.cambios.flatMap(c => c.tareas))
    elegidas = tareas.filter(t => citadas.has(t.id))
  }
  const tRetrabajo = elegidas.filter(t => esTareaDeRetrabajo(t.titulo))
  const filas = [
    { medida: 'Tareas de los planes', plan: elegidas.length - tRetrabajo.length, retrabajo: tRetrabajo.length },
  ]
  if (historia) {
    const r = historia.cambios.filter(c => c.retrabajo)
    const p = historia.cambios.filter(c => !c.retrabajo)
    const suma = l => l.reduce((a, c) => a + c.lineas, 0)
    filas.push({ medida: historia.conFusiones ? 'Fusiones' : 'Commits (sin fusiones en el tramo)', plan: p.length, retrabajo: r.length })
    filas.push({ medida: 'Líneas de código cambiadas', plan: suma(p), retrabajo: suma(r) })
  }
  for (const f of filas) f.porcentaje = pct(f.retrabajo, f.plan + f.retrabajo)
  const olasVistas = [...new Set(elegidas.map(t => t.ola ?? '—'))].sort((a, b) => String(a).localeCompare(String(b), 'es', { numeric: true }))
  return { filas, incidencias, olas: olasVistas, desde: historia?.desde ?? null, hasta: historia?.hasta ?? null }
}

export function formatear(m) {
  const out = []
  out.push(`Retrabajo${m.olas.length ? ` · olas ${m.olas.join(', ')}` : ''}${m.desde ? ` · del ${m.desde} al ${m.hasta}` : ''}`)
  out.push('', '| Medida | Plan | Retrabajo | % retrabajo |', '|---|---:|---:|---:|')
  for (const f of m.filas) out.push(`| ${f.medida} | ${f.plan} | ${f.retrabajo} | ${f.porcentaje} |`)
  if (m.incidencias === null) out.push('', 'Incidencias de GitHub: no disponibles (sin gh, sin red o --sin-gh).')
  else if (m.incidencias) {
    const t = m.incidencias.porTipo
    const detalle = Object.entries(t)
      .map(([tipo, n]) => `${tipo === 'otras' ? 'sin tipo' : tipo} ${n}`)
      .join(', ')
    out.push('', `Incidencias \`${m.incidencias.etiqueta ?? 'uat'}\` de GitHub: ${m.incidencias.total} (${detalle}).`)
  }
  return out.join('\n')
}

function leerArgumentos(argv) {
  const o = { rango: null, olas: null, gh: true, json: false, raiz: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const valor = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} necesita un valor`)
      return v
    }
    if (a === '--rango') o.rango = valor()
    else if (a === '--olas') o.olas = valor().split(',').map(s => s.trim()).filter(Boolean)
    else if (a === '--sin-gh') o.gh = false
    else if (a === '--json') o.json = true
    else if (a === '--raiz') o.raiz = valor()
    else if (a === '-h' || a === '--ayuda') o.ayuda = true
    else throw new Error(`opción desconocida: ${a}`)
  }
  if (!o.ayuda && !o.rango && !o.olas) throw new Error('indica --rango A..B, --olas O45,O46 o las dos')
  return o
}

function principal() {
  let o
  try {
    o = leerArgumentos(process.argv.slice(2))
  } catch (e) {
    console.error(`asdd-retrabajo: ${e.message}`)
    return 2
  }
  if (o.ayuda) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 23).map(l => l.replace(/^\/\/ ?/, '')).join('\n'))
    return 0
  }
  let rutas
  let cfg
  let raiz
  try {
    rutas = cargarConfig(resolverRaiz({ raiz: o.raiz }))
    cfg = configRetrabajo(rutas.retrabajo)
    raiz = git(rutas.raiz, ['rev-parse', '--show-toplevel']).trim()
  } catch (e) {
    console.error(`asdd-retrabajo: ${e.message.split('\n')[0]}`)
    return 2
  }
  let historia = null
  if (o.rango) {
    try {
      historia = leerHistoria(raiz, o.rango, cfg.rutasDeCodigo)
    } catch (e) {
      console.error(`asdd-retrabajo: no se puede leer el tramo ${o.rango}`)
      return 2
    }
  }
  const tareas = leerTareas(rutas.specs)
  const incidencias = o.gh && historia ? leerIncidencias(raiz, historia.desde, historia.hasta, cfg) : o.gh && !historia ? undefined : null
  const m = medir({ tareas, historia, incidencias, olas: o.olas })
  console.log(o.json ? JSON.stringify(m, null, 2) : formatear(m))
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = principal()
}
