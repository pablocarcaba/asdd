// Pruebas de los detectores de señales RA (scripts/lib/senales-ra.mjs) y de la
// orden asdd-senales-ra.mjs. Fragmentos de código inventados, uno por
// detector, con su caso negativo, con la configuración por defecto del marco.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { analizarFichero, configSenales, cuerposDeBucles, enAmbito, enmascarar, funcionQueContiene, globARegex, leerDiff, permitido, recuento } from '../scripts/lib/senales-ra.mjs'

const APP = 'libs/pedidos/application/src/caso.ts'
const PG = 'libs/adapters/postgres/src/pedidos/repositorio-pg.ts'
const WEB = 'apps/web/src/paginas/Pantalla.tsx'

const ids = (ruta, texto, cambio) => analizarFichero(ruta, texto, cambio).hallazgos.map(h => `${h.id}:${h.linea}:${h.accion}`)

describe('ámbito y configuración', () => {
  it('por defecto: src/, libs/, apps/…, sin pruebas ni generados', () => {
    assert.equal(enAmbito(APP), true)
    assert.equal(enAmbito('src/pedidos/caso.js'), true)
    assert.equal(enAmbito('libs/pedidos/application/src/caso.spec.ts'), false)
    assert.equal(enAmbito('libs/pedidos/application/src/testing/memoria.ts'), false)
    assert.equal(enAmbito('libs/db/src/generated/esquema.ts'), false)
    assert.equal(enAmbito('tools/scripts/x.ts'), false)
  })
  it('"excluir" se suma a lo que nunca se analiza, y las categorías se cambian por globs', () => {
    const cfg = configSenales({ excluir: ['legacy/**'], incluir: ['legacy/**', 'core/**'], aplicacion: ['core/*/casos/**'] })
    assert.equal(enAmbito('legacy/src/Code.ts', cfg), false)
    assert.equal(enAmbito('core/pedidos/casos/alta.ts', cfg), true)
    assert.equal(enAmbito(APP, cfg), false)
    const t = ['for (const id of ids) {', '  await this.d.lineas.lineaPorId(id)', '}'].join('\n')
    assert.deepEqual(analizarFichero('core/pedidos/casos/alta.ts', t, undefined, cfg).hallazgos.map(h => h.id), ['RA-01'])
    assert.deepEqual(analizarFichero('core/pedidos/otros/alta.ts', t, undefined, cfg).hallazgos, [])
  })
  it('rechaza claves desconocidas y valores que no son del tipo esperado', () => {
    assert.throws(() => configSenales({ rutas: [] }), /clave desconocida/)
    assert.throws(() => configSenales({ web: 'apps/web' }), /lista de textos/)
    assert.throws(() => configSenales({ limiteFichero: 0 }), /entero/)
  })
  it('globARegex: ** cruza carpetas, * no', () => {
    assert.equal(globARegex('**/web/**').test('apps/web/src/a.tsx'), true)
    assert.equal(globARegex('**/web/**').test('web/a.tsx'), true)
    assert.equal(globARegex('src/*.ts').test('src/a/b.ts'), false)
    assert.equal(globARegex('src/*.ts').test('src/b.ts'), true)
  })
})

describe('enmascarar', () => {
  it('conserva longitud y saltos; quita comentarios y, en el código, el texto de las cadenas', () => {
    const t = "const a = '{' // }\nconst b = `x ${ y({}) } {`\n/* { */"
    const { sinComentarios, codigo } = enmascarar(t)
    assert.equal(sinComentarios.length, t.length)
    assert.equal(codigo.split('\n').length, 3)
    assert.ok(!sinComentarios.includes('// }'))
    assert.ok(sinComentarios.includes("'{'"))
    assert.equal((codigo.match(/\{/g) ?? []).length, (codigo.match(/\}/g) ?? []).length)
  })
})

describe('RA-01 N+1', () => {
  it('await de un contrato dentro de un for…of es BLOCK', () => {
    const t = ['async ejecutar(ids) {', '  for (const id of ids) {', '    const r = await this.d.lineas.lineaPorId(id)', '  }', '}'].join('\n')
    assert.deepEqual(ids(APP, t), ['RA-01:3:BLOCK'])
  })
  it('también en un map async y en un for de una sola línea', () => {
    const t = ['await Promise.all(ids.map(async (id) => {', '  return await this.d.facturas.factura(id)', '}))', 'for (const x of xs) await this.d.clientes.cliente(x)'].join('\n')
    assert.deepEqual(ids(APP, t), ['RA-01:2:BLOCK', 'RA-01:4:BLOCK'])
  })
  it('en un adaptador, una consulta de Kysely en un while', () => {
    const t = ['while (pendientes.length) {', '  await this.trx.selectFrom("t").where("id", "=", 1).execute()', '}'].join('\n')
    assert.deepEqual(ids(PG, t), ['RA-01:2:BLOCK'])
  })
  it('negativo: la carga antes del bucle, el reloj dentro y un map sin async', () => {
    const t = [
      'const todas = await this.d.lineas.lineasDePedido(id)',
      'for (const r of todas) {',
      '  const hoy = await this.d.reloj.ahora()',
      '}',
      'const up = migraciones.map((m) => ({ up: async () => await sql`x`.execute(db) }))',
    ].join('\n')
    assert.deepEqual(ids(APP, t), [])
  })
  it('cuerposDeBucles encuentra for, while y map async', () => {
    const { codigo } = enmascarar('for (;;) { a() }\nwhile (x) y()\nxs.map(async (x) => x)')
    assert.equal(cuerposDeBucles(codigo).length, 3)
  })
})

