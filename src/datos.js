'use strict';
// Núcleo de datos del Calendario: lectura/escritura del JSON, recurrencias y cambios.
// Lo usan la app (proceso principal) y la CLI. Las horas son "de pared", en la zona horaria del ordenador:
//   con hora:      "2026-12-02T08:00"
//   día completo:  "2026-12-02"  (fin EXCLUSIVO, como en Google)

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { RRule, RRuleSet } = require('rrule');

const ZONA = process.env.CALENDARIO_ZONA || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
// Los datos van en la carpeta normal de la app, en el ordenador de cada persona
const CARPETA_APP = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Calendario')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Calendario')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Calendario');
const CARPETA = process.env.CALENDARIO_CARPETA || path.join(CARPETA_APP, 'datos');
const ARCHIVO = path.join(CARPETA, 'calendario.json');
const COPIAS = path.join(CARPETA, 'copias');
const BLOQUEO = path.join(CARPETA, '.calendario.lock');
const MAX_COPIAS = 80;

// Colores de evento de Google (colorId)
const COLORES_EVENTO = {
  '1': { nombre: 'Lavanda', color: '#7986CB' },
  '2': { nombre: 'Salvia', color: '#33B679' },
  '3': { nombre: 'Uva', color: '#8E24AA' },
  '4': { nombre: 'Flamenco', color: '#E67C73' },
  '5': { nombre: 'Plátano', color: '#F6BF26' },
  '6': { nombre: 'Mandarina', color: '#F4511E' },
  '7': { nombre: 'Pavo real', color: '#039BE5' },
  '8': { nombre: 'Grafito', color: '#616161' },
  '9': { nombre: 'Arándano', color: '#3F51B5' },
  '10': { nombre: 'Albahaca', color: '#0B8043' },
  '11': { nombre: 'Tomate', color: '#D50000' },
};

const HECHO = '✅ ';

// ───────────────────────── utilidades de tiempo ─────────────────────────
const esDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const esHora = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s);
// Date "falso UTC": la hora de pared se guarda como si fuera UTC (sin cambios de horario).
function aFecha(s) {
  if (esDia(s)) return new Date(s + 'T00:00:00Z');
  if (esHora(s)) return new Date(s + ':00Z');
  throw new Error(`Fecha no válida: "${s}" (usa AAAA-MM-DD o AAAA-MM-DDTHH:MM)`);
}
const aHora = (d) => d.toISOString().slice(0, 16);
const aDia = (d) => d.toISOString().slice(0, 10);
const comoHora = (s) => (esDia(s) ? s + 'T00:00' : s);
const sumarMin = (s, min) => {
  const d = new Date(aFecha(s).getTime() + min * 60000);
  return esDia(s) ? aDia(d) : aHora(d);
};
const minutosEntre = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 60000);

