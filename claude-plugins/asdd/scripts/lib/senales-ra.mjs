// Detectores de las señales de diseño agotado que se pueden ver de forma
// mecánica (regla refactorizar-antes-de-ampliar.md del marco, RA-01 a RA-20).
// Son heurísticas sobre el texto de TypeScript y JavaScript, sin compilar: un
// detector puede dar falsos positivos (se suprimen con
// «// ra-permitido: RA-NN <motivo>» en la línea o en la de encima) y no ve todo
// lo que ve una persona. No sustituyen la revisión de QA; la adelantan.
//
// Lógica pura, sin E/S: recibe la ruta (relativa a la raíz, con «/»), el texto
// del fichero y la configuración (configSenales) y devuelve hallazgos
// { id, accion, linea, texto }.
//
// Configuración: clave "senalesRa" de .claude/asdd.config.json. Cada clave es
// opcional; las listas de rutas son globs relativos a la raíz (**, *, ?):
//   base                rama contra la que se compara el diff ("origin/main")
//   incluir             dónde se busca (src/**, libs/**, apps/**, packages/**…)
//   excluir             se suma a lo que nunca se analiza (pruebas, generados,
//                       dist, node_modules): p. ej. fuentes que no se leen
//   aplicacion          casos de uso y servicios de aplicación (RA-01)
//   adaptadores         adaptadores e infraestructura (RA-01, RA-02)
//   repositoriosBd      repositorios de base de datos (RA-19)
//   contratos           contratos y puertos entre módulos (RA-14)
//   web                 la interfaz (RA-11, RA-14)
//   servidor            módulos, API y worker (RA-02, RA-14); por defecto, todo
//                       lo incluido que no es web
//   limiteFichero       líneas de un fichero dios (800)
//   limiteComponente    líneas de un .tsx/.jsx (400)
//   limiteDependencias  campos de una interfaz Dependencias/Dependencies/Deps (10)
//   palabrasDeDinero    nombres que indican un importe (RA-17)
//   serviciosExternos   nombres de clientes de servicios externos (RA-13)

export const LIMITE_FICHERO = 800
export const LIMITE_TSX = 400
export const LIMITE_DEPENDENCIAS = 10

/** Acción de cada señal según la regla (BLOCK o WARN). */
export const ACCIONES = Object.freeze({
  'RA-01': 'BLOCK',
  'RA-02': 'WARN', // heurística: cargar para contar (la regla dice BLOCK; aquí solo se avisa)
  'RA-05': 'BLOCK',
  'RA-11': 'WARN',
  'RA-13': 'WARN', // BLOCK solo si la llamada es al correo, la plataforma u otro servicio externo
  'RA-14': 'BLOCK',
  'RA-15': 'WARN',
  'RA-16': 'WARN',
  'RA-17': 'BLOCK',
  'RA-19': 'WARN',
})

export const DESCRIPCIONES = Object.freeze({
  'RA-01': 'consulta o llamada a contrato dentro de un bucle (N+1)',
  'RA-02': 'cargar entidades solo para contar o filtrar',
  'RA-05': 'bloqueo (FOR UPDATE) en una lectura',
  'RA-11': 'sondeo hecho a mano en la web',
  'RA-13': 'E/S externa dentro de una transacción',
  'RA-14': 'operación opcional en un contrato o camino de reserva',
  'RA-15': 'fichero dios que crece',
  'RA-16': 'demasiadas dependencias',
  'RA-17': 'importe con number',
  'RA-19': 'hora técnica fuera del Reloj en un repositorio',
})

// ---------------------------------------------------------------------------
// Configuración