describe('RA-02 cargar para contar', () => {
  it('await (…).length es WARN', () => {
    assert.deepEqual(ids(APP, 'const n = (await this.d.lineas.lineasDePedido(id)).length'), ['RA-02:1:WARN'])
  })
  it('negativo: un recuento en SQL', () => {
    assert.deepEqual(ids(APP, 'const n = await this.d.lineas.recuentoDePedido(id)'), [])
  })
})

describe('RA-05 bloqueo en una lectura', () => {
  it('forUpdate en una función de lectura es BLOCK', () => {
    const t = ['async consultarPedido(id) {', '  return this.trx.selectFrom("r").forUpdate().execute()', '}'].join('\n')
    assert.deepEqual(ids(PG, t), ['RA-05:2:BLOCK'])
  })
  it('FOR UPDATE dentro del SQL de una plantilla también cuenta', () => {
    const t = ['leerSaldo = async (id) => {', '  return sql`SELECT * FROM s WHERE id = ${id} FOR UPDATE`.execute(this.trx)', '}'].join('\n')
    assert.deepEqual(ids(PG, t), ['RA-05:2:BLOCK'])
  })
  it('negativo: en una escritura, en un comentario o con bloqueo opcional', () => {
    const t = [
      'async guardarPedido(r) {',
      '  // antes se hacía FOR UPDATE aquí',
      '  await this.trx.selectFrom("r").forUpdate().execute()',
      '}',
      'async leerPedido(id, bloquear) {',
      '  return (bloquear ? consulta.forUpdate() : consulta).execute()',
      '}',
    ].join('\n')
    assert.deepEqual(ids(PG, t), [])
  })
  it('funcionQueContiene da el método más interior', () => {
    const t = 'class A {\n  async leerX(a: number): Promise<void> {\n    if (a) {\n      hola()\n    }\n  }\n}'
    const { codigo } = enmascarar(t)
    assert.equal(funcionQueContiene(codigo, t.indexOf('hola')), 'leerX')
  })
})

describe('RA-13 E/S externa en una transacción', () => {
  it('el correo dentro de unidadDeTrabajo.ejecutar es BLOCK; un PDF, WARN', () => {
    const t = [
      'await this.d.unidadDeTrabajo.ejecutar(async (ctx) => {',
      '  await this.d.correo.enviar(mensaje)',
      '  await this.d.generadorDePdf.generar(factura)',
      '})',
    ].join('\n')
    assert.deepEqual(ids(APP, t), ['RA-13:2:BLOCK', 'RA-13:3:WARN'])
  })
  it('negativo: el correo después de cerrar la transacción', () => {
    const t = ['const r = await this.d.unidadDeTrabajo.ejecutar(async (ctx) => ok(1))', 'await this.d.correo.enviar(mensaje)'].join('\n')
    assert.deepEqual(ids(APP, t), [])
  })
})

describe('RA-14 operaciones opcionales', () => {
  it('una operación opcional en un contrato es BLOCK', () => {
    const t = ['export interface ConsultaDeDeuda {', '  deuda(id: Id): Promise<number>', '  recuento?(id: Id): Promise<number>', '}'].join('\n')
    assert.deepEqual(ids('libs/contracts/src/consulta-de-deuda.ts', t), ['RA-14:3:BLOCK'])
  })
  it('el camino de reserva en el caso de uso es BLOCK', () => {
    const t = ['if (this.d.lineas.recuento === undefined) return this.lento()', 'const n = await this.d.lineas.recuento?.(id)'].join('\n')
    assert.deepEqual(ids(APP, t), ['RA-14:1:BLOCK', 'RA-14:2:BLOCK'])
  })
  it('negativo: un campo opcional de datos no es una operación', () => {
    assert.deepEqual(ids('libs/contracts/src/x.ts', 'export interface X {\n  nota?: string\n}'), [])
  })
})