// Instante real (ISO con Z o con offset) → hora de pared
const _fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function instanteAPared(iso) {
  const p = Object.fromEntries(_fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// Hora de pared → Date real (para avisos), en la zona del ordenador
function paredAInstante(s) {
  const base = aFecha(comoHora(s)).getTime();
  const desfase = (t) => aFecha(instanteAPared(new Date(t).toISOString())).getTime() - t;
  for (const cerca of [base, base - 864e5, base + 864e5]) { // el día antes y el después cubren los cambios de hora
    const d = new Date(base - desfase(cerca));
    if (instanteAPared(d.toISOString()) === comoHora(s)) return d;
  }
  return new Date(base - desfase(base));
}
function ahoraPared() { return instanteAPared(new Date().toISOString()); }

// ───────────────────────── archivo ─────────────────────────
// Categorías con las que empieza quien instala la app de cero (después las cambia a su gusto)
const CATEGORIAS_INICIALES = [
  { id: 'trabajo', nombre: 'Trabajo', color: '#2F80ED' },
  { id: 'personal', nombre: 'Personal', color: '#5DB84A' },
  { id: 'otros', nombre: 'Otros', color: '#F2994A' },
];
function vacio() {
  return { version: 1, zona: ZONA, actualizado: new Date().toISOString(), categorias: CATEGORIAS_INICIALES.map((c) => Object.assign({ visible: true }, c)), eventos: [], ajustes: { avisos: true, avisoPorDefecto: 30 },
    deseos: { desde: ahoraPared().slice(0, 10), reuniones: 0, concedidos: [] } };
}

function cargar() {
  if (!fs.existsSync(ARCHIVO)) return vacio();
  const txt = fs.readFileSync(ARCHIVO, 'utf8');
  const d = JSON.parse(txt);
  d.ajustes = Object.assign({ avisos: true, avisoPorDefecto: 30 }, d.ajustes || {});
  return d;
}

function copiaDeSeguridad() {
  if (!fs.existsSync(ARCHIVO)) return;
  fs.mkdirSync(COPIAS, { recursive: true });
  const marca = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').replace('.', '-').replace('Z', '');
  fs.copyFileSync(ARCHIVO, path.join(COPIAS, `calendario-${marca}.json`));
  const lista = fs.readdirSync(COPIAS).filter((f) => f.startsWith('calendario-')).sort();
  for (const f of lista.slice(0, Math.max(0, lista.length - MAX_COPIAS))) fs.unlinkSync(path.join(COPIAS, f));
}

function guardar(d, { copia = true } = {}) {
  fs.mkdirSync(CARPETA, { recursive: true });
  if (copia) copiaDeSeguridad();
  d.actualizado = new Date().toISOString();
  const tmp = ARCHIVO + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1));
  // En Windows el antivirus puede tener el archivo cogido un momento: se reintenta
  for (let k = 0; ; k++) {
    try { fs.renameSync(tmp, ARCHIVO); break; } catch (e) { if (k >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; dormir(50); }
  }
}

function dormir(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

// Lee, cambia y guarda con bloqueo (para que la app y la CLI no se pisen).
function modificar(fn) {
  fs.mkdirSync(CARPETA, { recursive: true });
  let fd = null;
  for (let i = 0; i < 100 && fd === null; i++) {
    try { fd = fs.openSync(BLOQUEO, 'wx'); } catch (e) {
      try { if (Date.now() - fs.statSync(BLOQUEO).mtimeMs > 10000) fs.unlinkSync(BLOQUEO); } catch (_) {}
      dormir(50);
    }
  }
  if (fd === null) throw new Error('El categoria está bloqueado por otro proceso. Inténtalo de nuevo.');
  try {
    const d = cargar();
    const res = fn(d);
    guardar(d);
    return res;
  } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(BLOQUEO); } catch (_) {}
  }
}

