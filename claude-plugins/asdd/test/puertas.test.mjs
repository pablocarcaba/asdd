// Pruebas del guardián de las puertas (scripts/lib/puertas.mjs), de la acción
// «puerta» de asdd-hook.mjs y de las advertencias de reapertura del estado.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { contenidoNuevo, evidenciaDePuerta, mencionaDecision, mencionaVersion, revisarHerramienta } from '../scripts/lib/puertas.mjs'

const cabecera = ({ estado = 'borrador', version = 3, validacion = 'pendiente', qa = 'pendiente', seguridad = 'pendiente' } = {}) =>
  `---\nid: SPEC-009\ntitulo: Prueba\nestado: ${estado}\nnivel: S\nversion: ${version}\npuertas:\n  validacion: ${validacion}\n  qa: ${qa}\n  seguridad: ${seguridad}\n  accesibilidad: pendiente\n---\n\n# Requirements\n`

function proyecto({ spec = cabecera(), ficheros = {} } = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'puertas-'))
  const carpeta = path.join(raiz, '.claude/specs/prueba')
  fs.mkdirSync(carpeta, { recursive: true })
  fs.writeFileSync(path.join(carpeta, 'requirements.md'), spec)
  for (const [n, t] of Object.entries(ficheros)) fs.writeFileSync(path.join(carpeta, n), t)
  return { raiz, carpeta, specs: path.join(raiz, '.claude/specs'), req: path.join(carpeta, 'requirements.md') }
}

const revisar = (p, herramienta, entrada) => revisarHerramienta({ herramienta, entrada, specs: p.specs, raiz: p.raiz })

describe('versiones y decisiones', () => {
  it('versión entera o con puntos, sin confundir 0.9.4 con 0.9.49', () => {
    assert.equal(mencionaVersion('delta de la v0.1.7 (cabecera `version: 7`)', 7), true)
    assert.equal(mencionaVersion('cabecera versión 17', 7), false)
    assert.equal(mencionaVersion('La Spec es la v0.1.7, el diseño el v0.1.3', 7), true)
    assert.equal(mencionaVersion('La Spec es la v0.1.17', 7), false)
    assert.equal(mencionaVersion('Spec v0.9.49 aprobada', '0.9.49'), true)
    assert.equal(mencionaVersion('Spec v0.9.49', '0.9.4'), false)
  })
  it('PASSED no es PASSED_WITH_WARNINGS', () => {
    assert.equal(mencionaDecision('**PASSED_WITH_WARNINGS**', 'avisos'), true)
    assert.equal(mencionaDecision('**PASSED_WITH_WARNINGS**', 'pasada'), false)
    assert.equal(mencionaDecision('Estado: **PASSED** (0 BLOCKING)', 'pasada'), true)
  })
})

describe('evidenciaDePuerta', () => {
  it('validación: la versión y la decisión tienen que estar en la misma revisión', () => {
    const p = proyecto({
      ficheros: {
        'spec-validation-report.md': '# Informe\n\n## Revisión 2: delta de la versión 3\n\nEstado: **PASSED**\n\n## Revisión 1: versión 2\n\n**PASSED_WITH_WARNINGS**\n',
      },
    })
    assert.equal(evidenciaDePuerta(p.carpeta, 'validacion', 'pasada', 3).ok, true)
    assert.equal(evidenciaDePuerta(p.carpeta, 'validacion', 'avisos', 3).ok, false)
  })
  it('QA y seguridad: un informe con la versión y la decisión', () => {
    const p = proyecto({ ficheros: { 'qa-ola-3.md': 'Spec versión 3\n## Decisión: **PASSED_WITH_WARNINGS**\n' } })
    assert.equal(evidenciaDePuerta(p.carpeta, 'qa', 'avisos', 3).ok, true)
    const r = evidenciaDePuerta(p.carpeta, 'seguridad', 'avisos', 3)
    assert.equal(r.ok, false)
    assert.match(r.motivo, /no hay security-gate/)
  })
})