export const POR_DEFECTO = Object.freeze({
  base: 'origin/main',
  incluir: ['src/**', 'lib/**', 'libs/**', 'app/**', 'apps/**', 'packages/**', 'modules/**', 'server/**', 'client/**'],
  excluir: [],
  aplicacion: ['**/application/**', '**/aplicacion/**', '**/use-cases/**', '**/usecases/**', '**/casos-de-uso/**', '**/services/**', '**/servicios/**'],
  adaptadores: ['**/adapters/**', '**/adaptadores/**', '**/infrastructure/**', '**/infraestructura/**', '**/repositories/**', '**/repositorios/**', '**/persistence/**', '**/persistencia/**'],
  repositoriosBd: ['**/repositories/**', '**/repositorios/**', '**/persistence/**', '**/persistencia/**', '**/postgres/**', '**/database/**', '**/db/**'],
  contratos: ['**/contracts/**', '**/contratos/**', '**/ports/**', '**/puertos/**'],
  web: ['**/web/**', '**/frontend/**', '**/client/**', '**/ui/**', '**/*.tsx', '**/*.jsx'],
  servidor: null,
  limiteFichero: LIMITE_FICHERO,
  limiteComponente: LIMITE_TSX,
  limiteDependencias: LIMITE_DEPENDENCIAS,
  palabrasDeDinero: ['importe', 'precio', 'saldo', 'deuda', 'cuota', 'euros', 'amount', 'price', 'balance', 'coste', 'cost'],
  serviciosExternos: ['correo', 'mailer', 'email', 'smtp', 'transporte', 'buzon', 'plataforma', 'clienteHttp', 'httpClient', 'http', 'axios', 'webhook'],
})

const LISTAS = ['incluir', 'excluir', 'aplicacion', 'adaptadores', 'repositoriosBd', 'contratos', 'web', 'palabrasDeDinero', 'serviciosExternos']
const NUMEROS = ['limiteFichero', 'limiteComponente', 'limiteDependencias']

/** Convierte un glob (**, *, ?) en una expresión regular anclada. */
export function globARegex(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?'
        i += 2
      } else {
        re += '.*'
        i += 1
      }
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

const escaparRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Valida la clave "senalesRa" y la compila. Lanza un Error con un mensaje
 * claro si algo no es válido.
 */
export function configSenales(propia = {}) {
  if (propia === null || typeof propia !== 'object' || Array.isArray(propia)) throw new Error('"senalesRa" debe ser un objeto')
  for (const clave of Object.keys(propia)) {
    if (!Object.hasOwn(POR_DEFECTO, clave)) throw new Error(`clave desconocida en "senalesRa": ${clave}`)
  }
  const c = { ...POR_DEFECTO, ...propia }
  for (const clave of LISTAS) {
    if (!Array.isArray(c[clave]) || !c[clave].every(x => typeof x === 'string' && x.trim() !== '')) {
      throw new Error(`"senalesRa.${clave}" debe ser una lista de textos`)
    }
  }
  if (c.servidor !== null && (!Array.isArray(c.servidor) || !c.servidor.every(x => typeof x === 'string'))) {
    throw new Error('"senalesRa.servidor" debe ser una lista de textos o null')
  }
  for (const clave of NUMEROS) {
    if (!Number.isInteger(c[clave]) || c[clave] < 1) throw new Error(`"senalesRa.${clave}" debe ser un entero mayor que 0`)
  }
  if (typeof c.base !== 'string' || !c.base.trim()) throw new Error('"senalesRa.base" debe ser una referencia de git')
  const globs = lista => {
    const res = lista.map(globARegex)
    return r => res.some(re => re.test(r))
  }
  const esWeb = globs(c.web)
  const servidor = c.servidor ? globs(c.servidor) : r => !esWeb(r)
  const palabras = c.palabrasDeDinero.map(escaparRe).join('|')
  const servicios = c.serviciosExternos.map(escaparRe).join('|')
  return {
    base: c.base,
    incluir: globs(c.incluir),
    excluir: globs(c.excluir),
    esAplicacion: globs(c.aplicacion),
    esAdaptador: globs(c.adaptadores),
    esRepositorioBd: globs(c.repositoriosBd),
    esContrato: globs(c.contratos),
    esWeb,
    esServidor: servidor,
    limiteFichero: c.limiteFichero,
    limiteComponente: c.limiteComponente,
    limiteDependencias: c.limiteDependencias,
    dinero: new RegExp(`(?:${palabras})`, 'i'),
    externa: new RegExp(`(\\b(?:${servicios})\\s*\\.\\s*\\w+\\s*\\(|\\bfetch\\s*\\()`),
  }
}

const CONFIG_POR_DEFECTO = configSenales({})

// ---------------------------------------------------------------------------
// Ámbito