// ───────────────────────── categorias ─────────────────────────
const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function buscarCategoria(d, ref) {
  if (!ref) return null;
  const n = normal(ref);
  return d.categorias.find((c) => c.id === ref || normal(c.nombre) === n || c.google === ref)
    || d.categorias.find((c) => c.id === n || (c.antes || []).some((x) => normal(x) === n)) // nombres anteriores: así la CLI sigue valiendo al renombrar
    || d.categorias.find((c) => normal(c.nombre).startsWith(n))
    || null;
}
// Crear, cambiar (nombre, color), ordenar y borrar categorías. El id no cambia al renombrar.
// Al borrar una con eventos hay que decir a cuál pasan (x.destino): nunca se pierde ningún evento.
function categoria(d, accion, x = {}) {
  const c = accion === 'crear' ? null : d.categorias.find((y) => y.id === x.id);
  if (accion !== 'crear' && !c) throw new Error('No existe esa categoría');
  const nombreValido = (v) => {
    const nombre = String(v || '').replace(/\s+/g, ' ').trim();
    if (!nombre) throw new Error('La categoría necesita un nombre');
    if (d.categorias.some((y) => y !== c && normal(y.nombre) === normal(nombre))) throw new Error(`Ya hay una categoría «${nombre}»`);
    return nombre;
  };
  if (x.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(x.color)) throw new Error('El color debe ser #rrggbb');
  if (accion === 'crear') {
    const nombre = nombreValido(x.nombre);
    const base = normal(nombre).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'categoria';
    let id = base;
    for (let k = 2; d.categorias.some((y) => y.id === id); k++) id = `${base}-${k}`;
    const n = { visible: true, id, nombre, color: x.color || '#2F80ED' };
    d.categorias.push(n);
    return n;
  }
  if (accion === 'actualizar') {
    if (x.nombre !== undefined) {
      const nombre = nombreValido(x.nombre);
      if (normal(nombre) !== normal(c.nombre)) c.antes = [...new Set([...(c.antes || []), c.nombre])].filter((y) => normal(y) !== normal(nombre));
      c.nombre = nombre;
    }
    if (x.color !== undefined) c.color = x.color;
    return c;
  }
  if (accion === 'mover') {
    const de = d.categorias.indexOf(c);
    const a = Math.max(0, Math.min(d.categorias.length - 1, de + x.pasos));
    d.categorias.splice(a, 0, ...d.categorias.splice(de, 1));
    return c;
  }
  if (accion === 'borrar') {
    if (d.categorias.length < 2) throw new Error('Tiene que quedar al menos una categoría');
    const suyos = d.eventos.filter((ev) => ev.categoria === c.id);
    if (suyos.length) {
      const destino = d.categorias.find((y) => y.id === x.destino && y !== c);
      if (!destino) throw new Error(`«${c.nombre}» tiene eventos: elige a qué categoría pasan`);
      for (const ev of suyos) ev.categoria = destino.id;
    }
    d.categorias = d.categorias.filter((y) => y !== c);
    return { borrada: c.id, nombre: c.nombre, movidos: suyos.length };
  }
  throw new Error('Acción desconocida: ' + accion);
}
function colorDe(d, inst) {
  if (inst.colorId && COLORES_EVENTO[inst.colorId]) return COLORES_EVENTO[inst.colorId].color;
  const c = d.categorias.find((x) => x.id === inst.categoria);
  return c ? c.color : '#9FC6E7';
}

// ───────────────────────── recurrencias ─────────────────────────
const CAMPOS = ['titulo', 'hecho', 'pegatina', 'descripcion', 'ubicacion', 'inicio', 'fin', 'diaCompleto', 'colorId', 'libre', 'avisos', 'categoria'];
// "✅ " delante del título (cómo se marcaba en Google) → campo hecho
const RE_HECHO = /^✅\s*/;
function normalizarHecho(c) {
  if (typeof c.titulo === 'string' && RE_HECHO.test(c.titulo)) { c.titulo = c.titulo.replace(RE_HECHO, ''); c.hecho = true; }
  return c;
}
// RRULE/RDATE (horas de pared como "Z" falsa) → RRuleSet con su dtstart
function construirRegla(lineas, dtstart) {
  const set = new RRuleSet();
  for (const l of lineas || []) {
    const [tipo, valor] = [l.slice(0, l.indexOf(':')).split(';')[0].toUpperCase(), l.slice(l.indexOf(':') + 1)];
    if (tipo === 'RRULE' || tipo === 'EXRULE') {
      const opts = RRule.parseString(valor);
      opts.dtstart = dtstart;
      if (opts.until && opts.until < dtstart && !/T/.test(valor.match(/UNTIL=([^;]*)/i)?.[1] || 'T')) opts.until = new Date(opts.until.getTime() + 86399000);
      if (tipo === 'RRULE') set.rrule(new RRule(opts)); else set.exrule(new RRule(opts));
    } else if (tipo === 'RDATE') {
      for (const v of valor.split(',')) {
        const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
        if (m) set.rdate(new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || dtstart.getUTCHours()), +(m[5] || dtstart.getUTCMinutes()))));
      }
    }
  }
  return set;
}
const _reglas = new Map();
function regla(ev) {
  const k = ev.id + '|' + ev.inicio + '|' + ev.recurrencia.join('\n');
  if (_reglas.has(k)) return _reglas.get(k);
  const r = construirRegla(ev.recurrencia, aFecha(comoHora(ev.inicio)));
  _reglas.set(k, r);
  if (_reglas.size > 5000) _reglas.clear();
  return r;
}