describe('RA-15 ficheros dios', () => {
  const largo = n => Array.from({ length: n }, (_, i) => `const v${i} = ${i}`).join('\n') + '\n'
  it('un .tsx de más de 400 líneas que crece es WARN', () => {
    const r = ids(WEB, largo(401), { añadidas: new Set([10, 11]), borradas: 1 })
    assert.deepEqual(r, ['RA-15:10:WARN'])
  })
  it('negativo: si el diff no lo hace crecer, o un .ts de 801 frente a 800', () => {
    assert.deepEqual(ids(WEB, largo(401), { añadidas: new Set([10]), borradas: 3 }), [])
    assert.deepEqual(ids(APP, largo(800)), [])
    assert.deepEqual(ids(APP, largo(801)), ['RA-15:1:WARN'])
  })
})

describe('RA-16 dependencias', () => {
  const deps = n => ['export interface DependenciasDelCaso {', ...Array.from({ length: n }, (_, i) => `  readonly d${i}: Algo<{ a: number }>`), '}'].join('\n')
  it('más de 10 campos es WARN si el diff toca la interfaz', () => {
    assert.deepEqual(ids(APP, deps(11), { añadidas: new Set([5]), borradas: 0 }), ['RA-16:1:WARN'])
  })
  it('negativo: 10 campos, o el diff fuera de la interfaz', () => {
    assert.deepEqual(ids(APP, deps(10)), [])
    assert.deepEqual(ids(APP, deps(11) + '\nconst x = 1', { añadidas: new Set([14]), borradas: 0 }), [])
  })
})

describe('RA-17 importes con number', () => {
  it('Number() o toFixed(2) con un importe es BLOCK, también en la web', () => {
    assert.deepEqual(ids(WEB, 'const total = filas.reduce((a, f) => a + Number(f.importe), 0)'), ['RA-17:1:BLOCK'])
    assert.deepEqual(ids(WEB, 'const t = saldo.toFixed(2)'), ['RA-17:1:BLOCK'])
  })
  it('negativo: recuentos, Decimal y toFixed() de Decimal.js', () => {
    assert.deepEqual(ids(PG, 'return { total: Number(fila.total), numeroDeCuotas: Number(f.cuotas) }'), [])
    assert.deepEqual(ids(APP, 'const base = Cantidad.de(a.importe.valor.plus(b).toFixed())'), [])
  })
})

describe('RA-19 hora en los repositorios', () => {
  it('new Date() y now() del SQL son WARN', () => {
    assert.deepEqual(ids(PG, 'set({ actualizado_en: new Date() })\nset({ en: sql`now()` })'), ['RA-19:1:WARN', 'RA-19:2:WARN'])
  })
  it('negativo: la hora del Reloj, una fecha dada y fuera de postgres', () => {
    assert.deepEqual(ids(PG, 'set({ actualizado_en: this.reloj.ahora() })\nconst d = new Date(texto)\nconst t = performance.now()'), [])
    assert.deepEqual(ids(APP, 'const d = new Date()'), [])
  })
})

describe('RA-11 sondeos a mano en la web', () => {
  it('for(;;) con setTimeout es WARN', () => {
    const t = ['async function seguir() {', '  for (;;) {', '    await new Promise((r) => setTimeout(r, 2000))', '  }', '}'].join('\n')
    assert.deepEqual(ids(WEB, t), ['RA-11:2:WARN'])
  })
  it('negativo: un bucle infinito sin espera, o fuera de la web', () => {
    assert.deepEqual(ids(WEB, 'while (true) {\n  if (x()) break\n}'), [])
    assert.deepEqual(ids(APP, 'for (;;) {\n  setTimeout(f, 1)\n}'), [])
  })
})