const EXTENSIONES = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const PRUEBAS = /(\.(spec|test|int\.spec|e2e)\.[cm]?[jt]sx?$|(^|\/)(pruebas|__tests__|__mocks__|test|tests|testing|e2e|fixtures)\/|\.stories\.[jt]sx?$|\.d\.[cm]?ts$)/
const GENERADOS = /((^|\/)(generado|generated|dist|build|node_modules|coverage)\/|\.min\.js$)/

/** ¿Analiza este fichero algún detector? */
export function enAmbito(ruta, cfg = CONFIG_POR_DEFECTO) {
  if (cfg.excluir(ruta)) return false
  if (!cfg.incluir(ruta)) return false
  if (!EXTENSIONES.test(ruta)) return false
  if (PRUEBAS.test(ruta) || GENERADOS.test(ruta)) return false
  return true
}

// ---------------------------------------------------------------------------
// Texto enmascarado: misma longitud y mismos saltos de línea que el original.
//   sinComentarios: comentarios en blanco (las cadenas se conservan: el SQL
//                   de las plantillas cuenta para FOR UPDATE o now())
//   codigo:         además, el contenido de las cadenas en blanco (para
//                   emparejar llaves y paréntesis sin que el texto engañe)

export function enmascarar(texto) {
  const sin = texto.split('')
  const cod = texto.split('')
  const n = texto.length
  const pilaPlantilla = [] // profundidad de llaves al entrar en ${ … }
  let profundidad = 0
  let i = 0
  const blanco = (arr, j) => {
    if (arr[j] !== '\n') arr[j] = ' '
  }
  let enPlantilla = false
  while (i < n) {
    const c = texto[i]
    const s = texto[i + 1]
    if (enPlantilla) {
      if (c === '\\') {
        blanco(cod, i)
        blanco(cod, i + 1)
        i += 2
        continue
      }
      if (c === '`') {
        enPlantilla = false
        i++
        continue
      }
      if (c === '$' && s === '{') {
        pilaPlantilla.push(profundidad)
        profundidad++
        enPlantilla = false
        i += 2
        continue
      }
      blanco(cod, i)
      i++
      continue
    }
    if (c === '/' && s === '/') {
      while (i < n && texto[i] !== '\n') {
        blanco(sin, i)
        blanco(cod, i)
        i++
      }
      continue
    }
    if (c === '/' && s === '*') {
      const fin = texto.indexOf('*/', i + 2)
      const hasta = fin === -1 ? n : fin + 2
      for (; i < hasta; i++) {
        blanco(sin, i)
        blanco(cod, i)
      }
      continue
    }
    if (c === '"' || c === "'") {
      i++
      while (i < n && texto[i] !== c && texto[i] !== '\n') {
        if (texto[i] === '\\') {
          blanco(cod, i)
          i++
        }
        blanco(cod, i)
        i++
      }
      i++
      continue
    }
    if (c === '`') {
      enPlantilla = true
      i++
      continue
    }
    if (c === '{') profundidad++
    if (c === '}') {
      profundidad--
      if (pilaPlantilla.length && pilaPlantilla[pilaPlantilla.length - 1] === profundidad) {
        pilaPlantilla.pop()
        enPlantilla = true
      }
    }
    i++
  }
  return { sinComentarios: sin.join(''), codigo: cod.join('') }
}

// ---------------------------------------------------------------------------
// Utilidades de posición

function inicioDeLineas(texto) {
  const inicios = [0]
  for (let i = 0; i < texto.length; i++) if (texto[i] === '\n') inicios.push(i + 1)
  return inicios
}

function lineaDe(inicios, pos) {
  let lo = 0
  let hi = inicios.length - 1
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1
    if (inicios[m] <= pos) lo = m
    else hi = m - 1
  }
  return lo + 1
}

/** Posición del cierre que empareja la apertura en `pos` (llave o paréntesis), o -1. */
export function cierreDe(codigo, pos) {
  const abre = codigo[pos]
  const cierra = { '{': '}', '(': ')', '[': ']' }[abre]
  if (!cierra) return -1
  let d = 0
  for (let i = pos; i < codigo.length; i++) {
    if (codigo[i] === abre) d++
    else if (codigo[i] === cierra) {
      d--
      if (d === 0) return i
    }
  }
  return -1
}