function instanciaBase(ev) {
  return {
    eventoId: ev.id, categoria: ev.categoria, titulo: ev.titulo || '', hecho: !!ev.hecho, pegatina: ev.pegatina || null, descripcion: ev.descripcion || '',
    ubicacion: ev.ubicacion || '', diaCompleto: !!ev.diaCompleto, inicio: ev.inicio, fin: ev.fin,
    colorId: ev.colorId || null, libre: !!ev.libre, avisos: ev.avisos === undefined ? null : ev.avisos,
    enlaces: ev.enlaces || [], recurrente: !!(ev.recurrencia && ev.recurrencia.length),
    recurrencia: ev.recurrencia || null, invitados: ev.invitados || [], organizadorPropio: ev.organizadorPropio !== false,
  };
}
function terminar(inst) {
  normalizarHecho(inst);
  inst.hecho = !!inst.hecho;
  inst.recordatorio = inst.titulo.startsWith('⏰');
  return inst;
}
const solapa = (ini, fin, desde, hasta) => comoHora(ini) < hasta && (comoHora(fin) > desde || (comoHora(fin) === comoHora(ini) && comoHora(ini) >= desde));

// Instancias de un evento entre desde y hasta (horas de pared "AAAA-MM-DDTHH:MM").
function instancias(ev, desde, hasta) {
  const base = instanciaBase(ev);
  if (!base.recurrente) {
    return solapa(ev.inicio, ev.fin, desde, hasta) ? [terminar(Object.assign(base, { id: ev.id, clave: null }))] : [];
  }
  const dur = minutosEntre(comoHora(ev.inicio), comoHora(ev.fin));
  const exc = ev.excepciones || {};
  const res = [];
  const vistas = new Set();
  const ini = aFecha(sumarMin(desde, -Math.max(dur, 0) - 1));
  const fin = aFecha(hasta);
  let fechas = [];
  try { fechas = regla(ev).between(ini, fin, true); } catch (e) { fechas = []; }
  const mk = (clave) => {
    const inst = Object.assign({}, base);
    inst.clave = clave;
    inst.id = ev.id + '@' + clave;
    inst.inicio = clave;
    inst.fin = sumarMin(clave, dur);
    const o = exc[clave];
    if (o && !o.cancelado) for (const k of CAMPOS) if (o[k] !== undefined) inst[k] = o[k];
    inst.modificada = !!o;
    return terminar(inst);
  };
  for (const f of fechas) {
    const clave = ev.diaCompleto ? aDia(f) : aHora(f);
    vistas.add(clave);
    if (exc[clave] && exc[clave].cancelado) continue;
    const inst = mk(clave);
    if (solapa(inst.inicio, inst.fin, desde, hasta)) res.push(inst);
  }
  // Excepciones movidas desde fuera de la ventana (o huérfanas)
  for (const clave of Object.keys(exc)) {
    if (vistas.has(clave) || exc[clave].cancelado) continue;
    const inst = mk(clave);
    if (solapa(inst.inicio, inst.fin, desde, hasta)) res.push(inst);
  }
  return res;
}

function listar(d, desde, hasta, filtro = {}) {
  desde = comoHora(desde); hasta = comoHora(hasta);
  let cals = null;
  if (filtro.categorias && filtro.categorias.length) cals = new Set(filtro.categorias);
  const txt = filtro.texto ? normal(filtro.texto) : null;
  const res = [];
  for (const ev of d.eventos) {
    for (const inst of instancias(ev, desde, hasta)) {
      if (cals && !cals.has(inst.categoria)) continue;
      if (txt && !normal(inst.titulo + ' ' + inst.descripcion).includes(txt)) continue;
      inst.color = colorDe(d, inst);
      res.push(inst);
    }
  }
  res.sort((a, b) => (comoHora(a.inicio) < comoHora(b.inicio) ? -1 : comoHora(a.inicio) > comoHora(b.inicio) ? 1 : a.titulo.localeCompare(b.titulo)));
  return res;
}

