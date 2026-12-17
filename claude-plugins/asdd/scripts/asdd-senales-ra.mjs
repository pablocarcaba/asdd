#!/usr/bin/env node
// Señales RA que se pueden ver de forma mecánica (regla
// refactorizar-antes-de-ampliar.md del marco, «Comprobación automática»).
//
//   node asdd-senales-ra.mjs                   diff contra la base (senalesRa.base, por defecto origin/main)
//   node asdd-senales-ra.mjs --base REF        diff contra REF (desde la base común)
//   node asdd-senales-ra.mjs --diff FICHERO    un diff unificado ya hecho («-»: la entrada)
//   node asdd-senales-ra.mjs --todo            todo el repositorio (solo informa)
//   node asdd-senales-ra.mjs f1.ts f2.tsx      esos ficheros enteros (solo informa)
//   Opciones: --resumen (solo el recuento), --json, --raiz <carpeta>
//
// Con un diff, solo cuentan las señales de las líneas añadidas (RA-15: el
// fichero crece; RA-16: el diff toca la interfaz). Sale con 1 si hay alguna
// BLOCK introducida por el diff y sin «ra-permitido»; nunca por código que ya
// estaba. Con --todo o con ficheros, siempre sale con 0. Sale con 2 si se usa mal.
// Qué se analiza y cómo se clasifica cada ruta: clave "senalesRa" de .claude/asdd.config.json.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { cargarConfig, resolverRaiz } from './lib/config.mjs'
import { ACCIONES, DESCRIPCIONES, analizarFichero, configSenales, enAmbito, leerDiff, recuento } from './lib/senales-ra.mjs'

function leerArgumentos(argv) {
  const o = { base: null, diff: null, todo: false, resumen: false, json: false, raiz: null, ficheros: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const valor = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} necesita un valor`)
      return v
    }
    if (a === '--base') o.base = valor()
    else if (a === '--diff') o.diff = valor()
    else if (a === '--todo') o.todo = true
    else if (a === '--resumen') o.resumen = true
    else if (a === '--json') o.json = true
    else if (a === '--raiz') o.raiz = valor()
    else if (a === '-h' || a === '--ayuda' || a === '--help') o.ayuda = true
    else if (a.startsWith('-') && a !== '-') throw new Error(`opción desconocida: ${a}`)
    else o.ficheros.push(a)
  }
  if ([o.base !== null || (!o.todo && !o.ficheros.length && !o.diff), o.diff !== null, o.todo, o.ficheros.length > 0].filter(Boolean).length > 1) {
    throw new Error('usa solo uno de: --base, --diff, --todo o una lista de ficheros')
  }
  return o
}

const git = (raiz, args) => execFileSync('git', args, { cwd: raiz, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })

function leer(raiz, ruta) {
  try {
    return fs.readFileSync(path.join(raiz, ruta), 'utf8')
  } catch {
    return null
  }
}

/** Ejecuta el análisis; devuelve { modo, hallazgos, permitidos, analizados, salida, soloInforma }. */
export function analizar(opciones) {
  const raiz = resolverRaiz({ raiz: opciones.raiz })
  const cfg = configSenales(cargarConfig(raiz).senalesRa)
  let modo
  let entradas // [ruta, cambio|undefined]
  if (opciones.todo) {
    modo = 'todo el repositorio'
    entradas = git(raiz, ['ls-files']).split('\n').filter(Boolean).map(r => [r, undefined])
  } else if (opciones.ficheros.length) {
    modo = 'ficheros indicados'
    entradas = opciones.ficheros.map(f => [path.relative(raiz, path.resolve(f)).split(path.sep).join('/'), undefined])
  } else {
    let diff
    if (opciones.diff) {
      modo = `diff de ${opciones.diff === '-' ? 'la entrada estándar' : opciones.diff}`
      diff = fs.readFileSync(opciones.diff === '-' ? 0 : opciones.diff, 'utf8')
    } else {
      const base = opciones.base ?? cfg.base
      let desde
      try {
        desde = git(raiz, ['merge-base', base, 'HEAD']).trim()
      } catch {
        throw new Error(`no se encuentra la base ${base} (usa --base REF o "senalesRa.base")`)
      }
      modo = `diff contra ${base} (${desde.slice(0, 9)})`
      diff = git(raiz, ['diff', '-U0', '--relative', '--no-color', '--no-ext-diff', '--diff-filter=AMR', desde])
    }
    entradas = [...leerDiff(diff)]
  }
  const hallazgos = []
  const permitidos = []
  let analizados = 0
  for (const [ruta, cambio] of entradas) {
    if (!enAmbito(ruta, cfg)) continue
    const texto = leer(raiz, ruta)
    if (texto === null) continue
    analizados++
    const r = analizarFichero(ruta, texto, cambio, cfg)
    hallazgos.push(...r.hallazgos)
    permitidos.push(...r.permitidos)
  }
  const soloInforma = opciones.todo || opciones.ficheros.length > 0
  const bloqueos = hallazgos.filter(h => h.accion === 'BLOCK').length
  return { modo, analizados, hallazgos, permitidos, salida: !soloInforma && bloqueos > 0 ? 1 : 0, soloInforma }
}

function formatear(r, { resumen }) {
  const out = []
  out.push(`Señales RA (${r.modo}): ${r.analizados} ficheros analizados${r.soloInforma ? ', solo informa' : ''}.`)
  if (!resumen && r.hallazgos.length) {
    out.push('', '| ID | Acción | Fichero:línea | Fragmento |', '|---|---|---|---|')
    for (const h of r.hallazgos) out.push(`| ${h.id} | ${h.accion} | ${h.fichero}:${h.linea} | \`${h.texto.replace(/\|/g, '\\|').replace(/`/g, "'")}\` |`)
  }
  if (!resumen && r.permitidos.length) {
    out.push('', 'Permitidas con «ra-permitido»:')
    for (const h of r.permitidos) out.push(`  ${h.id} ${h.fichero}:${h.linea}: ${h.motivo}`)
  }
  const cuenta = recuento(r.hallazgos)
  out.push('', 'Recuento:')
  for (const id of Object.keys(ACCIONES)) {
    const c = cuenta[id]
    if (c) out.push(`  ${id} ${String(c.BLOCK + c.WARN).padStart(5)}  (BLOCK ${c.BLOCK}, WARN ${c.WARN})  ${DESCRIPCIONES[id]}`)
  }
  if (!r.hallazgos.length) out.push('  ninguna señal')
  out.push(`  permitidas: ${r.permitidos.length}`)
  if (r.salida) out.push('', 'FALLA: el cambio introduce señales BLOCK (refactorizar antes de ampliar, o «// ra-permitido: RA-NN <motivo>» con el sí de la persona responsable).')
  return out.join('\n')
}

function principal() {
  let o
  try {
    o = leerArgumentos(process.argv.slice(2))
  } catch (e) {
    console.error(`asdd-senales-ra: ${e.message}`)
    return 2
  }
  if (o.ayuda) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 17).map(l => l.replace(/^\/\/ ?/, '')).join('\n'))
    return 0
  }
  let r
  try {
    r = analizar(o)
  } catch (e) {
    console.error(`asdd-senales-ra: ${e.message}`)
    return 2
  }
  if (o.json) console.log(JSON.stringify({ ...r, recuento: recuento(r.hallazgos) }, null, 2))
  else console.log(formatear(r, o))
  return r.salida
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = principal()
}