function siguienteNoBlanco(codigo, pos) {
  let i = pos
  while (i < codigo.length && /\s/.test(codigo[i])) i++
  return i
}

/** Tramo [desde, hasta] del cuerpo de los bucles: for, for await, while, do y .map/.forEach/.flatMap/.reduce. */
export function cuerposDeBucles(codigo) {
  const tramos = []
  const reBucle = /\b(for\s*(?:await\s*)?|while\s*)\(/g
  let m
  while ((m = reBucle.exec(codigo))) {
    const abre = m.index + m[0].length - 1
    const cierra = cierreDe(codigo, abre)
    if (cierra === -1) continue
    const j = siguienteNoBlanco(codigo, cierra + 1)
    if (codigo[j] === '{') {
      const fin = cierreDe(codigo, j)
      if (fin !== -1) tramos.push({ desde: j, hasta: fin, inicio: m.index })
    } else if (codigo[j] !== ';') {
      const fin = codigo.indexOf(';', j)
      tramos.push({ desde: j - 1, hasta: fin === -1 ? codigo.length - 1 : fin, inicio: m.index })
    }
  }
  const reMetodo = /\.(map|forEach|flatMap|reduce)\s*\(/g
  while ((m = reMetodo.exec(codigo))) {
    const abre = m.index + m[0].length - 1
    // Sin `async` en la función que recibe, no puede haber un await por vuelta.
    if (!/^\(\s*async\b/.test(codigo.slice(abre, abre + 40))) continue
    const cierra = cierreDe(codigo, abre)
    if (cierra !== -1) tramos.push({ desde: abre, hasta: cierra, inicio: m.index })
  }
  return tramos
}

/** Argumentos de las llamadas que abren una transacción. */
function cuerposDeTransacciones(codigo) {
  const tramos = []
  const re =
    /(\b(?:unidadDeTrabajo|unitOfWork|uow)\s*\.\s*(?:ejecutar|run|execute)\w*\s*(?:<[^()]*?>)?\s*\(|\.transaction\(\)\s*\.\s*execute\s*\(|\.\$?transaction\s*\(\s*(?=async\b|\()|\b(?:enTransaccion|withTransaction|inTransaction)\s*\()/g
  let m
  while ((m = re.exec(codigo))) {
    const abre = m.index + m[0].length - 1
    const cierra = cierreDe(codigo, abre)
    if (cierra !== -1) tramos.push({ desde: abre, hasta: cierra })
  }
  return tramos
}

const PALABRAS_DE_CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'await', 'typeof', 'new', 'else', 'do'])

/** Nombre de la función o método más interior que contiene `pos` (o null). */
export function funcionQueContiene(codigo, pos) {
  // Recorre hacia atrás las llaves abiertas que contienen pos.
  let d = 0
  for (let i = pos; i >= 0; i--) {
    const c = codigo[i]
    if (c === '}') d++
    else if (c === '{') {
      if (d > 0) {
        d--
        continue
      }
      const cabecera = codigo.slice(Math.max(0, i - 400), i)
      const nombre = nombreDeCabecera(cabecera)
      if (nombre) return nombre
    }
  }
  return null
}

function nombreDeCabecera(cabecera) {
  // `async nombre(…): Tipo {`, `function nombre(…) {`, `nombre = async (…) => {`, `nombre(…) {`
  const reFlecha = /\b(\w+)\s*(?::[^=;{}]*)?=\s*(?:async\s*)?(?:\([^]*\)|\w+)\s*(?::[^{};=]*)?=>\s*$/
  const recortada = cabecera.replace(/\s+$/, '')
  let m = reFlecha.exec(recortada)
  if (m && !PALABRAS_DE_CONTROL.has(m[1])) return m[1]
  // Para métodos: buscar la última apertura de paréntesis de nivel superior antes del final.
  const cierre = recortada.lastIndexOf(')')
  if (cierre === -1) return null
  const tras = recortada.slice(cierre + 1)
  if (tras.trim() && !/^\s*:[^{};=]*$/.test(tras)) return null
  let d = 0
  for (let i = cierre; i >= 0; i--) {
    if (recortada[i] === ')') d++
    else if (recortada[i] === '(') {
      d--
      if (d === 0) {
        const antes = recortada.slice(0, i).replace(/\s*<[^()]*>\s*$/, '')
        m = /(\w+)\s*$/.exec(antes)
        if (m && !PALABRAS_DE_CONTROL.has(m[1])) return m[1]
        return null
      }
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Detectores

// Dependencias inyectadas que no hacen E/S (la hora, el registro, cálculos puros).
const NO_ES_E_S = /^(reloj|registro|calculadora|contenido|generador|contexto|parametros|clock|logger|log|config|calculator|context)$/
// `this.d.x.op(`, `this.deps.x.op(` o algo con nombre de repositorio, consulta, contrato o cliente.
const LLAMADA_EN_APLICACION =
  /\bawait\s+(?:this\.(?:d|deps|dependencias)\.(\w+)\.\w+|(?:this\.)?\w*(?:[rR]epositori[oe]s?|[rR]epository|[rR]epo|[cC]onsulta|[qQ]uer(?:y|ies)|[cC]ontrato|[cC]ontract|[gG]ateway|[dD]ao)\w*\.\w+)\s*(?:<[^()]*>)?\(/
// SQL a mano, Kysely, Knex, Prisma, TypeORM…
const LLAMADA_EN_ADAPTADOR =
  /\bawait\b[^;]*?(\.execute(?:TakeFirst(?:OrThrow)?)?\s*\(|\.query\s*\(|\bsql\s*(?:<[^`]*>)?`|\.(?:selectFrom|insertInto|updateTable|deleteFrom|findMany|findUnique|findFirst|findOne|findById)\s*\()/

function detectarRa01(ctx) {
  const { esAplicacion, esAdaptador } = ctx.cfg
  if (!esAplicacion(ctx.ruta) && !esAdaptador(ctx.ruta)) return []
  const tramos = cuerposDeBucles(ctx.codigo)
  if (!tramos.length) return []
  const res = []
  ctx.sinComentariosLineas.forEach((linea, k) => {
    let m = LLAMADA_EN_APLICACION.exec(linea)
    if (m && m[1] && NO_ES_E_S.test(m[1])) m = null
    if (!m && esAdaptador(ctx.ruta)) m = LLAMADA_EN_ADAPTADOR.exec(linea)
    if (!m) return
    const pos = ctx.inicios[k] + m.index
    if (tramos.some(t => pos > t.desde && pos < t.hasta)) res.push(hallazgo('RA-01', k + 1, ctx))
  })
  return res
}

function detectarRa02(ctx) {
  if (!ctx.cfg.esServidor(ctx.ruta) && !ctx.cfg.esAdaptador(ctx.ruta)) return []
  const res = []
  ctx.codigoLineas.forEach((l, k) => {
    const sinC = ctx.sinComentariosLineas[k]
    if (/\bawait\b[^;]*\)\s*\)?\s*\.(?:length\b|filter\s*\(|reduce\s*\()/.test(l) && /\(\s*await\b/.test(l)) {
      res.push(hallazgo('RA-02', k + 1, ctx))
    } else if (/\.filter\s*\([^;]*\)\s*\.length\b/.test(sinC) && /\bawait\b/.test(sinC)) {
      res.push(hallazgo('RA-02', k + 1, ctx))
    }
  })
  return res
}

const NOMBRE_DE_LECTURA =
  /^(consultar|leer|lista|listar|vista|ver|resumen|obtener|buscar|detalle|recuento|contar|historial|estadoDe|exportar|informe|get|find|list|read|query|search|count|fetch|view|report|export|summary)/i

function detectarRa05(ctx) {
  const res = []
  const ficheroDeConsulta = /(\/consultas?\/|consulta[^/]*\.[cm]?[jt]s$|vista[^/]*\.[cm]?[jt]s$|\/quer(?:y|ies)\/|quer(?:y|ies)[^/]*\.[cm]?[jt]s$|\/read-?models?\/|\/lectores\/|\/readers\/)/i.test(ctx.ruta)
  ctx.sinComentariosLineas.forEach((l, k) => {
    if (!/(\.forUpdate\s*\(|\bFOR\s+UPDATE\b|pg_advisory(?:_xact)?_lock\b)/.test(l)) return
    if (/\b(?:bloquear|lock|forUpdate)\b\s*\?/.test(l)) return // bloqueo opcional que decide quien llama
    const nombre = funcionQueContiene(ctx.codigo, ctx.inicios[k] + (l.search(/\S/) >= 0 ? l.search(/\S/) : 0))
    if (ficheroDeConsulta || (nombre && NOMBRE_DE_LECTURA.test(nombre))) {
      res.push(hallazgo('RA-05', k + 1, ctx, nombre ? `en ${nombre}()` : undefined))
    }
  })
  return res
}

const E_S_FICHEROS =
  /\b(?:pdf\w*|\w*Pdf|almacenDeFicheros|ficheros\w*|storage\w*|\w*Storage|fileStore|almacen\w*)\s*\.\s*(?:escribir|guardar|generar|subir|write|save|upload|put|generate|render)\w*\s*\(/

function detectarRa13(ctx) {
  const E_S_EXTERNA = ctx.cfg.externa
  const tramos = cuerposDeTransacciones(ctx.codigo)
  if (!tramos.length) return []
  const res = []
  const dentro = (k, m) => m && tramos.some(t => ctx.inicios[k] + m.index > t.desde && ctx.inicios[k] + m.index < t.hasta)
  ctx.sinComentariosLineas.forEach((l, k) => {
    if (dentro(k, E_S_EXTERNA.exec(l))) res.push(hallazgo('RA-13', k + 1, ctx, 'servicio externo', 'BLOCK'))
    else if (dentro(k, E_S_FICHEROS.exec(l))) res.push(hallazgo('RA-13', k + 1, ctx, 'ficheros o PDF'))
  })
  return res
}

function detectarRa14(ctx) {
  const res = []
  if (ctx.cfg.esContrato(ctx.ruta)) {
    ctx.sinComentariosLineas.forEach((l, k) => {
      if (/^\s*(?:readonly\s+)?\w+\?\s*(?:<[^()]*>)?\s*\(/.test(l) || /^\s*(?:readonly\s+)?\w+\?\s*:\s*\([^)]*\)\s*=>/.test(l)) {
        res.push(hallazgo('RA-14', k + 1, ctx, 'operación opcional'))
      }
    })
  } else if (ctx.cfg.esServidor(ctx.ruta) || ctx.cfg.esWeb(ctx.ruta)) {
    const D = '\\bthis\\.(?:d|deps|dependencias)\\.\\w+\\.\\w+'
    const reservas = [
      new RegExp(`${D}\\s*[!=]==?\\s*undefined\\b`),
      new RegExp(`\\btypeof\\s+${D.slice(2)}\\s*[!=]==?\\s*['"]`),
      new RegExp(`${D}\\?\\.\\s*\\(`),
      new RegExp(`\\bif\\s*\\(\\s*!?\\s*${D.slice(2)}\\s*\\)`),
    ]
    ctx.sinComentariosLineas.forEach((l, k) => {
      if (
        reservas.some(re => re.test(l))
      ) {
        res.push(hallazgo('RA-14', k + 1, ctx, 'camino de reserva'))
      }
    })
  }
  return res
}

function detectarRa15(ctx) {
  const limite = /\.[jt]sx$/.test(ctx.ruta) ? ctx.cfg.limiteComponente : ctx.cfg.limiteFichero
  const total = ctx.lineas.length - (ctx.texto.endsWith('\n') ? 1 : 0)
  if (total <= limite) return []
  return [{ id: 'RA-15', accion: 'WARN', linea: 1, texto: `${total} líneas (límite ${limite})`, deFichero: true }]
}

function detectarRa16(ctx) {
  const res = []
  const re = /\b(?:interface\s+((?:Dependencias|Dependencies|Deps)\w*)[^{]*|type\s+((?:Dependencias|Dependencies|Deps)\w*)\s*=\s*)\{/g
  let m
  while ((m = re.exec(ctx.codigo))) {
    const abre = m.index + m[0].length - 1
    const cierra = cierreDe(ctx.codigo, abre)
    if (cierra === -1) continue
    const cuerpo = ctx.codigo.slice(abre + 1, cierra)
    let d = 0
    let campos = 0
    for (const l of cuerpo.split('\n')) {
      if (d === 0 && /^\s*(?:readonly\s+)?\w+\??\s*:/.test(l)) campos++
      for (const c of l) {
        if (c === '{' || c === '(' || c === '[') d++
        else if (c === '}' || c === ')' || c === ']') d--
      }
    }
    if (campos > ctx.cfg.limiteDependencias) {
      res.push({
        id: 'RA-16',
        accion: 'WARN',
        linea: lineaDe(ctx.inicios, m.index),
        hastaLinea: lineaDe(ctx.inicios, cierra),
        texto: `${m[1] ?? m[2]}: ${campos} dependencias (límite ${ctx.cfg.limiteDependencias})`,
        deBloque: true,
      })
    }
  }
  return res
}

// «total» solo no cuenta (casi siempre es un recuento de filas), ni los recuentos (numeroDe…, …Count, plurales).
const NO_DINERO = /\b(?:numeroDe\w+|numberOf\w+|\w*[cC]ount\b|\w*[cC]uotas|\w*[sS]aldos)\b/g

function detectarRa17(ctx) {
  const DINERO = ctx.cfg.dinero
  const res = []
  ctx.sinComentariosLineas.forEach((l, k) => {
    // `.toFixed()` sin argumentos es el de Decimal.js; el de number lleva los decimales.
    if (!/(\bNumber\s*\(|\bparseFloat\s*\(|\.toFixed\s*\(\s*\d)/.test(l)) return
    if (!DINERO.test(l.replace(NO_DINERO, ''))) return
    if (/\b(?:Decimal|Big|BigNumber|Dinero|Money)\b|\bdecimal\./.test(l)) return
    res.push(hallazgo('RA-17', k + 1, ctx))
  })
  return res
}

function detectarRa19(ctx) {
  if (!ctx.cfg.esRepositorioBd(ctx.ruta)) return []
  const res = []
  ctx.sinComentariosLineas.forEach((l, k) => {
    if (/\bnew\s+Date\s*\(\s*\)/.test(l) || /(?<!performance\.)\bnow\s*\(\s*\)/i.test(l) || /\bCURRENT_TIMESTAMP\b|\bcurrent_date\b/i.test(l)) {
      res.push(hallazgo('RA-19', k + 1, ctx))
    }
  })
  return res
}

function detectarRa11(ctx) {
  if (!ctx.cfg.esWeb(ctx.ruta)) return []
  const res = []
  const re = /\b(?:for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(?:true|1)\s*\))/g
  let m
  while ((m = re.exec(ctx.codigo))) {
    const j = siguienteNoBlanco(ctx.codigo, m.index + m[0].length)
    if (ctx.codigo[j] !== '{') continue
    const fin = cierreDe(ctx.codigo, j)
    if (fin === -1) continue
    if (/\bsetTimeout\s*\(|\besperar\w*\s*\(|\bdormir\s*\(|\bsleep\s*\(|\bdelay\s*\(/.test(ctx.sinComentarios.slice(j, fin))) {
      res.push(hallazgo('RA-11', lineaDe(ctx.inicios, m.index), ctx))
    }
  }
  return res
}

const DETECTORES = [detectarRa01, detectarRa02, detectarRa05, detectarRa11, detectarRa13, detectarRa14, detectarRa15, detectarRa16, detectarRa17, detectarRa19]

function hallazgo(id, linea, ctx, detalle, accion) {
  const texto = (ctx.lineas[linea - 1] ?? '').trim().slice(0, 120)
  return { id, accion: accion ?? ACCIONES[id], linea, texto: detalle ? `${texto}  [${detalle}]` : texto }
}

// ---------------------------------------------------------------------------
// Supresión

const RE_PERMITIDO = /ra-permitido:\s*(RA-\d{2})\b\s*(.*?)\s*(?:\*\/\s*\}?)?\s*$/

/** ¿Hay un «ra-permitido: RA-NN» para `id` en la línea o en la de encima? Devuelve el motivo o null. */
export function permitido(lineas, linea, id) {
  for (const k of [linea - 1, linea - 2]) {
    const l = lineas[k]
    if (l === undefined) continue
    const i = l.indexOf('ra-permitido:')
    if (i === -1) continue
    for (const trozo of l.slice(i).split(/(?=ra-permitido:)/)) {
      const m = RE_PERMITIDO.exec(trozo)
      if (m && m[1] === id) return m[2] || '(sin motivo)'
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Entrada principal

/**
 * Analiza un fichero.
 * @param {string} ruta     relativa a la raíz, con «/»
 * @param {string} texto    contenido actual
 * @param {object} [cambio] { añadidas: Set<number>, borradas: number } si se analiza un diff;
 *                          sin él, se devuelven todos los hallazgos (modo --todo)
 * @param {object} [cfg]    configuración compilada (configSenales); por defecto, la del marco
 * @returns {{ hallazgos: object[], permitidos: object[] }}
 */
export function analizarFichero(ruta, texto, cambio, cfg = CONFIG_POR_DEFECTO) {
  if (!enAmbito(ruta, cfg)) return { hallazgos: [], permitidos: [] }
  const { sinComentarios, codigo } = enmascarar(texto)
  const ctx = {
    cfg,
    ruta,
    texto,
    sinComentarios,
    codigo,
    lineas: texto.split('\n'),
    sinComentariosLineas: sinComentarios.split('\n'),
    codigoLineas: codigo.split('\n'),
    inicios: inicioDeLineas(texto),
  }
  let todos = []
  for (const d of DETECTORES) todos.push(...d(ctx))
  // Una señal por línea y detector.
  const vistos = new Set()
  todos = todos.filter(h => {
    const k = `${h.id}:${h.linea}`
    if (vistos.has(k)) return false
    vistos.add(k)
    return true
  })
  if (cambio) todos = todos.filter(h => introducidoPorElCambio(h, cambio)).map(h => ajustarAlCambio(h, cambio))
  const hallazgos = []
  const permitidos = []
  for (const h of todos) {
    const motivo = permitido(ctx.lineas, h.linea, h.id)
    const conRuta = { ...h, fichero: ruta }
    delete conRuta.deFichero
    delete conRuta.deBloque
    delete conRuta.hastaLinea
    if (motivo) permitidos.push({ ...conRuta, motivo })
    else hallazgos.push(conRuta)
  }
  return { hallazgos, permitidos }
}

function introducidoPorElCambio(h, cambio) {
  const añadidas = cambio.añadidas
  if (h.deFichero) return añadidas.size > (cambio.borradas ?? 0) // el fichero crece
  if (h.deBloque) {
    for (let l = h.linea; l <= h.hastaLinea; l++) if (añadidas.has(l)) return true
    return false
  }
  return añadidas.has(h.linea)
}

function ajustarAlCambio(h, cambio) {
  if (h.deFichero) return { ...h, linea: Math.min(...cambio.añadidas) }
  return h
}

/** Lee un diff unificado (git diff -U0) y devuelve Map<ruta, { añadidas: Set, borradas: number }>. */
export function leerDiff(texto) {
  const cambios = new Map()
  let actual = null
  let linea = 0
  for (const l of texto.split('\n')) {
    if (l.startsWith('+++ ')) {
      const ruta = l.slice(4).trim()
      if (ruta === '/dev/null') {
        actual = null
        continue
      }
      const limpia = ruta.replace(/^b\//, '').replace(/^"|"$/g, '')
      actual = { añadidas: new Set(), borradas: 0 }
      cambios.set(limpia, actual)
      continue
    }
    if (l.startsWith('--- ') || l.startsWith('diff ') || l.startsWith('index ')) continue
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l)
    if (h) {
      linea = Number(h[1])
      continue
    }
    if (!actual) continue
    if (l.startsWith('+')) actual.añadidas.add(linea++)
    else if (l.startsWith('-')) actual.borradas++
    else if (l.startsWith(' ')) linea++
  }
  return cambios
}

/** Recuento por señal: { 'RA-01': { BLOCK: n, WARN: m }, … } */
export function recuento(hallazgos) {
  const r = {}
  for (const h of hallazgos) {
    r[h.id] ??= { BLOCK: 0, WARN: 0 }
    r[h.id][h.accion]++
  }
  return r
}