// ───────────────────────── búsqueda por id ─────────────────────────
function partirId(id) {
  const i = id.indexOf('@');
  return i < 0 ? { eventoId: id, clave: null } : { eventoId: id.slice(0, i), clave: id.slice(i + 1) };
}
function buscarEvento(d, id) {
  const { eventoId, clave } = partirId(id);
  let ev = d.eventos.find((e) => e.id === eventoId);
  if (!ev) ev = d.eventos.find((e) => e.google && (e.google.id === eventoId));
  if (!ev && !clave) {
    // Id de una repetición de Google: "<idSerie>_20261202T083000Z" o "<idSerie>_20261202"
    const m = id.match(/^(.+)_(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/);
    const serie = m && d.eventos.find((e) => e.google && e.google.id === m[1] && e.recurrencia);
    if (serie) {
      const c = m[5] ? instanteAPared(`${m[2]}-${m[3]}-${m[4]}T${m[5]}:${m[6]}:${m[7]}Z`) : `${m[2]}-${m[3]}-${m[4]}`;
      return { ev: serie, clave: serie.diaCompleto ? c.slice(0, 10) : c };
    }
  }
  if (!ev) throw new Error(`No existe el evento ${id}`);
  if (clave && !(ev.recurrencia && ev.recurrencia.length)) throw new Error(`El evento ${eventoId} no se repite: usa su id sin @`);
  return { ev, clave };
}
function instanciaDe(ev, clave) {
  if (!clave) return terminar(Object.assign(instanciaBase(ev), { id: ev.id, clave: null }));
  const dur = minutosEntre(comoHora(ev.inicio), comoHora(ev.fin));
  const desde = comoHora(clave);
  const lista = instancias(ev, sumarMin(desde, -1), sumarMin(desde, Math.max(dur, 1) + 1)).filter((x) => x.clave === clave);
  if (lista.length) return lista[0];
  const o = (ev.excepciones || {})[clave];
  if (o && !o.cancelado) return instancias(ev, comoHora(o.inicio || clave), sumarMin(comoHora(o.fin || clave), 1)).find((x) => x.clave === clave);
  throw new Error(`El evento ${ev.id} no tiene ninguna repetición el ${clave}`);
}

// ───────────────────────── cambios ─────────────────────────
const nuevoId = () => crypto.randomBytes(8).toString('hex');

function validar(c) {
  if (c.inicio !== undefined || c.fin !== undefined) {
    const dc = c.diaCompleto;
    for (const k of ['inicio', 'fin']) {
      if (c[k] === undefined) continue;
      if (dc === true && !esDia(c[k])) throw new Error(`${k} debe ser AAAA-MM-DD en un evento de día completo`);
      if (dc === false && !esHora(c[k])) throw new Error(`${k} debe ser AAAA-MM-DDTHH:MM`);
    }
  }
}

function limpiar(c) {
  c = normalizarHecho(Object.assign({}, c));
  const o = {};
  for (const k of CAMPOS) if (c[k] !== undefined) o[k] = c[k];
  if (c.recurrencia !== undefined) o.recurrencia = c.recurrencia;
  return o;
}

function crear(d, datos) {
  datos = normalizarHecho(Object.assign({}, datos));
  const cal = buscarCategoria(d, datos.categoria) || d.categorias[0];
  if (!cal) throw new Error('No hay categorias');
  const diaCompleto = !!datos.diaCompleto || esDia(datos.inicio);
  let inicio = datos.inicio;
  let fin = datos.fin;
  if (!inicio) throw new Error('Falta la fecha de inicio');
  if (diaCompleto) {
    if (!fin) fin = sumarMin(inicio, 24 * 60);
  } else if (!fin) fin = sumarMin(inicio, 60);
  const ev = {
    id: nuevoId(), categoria: cal.id, titulo: datos.titulo || '(Sin título)', hecho: !!datos.hecho, pegatina: datos.pegatina || null, descripcion: datos.descripcion || '',
    ubicacion: datos.ubicacion || '', diaCompleto, inicio, fin, colorId: datos.colorId || null,
    libre: datos.libre !== undefined ? !!datos.libre : diaCompleto, avisos: datos.avisos === undefined ? null : datos.avisos,
    recurrencia: datos.recurrencia && datos.recurrencia.length ? datos.recurrencia : null, excepciones: {},
    creado: new Date().toISOString(), actualizado: new Date().toISOString(), origen: datos.origen || 'app',
  };
  if (datos.google) ev.google = datos.google;
  validar(ev);
  if (minutosEntre(comoHora(ev.inicio), comoHora(ev.fin)) < 0) throw new Error('El fin es anterior al inicio');
  d.eventos.push(ev);
  return ev.recurrencia ? instanciaDe(ev, ev.diaCompleto ? ev.inicio : ev.inicio) : instanciaDe(ev, null);
}

function untilAntesDe(clave, diaCompleto) {
  const f = aFecha(comoHora(clave));
  const u = new Date(f.getTime() - (diaCompleto ? 24 * 3600000 : 60000));
  return u.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').slice(0, 15).replace(/(\d{8}T\d{4})\d*/, '$100');
}
function cortarSerie(ev, clave) {
  // La serie termina justo antes de "clave"
  const until = untilAntesDe(clave, ev.diaCompleto);
  ev.recurrencia = ev.recurrencia.map((l) => {
    if (!/^RRULE:/i.test(l)) return l;
    const partes = l.slice(6).split(';').filter((p) => !/^(UNTIL|COUNT)=/i.test(p));
    partes.push('UNTIL=' + until);
    return 'RRULE:' + partes.join(';');
  });
  for (const k of Object.keys(ev.excepciones || {})) if (comoHora(k) >= comoHora(clave)) delete ev.excepciones[k];
}

// alcance: 'esta' | 'siguientes' | 'todas'
function actualizar(d, id, cambios, alcance = 'esta') {
  const { ev, clave } = buscarEvento(d, id);
  cambios = limpiar(cambios);
  if (cambios.categoria) {
    const cal = buscarCategoria(d, cambios.categoria);
    if (!cal) throw new Error(`No existe el categoria "${cambios.categoria}"`);
    cambios.categoria = cal.id;
  }
  ev.actualizado = new Date().toISOString();
  if (!clave || !ev.recurrencia) {
    const dc = cambios.diaCompleto !== undefined ? cambios.diaCompleto : ev.diaCompleto;
    validar(Object.assign({ diaCompleto: dc }, cambios));
    if (cambios.recurrencia !== undefined) { ev.recurrencia = cambios.recurrencia && cambios.recurrencia.length ? cambios.recurrencia : null; ev.excepciones = ev.excepciones || {}; }
    Object.assign(ev, cambios);
    return instanciaDe(ev, ev.recurrencia ? ev.inicio : null);
  }
  const actual = instanciaDe(ev, clave);
  const dc = cambios.diaCompleto !== undefined ? cambios.diaCompleto : actual.diaCompleto;
  validar(Object.assign({ diaCompleto: dc }, cambios));
  if (alcance === 'esta') {
    if (cambios.categoria && cambios.categoria !== ev.categoria) {
      // Mover una sola repetición a otro categoria: se separa como evento suelto
      ev.excepciones[clave] = { cancelado: true };
      const suelto = Object.assign({}, actual, cambios);
      return crear(d, Object.assign(suelto, { recurrencia: null, origen: 'app' }));
    }
    delete cambios.recurrencia;
    const o = Object.assign({}, ev.excepciones[clave] && !ev.excepciones[clave].cancelado ? ev.excepciones[clave] : {}, cambios);
    ev.excepciones = ev.excepciones || {};
    ev.excepciones[clave] = o;
    return instanciaDe(ev, clave);
  }
  // Desplazamiento de horas aplicado a la serie
  const desp = cambios.inicio !== undefined && cambios.diaCompleto === undefined ? minutosEntre(comoHora(actual.inicio), comoHora(cambios.inicio)) : 0;
  const durNueva = cambios.inicio !== undefined || cambios.fin !== undefined
    ? minutosEntre(comoHora(cambios.inicio || actual.inicio), comoHora(cambios.fin || actual.fin)) : null;
  if (alcance === 'siguientes' && comoHora(clave) > comoHora(ev.inicio)) {
    const nueva = JSON.parse(JSON.stringify(ev));
    nueva.id = nuevoId();
    nueva.inicio = clave;
    nueva.fin = sumarMin(clave, minutosEntre(comoHora(ev.inicio), comoHora(ev.fin)));
    nueva.excepciones = {};
    for (const [k, v] of Object.entries(ev.excepciones || {})) if (comoHora(k) >= comoHora(clave)) nueva.excepciones[k] = v;
    nueva.recurrencia = ev.recurrencia.map((l) => (/^RRULE:/i.test(l) ? 'RRULE:' + l.slice(6).split(';').filter((p) => !/^COUNT=/i.test(p)).join(';') : l));
    delete nueva.google;
    nueva.creado = new Date().toISOString();
    cortarSerie(ev, clave);
    d.eventos.push(nueva);
    return aplicarSerie(nueva, cambios, desp, durNueva);
  }
  return aplicarSerie(ev, cambios, desp, durNueva);
}

function aplicarSerie(ev, cambios, desp, durNueva) {
  const c = Object.assign({}, cambios);
  delete c.inicio; delete c.fin;
  if (c.diaCompleto !== undefined && c.diaCompleto !== ev.diaCompleto) {
    ev.diaCompleto = c.diaCompleto;
    ev.inicio = c.diaCompleto ? ev.inicio.slice(0, 10) : ev.inicio.slice(0, 10) + 'T09:00';
    ev.fin = c.diaCompleto ? sumarMin(ev.inicio, 1440) : sumarMin(ev.inicio, 60);
    ev.excepciones = {};
  }
  delete c.diaCompleto;
  if (desp) {
    ev.inicio = sumarMin(ev.inicio, desp);
    const nuevas = {};
    for (const [k, v] of Object.entries(ev.excepciones || {})) nuevas[sumarMin(k, desp)] = v;
    ev.excepciones = nuevas;
  }
  if (durNueva !== null) ev.fin = sumarMin(ev.inicio, durNueva);
  else if (desp) ev.fin = sumarMin(ev.fin, desp);
  if (c.recurrencia !== undefined) { ev.recurrencia = c.recurrencia && c.recurrencia.length ? c.recurrencia : null; delete c.recurrencia; }
  Object.assign(ev, c);
  // Los cambios de "todas" pisan lo cambiado en cada repetición (salvo la hora)
  for (const o of Object.values(ev.excepciones || {})) for (const k of Object.keys(c)) delete o[k];
  ev.actualizado = new Date().toISOString();
  return instanciaDe(ev, ev.recurrencia ? ev.inicio : null);
}

function marcarHecho(d, id, hecho = true) {
  const { ev, clave } = buscarEvento(d, id);
  const inst = instanciaDe(ev, clave);
  if (inst.hecho === !!hecho) return inst;
  return actualizar(d, id, { hecho: !!hecho }, 'esta');
}

function borrar(d, id, alcance = 'esta') {
  const { ev, clave } = buscarEvento(d, id);
  if (!clave || !ev.recurrencia || alcance === 'todas' || (alcance === 'siguientes' && comoHora(clave) <= comoHora(ev.inicio))) {
    d.eventos = d.eventos.filter((e) => e !== ev);
    return { borrado: ev.id, titulo: ev.titulo, serie: !!ev.recurrencia };
  }
  instanciaDe(ev, clave); // comprueba que existe
  if (alcance === 'siguientes') { cortarSerie(ev, clave); return { borrado: id, titulo: ev.titulo, desde: clave }; }
  ev.excepciones = ev.excepciones || {};
  ev.excepciones[clave] = { cancelado: true };
  return { borrado: id, titulo: ev.titulo };
}

// Súper recordatorios: ocupan la casilla del día en la fila «todo el día», fuera de los eventos (sin categoría, sin hora,
// sin hecho). Uno por día como máximo. { id, titulo, inicio: 'AAAA-MM-DD', fin: = inicio, color: '#rrggbb', pegatina }
function destacado(d, accion, x = {}) {
  d.destacados = d.destacados || [];
  if (accion === 'borrar') {
    const r = d.destacados.find((y) => y.id === x.id);
    if (!r) throw new Error('No existe ese súper recordatorio');
    d.destacados = d.destacados.filter((y) => y !== r);
    return { borrado: r.id, titulo: r.titulo };
  }
  const r = accion === 'crear' ? { id: 's' + nuevoId(), titulo: '', inicio: null, fin: null, color: '#eb5757', pegatina: null } : d.destacados.find((y) => y.id === x.id);
  if (!r) throw new Error('No existe ese súper recordatorio');
  const n = Object.assign({}, r);
  for (const k of ['titulo', 'inicio', 'color', 'pegatina']) if (x[k] !== undefined) n[k] = x[k];
  n.titulo = String(n.titulo || '').trim() || '(Sin título)';
  if (!esDia(n.inicio)) throw new Error('El día debe ser AAAA-MM-DD');
  n.fin = n.inicio;
  const otro = d.destacados.find((y) => y.id !== n.id && y.inicio <= n.inicio && (y.fin || y.inicio) >= n.inicio);
  if (otro) throw new Error(`El ${n.inicio} ya tiene un súper recordatorio («${otro.titulo}»): solo puede haber uno por día`);
  if (!/^#[0-9a-fA-F]{6}$/.test(n.color)) throw new Error('El color debe ser #rrggbb');
  n.pegatina = n.pegatina || null;
  if (accion === 'crear') d.destacados.push(n); else d.destacados[d.destacados.indexOf(r)] = n;
  return n;
}

// Pegatinas de un día (como en una agenda de papel)
function pegatinaDia(d, dia, nombre) {
  if (!esDia(dia)) throw new Error('El día debe ser AAAA-MM-DD');
  d.pegatinasDia = d.pegatinasDia || {};
  if (!nombre) delete d.pegatinasDia[dia]; else d.pegatinasDia[dia] = nombre;
  return { dia, pegatina: nombre || null };
}

// Pegatinas disponibles: las básicas de la interfaz y los stickers (carpeta pegatinas/)
const PEG_APP = path.join(__dirname, 'ui', 'pegatinas');
const STICKERS = path.join(__dirname, '..', 'pegatinas');
const EXT_PEG = /\.(png|webp|gif|svg|jpe?g|apng)$/i;
function listarPegatinas() {
  const res = new Map();
  for (const dir of [PEG_APP, STICKERS]) {
    let archivos = [];
    try { archivos = fs.readdirSync(dir); } catch (_) {}
    for (const f of archivos) if (EXT_PEG.test(f)) res.set(f.replace(EXT_PEG, ''), path.join(dir, f));
  }
  return res; // nombre → ruta (los stickers pisan a las básicas si se llaman igual)
}

// Huecos libres de un día dentro de la jornada (solo lo usa la CLI)
function jornada(dia) {
  const dow = aFecha(dia).getUTCDay(); // 0 domingo
  if (dow === 0 || dow === 6) return [];
  return [[dia + 'T09:00', dia + 'T18:00']];
}
function huecos(d, dia, desdeHora) {
  const ocupado = listar(d, dia + 'T00:00', sumarMin(dia, 1440) + 'T00:00')
    .filter((i) => !i.diaCompleto)
    .map((i) => [comoHora(i.inicio), comoHora(i.fin)])
    .sort();
  const res = [];
  for (let [a, b] of jornada(dia)) {
    if (desdeHora && a < desdeHora) a = desdeHora;
    let cur = a;
    for (const [x, y] of ocupado) {
      if (y <= cur || x >= b) continue;
      if (x > cur) res.push([cur, x < b ? x : b]);
      if (y > cur) cur = y;
      if (cur >= b) break;
    }
    if (cur < b) res.push([cur, b]);
  }
  return res.filter(([a, b]) => a < b).map(([a, b]) => ({ inicio: a, fin: b, minutos: minutosEntre(a, b) }));
}

module.exports = {
  ZONA, CARPETA, ARCHIVO, construirRegla, normalizarHecho, COPIAS, COLORES_EVENTO, HECHO,
  esDia, esHora, aFecha, aHora, aDia, comoHora, sumarMin, minutosEntre, instanteAPared, paredAInstante, ahoraPared,
  vacio, cargar, guardar, modificar, pegatinaDia, destacado, listarPegatinas, STICKERS, categoria, buscarCategoria, colorDe, normal,
  instancias, listar, buscarEvento, instanciaDe, crear, actualizar, marcarHecho, borrar, huecos, jornada, nuevoId,
};