describe('diff y supresiones', () => {
  it('con un diff solo cuentan las líneas añadidas', () => {
    const t = ['for (const id of ids) {', '  await this.d.lineas.lineaPorId(id)', '  await this.d.facturas.factura(id)', '}'].join('\n')
    assert.deepEqual(ids(APP, t, { añadidas: new Set([3]), borradas: 0 }), ['RA-01:3:BLOCK'])
    assert.deepEqual(ids(APP, t, { añadidas: new Set([1]), borradas: 0 }), [])
  })
  it('«ra-permitido» en la línea o en la de encima la suprime y la lista con su motivo', () => {
    const t = [
      'for (const id of ids) {',
      '  // ra-permitido: RA-01 lote de 3 como máximo (aprobado por la persona responsable)',
      '  await this.d.lineas.lineaPorId(id)',
      '  await this.d.facturas.factura(id) // ra-permitido: RA-02 otro id, no vale',
      '}',
    ].join('\n')
    const r = analizarFichero(APP, t)
    assert.deepEqual(r.hallazgos.map(h => `${h.id}:${h.linea}`), ['RA-01:4'])
    assert.equal(r.permitidos.length, 1)
    assert.equal(r.permitidos[0].motivo, 'lote de 3 como máximo (aprobado por la persona responsable)')
    assert.equal(permitido(['{/* ra-permitido: RA-17 total del servidor */}', 'x'], 2, 'RA-17'), 'total del servidor')
  })
  it('leerDiff da las líneas añadidas y las borradas de cada fichero', () => {
    const d = [
      'diff --git a/libs/a.ts b/libs/a.ts',
      '--- a/libs/a.ts',
      '+++ b/libs/a.ts',
      '@@ -3,0 +4,2 @@',
      '+x',
      '+y',
      '@@ -10 +12 @@',
      '-viejo',
      '+nuevo',
      'diff --git a/libs/b.ts b/libs/b.ts',
      '--- a/libs/b.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-z',
    ].join('\n')
    const c = leerDiff(d)
    assert.deepEqual([...c.keys()], ['libs/a.ts'])
    assert.deepEqual([...c.get('libs/a.ts').añadidas], [4, 5, 12])
    assert.equal(c.get('libs/a.ts').borradas, 1)
  })
  it('recuento por señal y acción', () => {
    assert.deepEqual(recuento([{ id: 'RA-01', accion: 'BLOCK' }, { id: 'RA-01', accion: 'BLOCK' }, { id: 'RA-15', accion: 'WARN' }]), {
      'RA-01': { BLOCK: 2, WARN: 0 },
      'RA-15': { BLOCK: 0, WARN: 1 },
    })
  })
})

describe('la orden asdd-senales-ra.mjs', () => {
  const ORDEN = fileURLToPath(new URL('../scripts/asdd-senales-ra.mjs', import.meta.url))
  const correr = (args, cwd) => {
    try {
      return { codigo: 0, salida: execFileSync('node', [ORDEN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } }) }
    } catch (e) {
      return { codigo: e.status, salida: `${e.stdout}${e.stderr}` }
    }
  }
  const repo = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'senales-ra-'))
    const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' })
    git('init', '-q', '-b', 'develop')
    git('config', 'user.email', 'prueba@example.invalid')
    git('config', 'user.name', 'Prueba')
    fs.mkdirSync(path.dirname(path.join(dir, APP)), { recursive: true })
    const f = path.join(dir, APP)
    fs.writeFileSync(f, 'for (const id of ids) {\n  await this.d.lineas.lineaPorId(id)\n}\n')
    git('add', '-A')
    git('commit', '-qm', 'base')
    return { dir, f, git }
  }

  it('sale con 0 si el diff no añade señales BLOCK aunque el código anterior las tenga', () => {
    const { dir, f, git } = repo()
    fs.appendFileSync(f, 'const x = 1\n')
    git('commit', '-qam', 'cambio')
    const r = correr(['--base', 'HEAD~1'], dir)
    assert.equal(r.codigo, 0, r.salida)
    assert.match(r.salida, /ninguna señal/)
  })
  it('sale con 1 si el diff añade una señal BLOCK, y con 0 si está permitida', () => {
    const { dir, f, git } = repo()
    fs.writeFileSync(f, 'for (const id of ids) {\n  await this.d.lineas.lineaPorId(id)\n  await this.d.facturas.factura(id)\n}\n')
    git('commit', '-qam', 'cambio')
    let r = correr(['--base', 'HEAD~1'], dir)
    assert.equal(r.codigo, 1, r.salida)
    assert.match(r.salida, /RA-01 \| BLOCK \| libs\/pedidos\/application\/src\/caso\.ts:3/)
    fs.writeFileSync(f, 'for (const id of ids) {\n  await this.d.lineas.lineaPorId(id)\n  await this.d.facturas.factura(id) // ra-permitido: RA-01 prueba\n}\n')
    git('commit', '-qam', 'permitido')
    r = correr(['--base', 'HEAD~2'], dir)
    assert.equal(r.codigo, 0, r.salida)
    assert.match(r.salida, /permitidas: 1/)
  })
  it('sin --base usa "senalesRa.base" de la configuración', () => {
    const { dir, f, git } = repo()
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.claude/asdd.config.json'), JSON.stringify({ senalesRa: { base: 'HEAD~1' } }))
    fs.appendFileSync(f, 'for (const x of xs) await this.d.clientes.cliente(x)\n')
    git('add', '-A')
    git('commit', '-qm', 'cambio')
    const r = correr([], dir)
    assert.equal(r.codigo, 1, r.salida)
    assert.match(r.salida, /diff contra HEAD~1/)
  })
  it('--todo solo informa (salida 0) y una opción desconocida sale con 2', () => {
    const { dir } = repo()
    const r = correr(['--todo', '--resumen'], dir)
    assert.equal(r.codigo, 0)
    assert.match(r.salida, /RA-01\s+1 {2}\(BLOCK 1, WARN 0\)/)
    assert.equal(correr(['--no-existe'], dir).codigo, 2)
  })
})
