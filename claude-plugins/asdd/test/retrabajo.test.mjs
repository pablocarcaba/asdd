// Pruebas de scripts/asdd-retrabajo.mjs. Repositorio desechable; sin red ni gh.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import { configRetrabajo, esFusionDeRetrabajo, esRamaDeRetrabajo, esTareaDeRetrabajo, formatear, leerHistoria, medir } from '../scripts/asdd-retrabajo.mjs'

describe('clasificación', () => {
  it('tareas de UAT, de una incidencia o de arreglo son retrabajo', () => {
    assert.equal(esTareaDeRetrabajo('UAT-391-LISTA: la lista de pedidos distingue…'), true)
    assert.equal(esTareaDeRetrabajo('Ajuste de la ficha (#523)'), true)
    assert.equal(esTareaDeRetrabajo('Corrige el total del pedido'), true)
    assert.equal(esTareaDeRetrabajo('Crear entidad Cliente'), false)
  })
  it('ramas y mensajes de fusión', () => {
    assert.equal(esRamaDeRetrabajo('fix/uat-531-filtro'), true)
    assert.equal(esRamaDeRetrabajo('hotfix/1.2.5'), true)
    assert.equal(esRamaDeRetrabajo('uat'), true)
    assert.equal(esRamaDeRetrabajo('feat/exportar-facturas'), false)
    assert.equal(esFusionDeRetrabajo('merge(uat): #531, filtro de fechas'), true)
    assert.equal(esFusionDeRetrabajo('merge(release/1.3.0): altas en bloque L1-L3'), false)
    assert.equal(esFusionDeRetrabajo('Merge pull request #532 from org/release/1.2.0'), false)
    assert.equal(esFusionDeRetrabajo('feat(pedidos): exportación (#462)'), false)
  })
})

describe('medir', () => {
  const tareas = [
    { id: 'TASK-1', titulo: 'Crear A', ola: 'O45' },
    { id: 'TASK-2', titulo: 'UAT-400: arreglo', ola: 'O45' },
    { id: 'TASK-3', titulo: 'Crear B', ola: 'O46' },
  ]
  it('por olas cuenta solo las tareas de esas olas', () => {
    const m = medir({ tareas, historia: null, incidencias: null, olas: ['O45'] })
    assert.deepEqual(m.filas, [{ medida: 'Tareas de los planes', plan: 1, retrabajo: 1, porcentaje: '50 %' }])
    assert.match(formatear(m), /\| Tareas de los planes \| 1 \| 1 \| 50 % \|/)
    assert.match(formatear(m), /no disponibles/)
  })
  it('con un tramo, las tareas que citan sus commits, fusiones y líneas', () => {
    const historia = {
      conFusiones: true,
      desde: '2026-12-01',
      hasta: '2026-12-02',
      cambios: [
        { retrabajo: true, lineas: 30, tareas: ['TASK-2'] },
        { retrabajo: false, lineas: 70, tareas: [] },
      ],
    }
    const m = medir({ tareas, historia, incidencias: { total: 2, porTipo: { defecto: 1, ajuste: 1, duda: 0, otras: 0 } } })
    assert.deepEqual([m.filas[0].plan, m.filas[0].retrabajo], [0, 1])
    assert.deepEqual(m.filas[2], { medida: 'Líneas de código cambiadas', plan: 70, retrabajo: 30, porcentaje: '30 %' })
    assert.match(formatear(m), /Incidencias `uat` de GitHub: 2 \(defecto 1, ajuste 1/)
  })
})

describe('configuración', () => {
  it('valores por defecto y validación', () => {
    assert.equal(configRetrabajo({}).etiqueta, 'uat')
    assert.deepEqual(configRetrabajo({ rutasDeCodigo: ['src'] }).rutasDeCodigo, ['src'])
    assert.throws(() => configRetrabajo({ otra: 1 }), /clave desconocida/)
    assert.throws(() => configRetrabajo({ rutasDeCodigo: ['../fuera'] }), /relativos/)
    assert.throws(() => configRetrabajo({ rutasDeCodigo: ['--output=x'] }), /relativos/)
  })
})

describe('leerHistoria', () => {
  it('cuenta las fusiones hoja y no las contenedor', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retrabajo-'))
    const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString()
    git('init', '-q', '-b', 'develop')
    git('config', 'user.email', 'prueba@example.invalid')
    git('config', 'user.name', 'Prueba')
    fs.mkdirSync(path.join(dir, 'libs'))
    const escribir = (f, n) => fs.writeFileSync(path.join(dir, 'libs', f), 'x\n'.repeat(n))
    escribir('base.ts', 1)
    git('add', '-A')
    git('commit', '-qm', 'base')
    const base = git('rev-parse', 'HEAD').trim()
    git('checkout', '-qb', 'release/1')
    git('checkout', '-qb', 'fix/uat-1-algo')
    escribir('arreglo.ts', 3)
    git('add', '-A')
    git('commit', '-qm', 'arreglo (TASK-2)')
    git('checkout', '-q', 'release/1')
    git('merge', '-q', '--no-ff', '-m', "Merge branch 'fix/uat-1-algo'", 'fix/uat-1-algo')
    git('checkout', '-qb', 'feat/nueva')
    escribir('nueva.ts', 5)
    git('add', '-A')
    git('commit', '-qm', 'nueva')
    git('checkout', '-q', 'release/1')
    git('merge', '-q', '--no-ff', '-m', 'merge(release/1): funcionalidad nueva', 'feat/nueva')
    git('checkout', '-q', 'develop')
    git('merge', '-q', '--no-ff', '-m', 'Merge pull request #9 from org/release/1', 'release/1')
    const h = leerHistoria(dir, `${base}..develop`)
    assert.equal(h.conFusiones, true)
    assert.equal(h.cambios.length, 2)
    const porRetrabajo = Object.fromEntries(h.cambios.map(c => [c.retrabajo, c.lineas]))
    assert.deepEqual(porRetrabajo, { true: 3, false: 5 })
    assert.deepEqual(h.cambios.find(c => c.retrabajo).tareas, ['TASK-2'])
  })
})