describe('contenidoNuevo', () => {
  it('aplica Edit, MultiEdit y replace_all; null si old_string no está', () => {
    assert.equal(contenidoNuevo('Edit', { old_string: 'a', new_string: 'b' }, 'a a'), 'b a')
    assert.equal(contenidoNuevo('Edit', { old_string: 'a', new_string: 'b', replace_all: true }, 'a a'), 'b b')
    assert.equal(contenidoNuevo('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'b a', new_string: 'c' }] }, 'a a'), 'c')
    assert.equal(contenidoNuevo('Edit', { old_string: 'x', new_string: 'y' }, 'a'), null)
    assert.equal(contenidoNuevo('Edit', { old_string: 'a', new_string: '$&$&' }, 'a'), '$&$&')
  })
})

describe('revisarHerramienta', () => {
  it('deniega estado: aprobada con Edit o con Write', () => {
    const p = proyecto({ spec: cabecera({ estado: 'validada', validacion: 'pasada' }) })
    let r = revisar(p, 'Edit', { file_path: p.req, old_string: 'estado: validada', new_string: 'estado: aprobada' })
    assert.equal(r.decision, 'denegar')
    assert.match(r.motivo, /aprobada/)
    r = revisar(p, 'Write', { file_path: p.req, content: cabecera({ estado: 'aprobada', validacion: 'pasada' }) })
    assert.equal(r.decision, 'denegar')
  })
  it('permite tocar el cuerpo de una spec ya aprobada y pasar de aprobada a en_curso', () => {
    const p = proyecto({ spec: cabecera({ estado: 'aprobada', validacion: 'pasada' }) })
    assert.equal(revisar(p, 'Edit', { file_path: p.req, old_string: '# Requirements', new_string: '# Requisitos' }).decision, 'permitir')
    assert.equal(revisar(p, 'Edit', { file_path: p.req, old_string: 'estado: aprobada', new_string: 'estado: en_curso' }).decision, 'permitir')
  })
  it('validación pasada sin informe de esa versión: deniega; con él, permite', () => {
    const p = proyecto()
    const edicion = { file_path: p.req, old_string: 'estado: borrador', new_string: 'estado: validada' }
    const conPuerta = { file_path: p.req, content: cabecera({ estado: 'validada', validacion: 'pasada' }) }
    assert.equal(revisar(p, 'Edit', edicion).decision, 'permitir')
    let r = revisar(p, 'Write', conPuerta)
    assert.equal(r.decision, 'denegar')
    assert.match(r.motivo, /spec-validation-report\.md/)
    fs.writeFileSync(path.join(p.carpeta, 'spec-validation-report.md'), '## Revisión 1: versión 3\n\n**PASSED**\n')
    r = revisar(p, 'Write', conPuerta)
    assert.equal(r.decision, 'permitir')
  })
  it('qa avisos con un informe de otra versión: deniega', () => {
    const p = proyecto({ ficheros: { 'qa-report.md': 'Spec versión 2\n**PASSED_WITH_WARNINGS**\n' } })
    const r = revisar(p, 'Edit', { file_path: p.req, old_string: 'qa: pendiente', new_string: 'qa: avisos' })
    assert.equal(r.decision, 'denegar')
    assert.match(r.motivo, /versión 3/)
  })
  it('bloqueada o pendiente no piden evidencia; una puerta que no cambia tampoco', () => {
    const p = proyecto({ spec: cabecera({ qa: 'avisos' }) })
    assert.equal(revisar(p, 'Edit', { file_path: p.req, old_string: 'seguridad: pendiente', new_string: 'seguridad: bloqueada' }).decision, 'permitir')
    assert.equal(revisar(p, 'Edit', { file_path: p.req, old_string: 'titulo: Prueba', new_string: 'titulo: Otra' }).decision, 'permitir')
  })
  it('subir la versión deja qa y seguridad como estaban, pero no la validación pasada', () => {
    const p = proyecto({ spec: cabecera({ estado: 'validada', validacion: 'pasada', qa: 'avisos', seguridad: 'avisos' }) })
    assert.equal(revisar(p, 'Write', { file_path: p.req, content: cabecera({ version: 4, validacion: 'pendiente', qa: 'avisos', seguridad: 'avisos' }) }).decision, 'permitir')
    assert.equal(revisar(p, 'Write', { file_path: p.req, content: cabecera({ version: 4, validacion: 'pasada', qa: 'avisos' }) }).decision, 'denegar')
  })
  it('tareas: deniega una tarea nueva en aprobada', () => {
    const p = proyecto()
    const tareas = path.join(p.carpeta, 'tasks.md')
    fs.writeFileSync(tareas, '---\nspec: SPEC-009\nversion: 1\ntareas:\n  - id: TASK-001\n    titulo: A\n    estado: validada\n---\n')
    const r = revisar(p, 'Edit', { file_path: tareas, old_string: 'estado: validada', new_string: 'estado: aprobada' })
    assert.equal(r.decision, 'denegar')
    assert.match(r.motivo, /TASK-001/)
  })
  it('Bash: deniega sed -i que escribe aprobada; permite grep y los mensajes de commit', () => {
    const p = proyecto()
    assert.equal(revisar(p, 'Bash', { command: "sed -i '' 's/estado: validada/estado: aprobada/' .claude/specs/x/requirements.md" }).decision, 'denegar')
    assert.equal(revisar(p, 'Bash', { command: 'grep -n "estado: aprobada" .claude/specs/x/requirements.md > /tmp/x' }).decision, 'permitir')
    assert.equal(revisar(p, 'Bash', { command: 'git commit -m "merge: Spec v0.9.51 aprobada, estado de tasks.md"' }).decision, 'permitir')
  })
  it('a prueba de fallos: cabecera rota o fichero fuera de las specs, permite', () => {
    const p = proyecto({ spec: '---\nid: [roto\n---\n' })
    const r = revisar(p, 'Edit', { file_path: p.req, old_string: 'id: [roto', new_string: 'id: [roto\nestado: aprobada' })
    assert.equal(r.decision, 'permitir')
    assert.equal(r.avisos.length, 1)
    assert.equal(revisar(p, 'Write', { file_path: path.join(p.raiz, 'docs/x.md'), content: 'estado: aprobada' }).decision, 'permitir')
  })
})

describe('asdd-hook.mjs puerta', () => {
  const HOOK = fileURLToPath(new URL('../scripts/asdd-hook.mjs', import.meta.url))
  const correr = (p, entrada) =>
    execFileSync('node', [HOOK, 'puerta'], { input: JSON.stringify({ cwd: p.raiz, ...entrada }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: p.raiz } })

  it('deniega con la decisión «deny» en JSON y sale con 0', () => {
    const p = proyecto({ spec: cabecera({ estado: 'validada' }) })
    const salida = correr(p, { tool_name: 'Edit', tool_input: { file_path: p.req, old_string: 'estado: validada', new_string: 'estado: aprobada' } })
    const json = JSON.parse(salida)
    assert.equal(json.hookSpecificOutput.permissionDecision, 'deny')
    assert.equal(json.hookSpecificOutput.hookEventName, 'PreToolUse')
  })
  it('no dice nada cuando permite, ni con una entrada que no es JSON', () => {
    const p = proyecto()
    assert.equal(correr(p, { tool_name: 'Bash', tool_input: { command: 'ls' } }), '')
    assert.equal(execFileSync('node', [HOOK, 'puerta'], { input: 'no es json', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: p.raiz } }), '')
  })
  it('con "guardianDePuertas": false no revisa nada', () => {
    const p = proyecto({ spec: cabecera({ estado: 'validada' }) })
    fs.writeFileSync(path.join(p.raiz, '.claude/asdd.config.json'), JSON.stringify({ guardianDePuertas: false }))
    assert.equal(correr(p, { tool_name: 'Edit', tool_input: { file_path: p.req, old_string: 'estado: validada', new_string: 'estado: aprobada' } }), '')
  })
})

describe('reapertura de una spec en el estado', () => {
  it('una puerta pasada sin evidencia de la versión actual es una advertencia, no un aviso', async () => {
    const { cargarConfig } = await import('../scripts/lib/config.mjs')
    const { generarEstado } = await import('../scripts/lib/estado.mjs')
    const p = proyecto({
      spec: cabecera({ estado: 'implementada', version: 4, validacion: 'pasada', qa: 'avisos' }),
      ficheros: { 'spec-validation-report.md': '## Revisión 2: versión 4\n**PASSED**\n', 'qa-report.md': 'Spec versión 3\n**PASSED_WITH_WARNINGS**\n' },
    })
    const estado = generarEstado(cargarConfig(p.raiz))
    assert.deepEqual(estado.avisos.filter(a => /puertas/.test(a.mensaje)), [])
    assert.equal(estado.advertencias.length, 1)
    assert.match(estado.advertencias[0].mensaje, /puertas\.qa: avisos sin evidencia de la versión 4/)
  })
})
