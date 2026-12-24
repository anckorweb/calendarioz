#!/usr/bin/env node
'use strict';
// CLI de CalendarioZ para las skills y tareas de Claude.
// node cli.js <orden> [opciones]   (ayuda: sin argumentos)

const D = require('./src/datos');

const AYUDA = `CalendarioZ (local). Horas de pared, en la zona horaria del ordenador.

Órdenes:
  listar      [--desde F] [--hasta F] [--categoria C] [--texto T] [--json]
              Por defecto, hoy. --hasta es EXCLUSIVO. F = AAAA-MM-DD o AAAA-MM-DDTHH:MM.
              Atajos para --desde: hoy, mañana, semana (lunes a domingo actual).
  ver         <id> [--json]
  crear       --titulo T --inicio F [--fin F] [--categoria C] [--dia-completo] [--descripcion T]
              [--color N] [--libre|--ocupado] [--avisos 30,10|ninguno] [--repetir REGLA]
              Día completo: --inicio AAAA-MM-DD [--fin AAAA-MM-DD, último día INCLUIDO].
              --repetir: diaria | laborables | semanal | mensual | anual | "RRULE:FREQ=..."
              [--google-id ID] guarda el id del mismo evento en Google (mientras van en paralelo).
  actualizar  <id> [mismas opciones que crear] [--alcance esta|siguientes|todas]
  marcar-hecho <id>      Marca la tarea como hecha (solo esa repetición si es una serie).
  desmarcar    <id>      La vuelve a dejar pendiente.
              "Hecho" es un campo propio (en --json: "hecho": true); el título NO lleva "✅".
              En la salida de texto las hechas salen con "✅ " delante. Si un título llega
              con "✅ " delante (crear/actualizar), se quita y se marca como hecha.
  borrar      <id> [--alcance esta|siguientes|todas]
  buscar      <texto> [--desde F] [--hasta F] [--json]   (por defecto, todo el año)
  huecos      [--dia AAAA-MM-DD] [--desde-hora HH:MM] [--json]   Huecos libres de la jornada.
  pendientes  [--dias N] [--json]   Lo que toca arrastrar a hoy: eventos con hora de los últimos N días (14)
              sin hacer, YA filtrados (fuera ⏰, rutinas, Reuniones, Personal y eventos con invitados o ajenos).
              Dice también la hora desde la que colocar y los huecos libres de hoy. No cambia nada.
  categorias  [--json]
  pegatinas                        Lista las pegatinas disponibles.
  pegatina-dia <AAAA-MM-DD> <nombre|ninguna>   Pega (o quita) una pegatina en un día.
  En crear/actualizar: --pegatina <nombre|ninguna> pone una pegatina en el evento.
  super [listar]                     Súper recordatorios (arriba en «todo el día», sin categoría ni hora).
  super crear --titulo T --inicio F [--color #rrggbb] [--pegatina nombre]   (uno por día)
  super cambiar <id> [mismas opciones] · super borrar <id>

Ids: un evento suelto es "abc123"; una repetición de una serie es "abc123@2026-12-02T08:00".
También valen los ids de Google (eventId, o "<serie>_20261202T083000Z" de una repetición).
Categorías: las que tengas creadas; se ven con la orden "categorias".
Colores (--color): 1 Lavanda, 2 Salvia, 3 Uva, 4 Flamenco, 5 Plátano, 6 Mandarina, 7 Pavo real,
  8 Grafito, 9 Arándano, 10 Albahaca, 11 Tomate.`;

function args(argv) {
  const pos = []; const op = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const sig = argv[i + 1];
      if (sig === undefined || sig.startsWith('--')) op[k] = true; else { op[k] = sig; i++; }
    } else pos.push(a);
  }
  return { pos, op };
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
function hoy() { return D.ahoraPared().slice(0, 10); }
function fecha(v) {
  if (!v) return v;
  const h = hoy();
  if (v === 'hoy') return h;
  if (v === 'mañana' || v === 'manana') return D.sumarMin(h, 1440);
  if (v === 'ayer') return D.sumarMin(h, -1440);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v)) return v.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) return v.slice(0, 16);
  return v;
}
function lunes(dia) { const dow = (D.aFecha(dia).getUTCDay() + 6) % 7; return D.sumarMin(dia, -dow * 1440); }

const REPETIR = {
  diaria: 'RRULE:FREQ=DAILY', laborables: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  semanal: 'RRULE:FREQ=WEEKLY', mensual: 'RRULE:FREQ=MONTHLY', anual: 'RRULE:FREQ=YEARLY', ninguna: null, no: null,
};
function cambiosDe(op, d, existente) {
  const c = {};
  if (op.titulo !== undefined) c.titulo = String(op.titulo);
  if (op.descripcion !== undefined) c.descripcion = op.descripcion === true ? '' : String(op.descripcion);
  if (op.ubicacion !== undefined) c.ubicacion = String(op.ubicacion);
  if (op.pegatina !== undefined) {
    if (op.pegatina === 'ninguna' || op.pegatina === true) c.pegatina = null;
    else { if (!D.listarPegatinas().has(String(op.pegatina))) throw new Error(`No existe la pegatina "${op.pegatina}". Hay: ${[...D.listarPegatinas().keys()].join(', ')}`); c.pegatina = String(op.pegatina); }
  }
  if (op.categoria !== undefined || op.calendario !== undefined) {
    const ref = op.categoria !== undefined ? op.categoria : op.calendario;
    const cat = D.buscarCategoria(d, ref);
    if (!cat) throw new Error(`No existe la categoría "${ref}". Hay: ${d.categorias.map((x) => x.nombre).join(', ')}`);
    c.categoria = cat.id;
  }
  if (op.color !== undefined) c.colorId = op.color === 'ninguno' || op.color === true ? null : String(op.color);
  if (op.libre) c.libre = true;
  if (op.ocupado) c.libre = false;
  if (op.avisos !== undefined) c.avisos = op.avisos === 'ninguno' ? [] : op.avisos === 'defecto' ? null : String(op.avisos).split(',').map(Number);
  if (op.repetir !== undefined) {
    const r = String(op.repetir);
    c.recurrencia = r in REPETIR ? (REPETIR[r] ? [REPETIR[r]] : null) : [r.startsWith('RRULE:') ? r : 'RRULE:' + r];
  }
  const dc = op['dia-completo'] ? true : op['con-hora'] ? false : undefined;
  if (dc !== undefined) c.diaCompleto = dc;
  if (op.inicio !== undefined) c.inicio = fecha(op.inicio);
  if (op.fin !== undefined) c.fin = fecha(op.fin);
  const esDC = dc !== undefined ? dc : existente ? existente.diaCompleto : (c.inicio && D.esDia(c.inicio));
  if (esDC) {
    if (c.inicio && !D.esDia(c.inicio)) c.inicio = c.inicio.slice(0, 10);
    if (c.fin) c.fin = D.sumarMin(c.fin.slice(0, 10), 1440); // el usuario da el último día incluido
    if (c.inicio && !c.fin && (!existente || !existente.diaCompleto)) c.fin = D.sumarMin(c.inicio, 1440);
    if (c.inicio && !c.fin && existente && existente.diaCompleto) c.fin = D.sumarMin(c.inicio, D.minutosEntre(existente.inicio, existente.fin));
    c.diaCompleto = true;
  } else if (c.inicio && !c.fin && existente && !existente.diaCompleto) {
    c.fin = D.sumarMin(c.inicio, D.minutosEntre(existente.inicio, existente.fin));
  }
  return c;
}

function texto(d, i, conCategoria = true) {
  const cat = d.categorias.find((c) => c.id === i.categoria);
  let cuando;
  if (i.diaCompleto) {
    const ultimo = D.sumarMin(i.fin, -1440);
    cuando = ultimo > i.inicio ? `${i.inicio} → ${ultimo} (día completo)` : `${i.inicio} (día completo)`;
  } else cuando = `${i.inicio.replace('T', ' ')}–${i.fin.slice(0, 10) === i.inicio.slice(0, 10) ? i.fin.slice(11) : i.fin.replace('T', ' ')}`;
  return `${cuando} · ${i.hecho ? '✅ ' : ''}${i.titulo}${conCategoria && cat ? ' · ' + cat.nombre : ''}${i.recurrente ? ' · ↻' : ''}  [${i.id}]`;
}
function salida(d, x, json) {
  if (json) { console.log(JSON.stringify(x, null, 1)); return; }
  if (Array.isArray(x)) {
    if (!x.length) { console.log('(nada)'); return; }
    let dia = null;
    for (const i of x) {
      const di = i.inicio.slice(0, 10);
      if (di !== dia) { dia = di; console.log(`\n${DIAS[D.aFecha(di).getUTCDay()]} ${di}`); }
      console.log('  ' + texto(d, i));
    }
    return;
  }
  if (x && x.inicio) console.log(texto(d, x)); else console.log(JSON.stringify(x));
}

function main() {
  const { pos, op } = args(process.argv.slice(2));
  const orden = pos.shift();
  const json = !!op.json;
  if (!orden || orden === 'ayuda' || op.ayuda || op.help) { console.log(AYUDA); return; }
  const alcance = op.alcance || 'esta';
  if (!['esta', 'siguientes', 'todas'].includes(alcance)) throw new Error('--alcance debe ser esta, siguientes o todas');

  switch (orden) {
    case 'listar': case 'buscar': {
      const d = D.cargar();
      let desde = fecha(op.desde || (orden === 'buscar' ? hoy().slice(0, 4) + '-01-01' : 'hoy'));
      let hasta = fecha(op.hasta);
      if (op.desde === 'semana' || op.semana) { desde = lunes(hoy()); hasta = hasta || D.sumarMin(desde, 7 * 1440); }
      if (!hasta) hasta = orden === 'buscar' ? (Number(hoy().slice(0, 4)) + 1) + '-01-01' : D.sumarMin(desde.slice(0, 10), 1440);
      const filtro = {};
      if (op.categoria || op.calendario) {
        const cat = D.buscarCategoria(d, op.categoria || op.calendario);
        if (!cat) throw new Error(`No existe la categoría "${op.categoria || op.calendario}"`);
        filtro.categorias = [cat.id];
      }
      if (orden === 'buscar') filtro.texto = pos.join(' ') || op.texto;
      else if (op.texto) filtro.texto = op.texto;
      const lista = D.listar(d, desde, hasta, filtro).map((i) => { const c = Object.assign({}, i); delete c.color; if (!json) return c; c.categoriaNombre = (d.categorias.find((k) => k.id === i.categoria) || {}).nombre; return c; });
      salida(d, lista, json);
      break;
    }
    case 'ver': {
      const d = D.cargar();
      const { ev, clave } = D.buscarEvento(d, pos[0]);
      const i = D.instanciaDe(ev, clave);
      if (json) console.log(JSON.stringify(Object.assign({}, i, { google: ev.google || null }), null, 1));
      else { salida(d, i); if (i.descripcion) console.log(i.descripcion); if (ev.recurrencia) console.log('Repite: ' + ev.recurrencia.join(' ')); }
      break;
    }
    case 'crear': {
      if (!op.titulo || !op.inicio) throw new Error('crear necesita --titulo y --inicio');
      const r = D.modificar((d) => {
        const c = cambiosDe(op, d, null);
        c.categoria = c.categoria || 'desarrollo';
        c.origen = op.origen || 'claude';
        if (op['google-id']) c.google = { id: String(op['google-id']), calendarId: op['google-calendario'] ? String(op['google-calendario']) : null };
        return D.crear(d, c);
      });
      salida(D.cargar(), r, json);
      break;
    }
    case 'actualizar': {
      if (!pos[0]) throw new Error('Falta el id');
      const r = D.modificar((d) => {
        const { ev, clave } = D.buscarEvento(d, pos[0]);
        const c = cambiosDe(op, d, D.instanciaDe(ev, clave));
        if (!Object.keys(c).length) throw new Error('No hay nada que cambiar');
        return D.actualizar(d, pos[0], c, alcance);
      });
      salida(D.cargar(), r, json);
      break;
    }
    case 'marcar-hecho': case 'desmarcar': {
      if (!pos[0]) throw new Error('Falta el id');
      const r = D.modificar((d) => D.marcarHecho(d, pos[0], orden === 'marcar-hecho'));
      salida(D.cargar(), r, json);
      break;
    }
    case 'borrar': {
      if (!pos[0]) throw new Error('Falta el id');
      const r = D.modificar((d) => D.borrar(d, pos[0], alcance));
      console.log(json ? JSON.stringify(r) : `Borrado: ${r.titulo} [${r.borrado}]${r.desde ? ' desde ' + r.desde : ''} (hay copia en datos/copias)`);
      break;
    }
    case 'huecos': {
      const d = D.cargar();
      const dia = fecha(op.dia || 'hoy');
      const desdeHora = op['desde-hora'] ? `${dia}T${op['desde-hora']}` : null;
      const h = D.huecos(d, dia, desdeHora);
      if (json) console.log(JSON.stringify(h, null, 1));
      else console.log(h.length ? h.map((x) => `${x.inicio.slice(11)}–${x.fin.slice(11)} (${x.minutos} min)`).join('\n') : '(sin huecos)');
      break;
    }
    case 'pendientes': {
      // Arrastre de la mañana en UNA orden fija (sin filtrar el --json a mano): candidatos + hora de colocación + huecos de hoy.
      const d = D.cargar();
      const dia = hoy();
      const dias = Math.max(1, parseInt(op.dias, 10) || 14);
      const desde = D.sumarMin(dia, -dias * 1440);
      const esRutina = (i) => (i.recurrencia || []).some((r) => {
        if (/FREQ=DAILY/.test(r)) return true;
        const m = /FREQ=WEEKLY/.test(r) && /BYDAY=([A-Z,]+)/.exec(r);
        return !!m && m[1].split(',').length >= 3;
      });
      const lista = D.listar(d, desde, dia, {}).filter((i) => !i.diaCompleto && !i.hecho && !i.recordatorio && !esRutina(i)
        && !['reuniones', 'personal'].includes(i.categoria) && !(i.invitados || []).length && i.organizadorPropio !== false);
      const ahora = D.ahoraPared().slice(0, 16);
      const min = Number(ahora.slice(14, 16));
      let colocar = D.sumarMin(ahora, (15 - (min % 15)) % 15);
      if (colocar < dia + 'T09:00') colocar = dia + 'T09:00';
      const h = D.huecos(d, dia, colocar);
      const jor = D.jornada(dia);
      const finJornada = jor.length ? jor[jor.length - 1][1] : null;
      if (json) {
        console.log(JSON.stringify({ ahora, colocarDesde: colocar, finJornada, pendientes: lista.map((i) => ({
          id: i.id, titulo: i.titulo, inicio: i.inicio, fin: i.fin, minutos: D.minutosEntre(i.inicio, i.fin),
          categoria: (d.categorias.find((k) => k.id === i.categoria) || {}).nombre, serie: i.recurrente,
        })), huecos: h }, null, 1));
        break;
      }
      console.log(`Ahora: ${DIAS[D.aFecha(dia).getUTCDay()]} ${ahora.replace('T', ' ')} · colocar desde las ${colocar.slice(11)}${finJornada ? ' · fin de jornada ' + finJornada.slice(11) : ' · hoy no es laborable'}`);
      console.log(`\nPendientes sin hacer desde ${desde} (${lista.length}):`);
      if (!lista.length) console.log('  (ninguno)');
      for (const i of lista) {
        const cat = d.categorias.find((k) => k.id === i.categoria);
        console.log(`  ${i.inicio.replace('T', ' ')}–${i.fin.slice(11)} (${D.minutosEntre(i.inicio, i.fin)} min) · ${i.titulo}${cat ? ' · ' + cat.nombre : ''}${i.recurrente ? ' · ↻ serie (mover con --alcance esta)' : ''}  [${i.id}]`);
      }
      console.log(`\nHuecos de hoy desde las ${colocar.slice(11)}:`);
      console.log(h.length ? h.map((x) => `  ${x.inicio.slice(11)}–${x.fin.slice(11)} (${x.minutos} min)`).join('\n') : '  (sin huecos)');
      break;
    }
    case 'pegatinas': {
      const l = D.listarPegatinas();
      console.log(json ? JSON.stringify([...l.keys()]) : [...l.keys()].join('\n'));
      break;
    }
    case 'pegatina-dia': {
      const [dia, nombre] = pos;
      if (!dia) throw new Error('Uso: pegatina-dia AAAA-MM-DD <nombre|ninguna>');
      const n = !nombre || nombre === 'ninguna' ? null : nombre;
      if (n && !D.listarPegatinas().has(n)) throw new Error(`No existe la pegatina "${n}"`);
      const r = D.modificar((d) => D.pegatinaDia(d, fecha(dia), n));
      console.log(json ? JSON.stringify(r) : (r.pegatina ? `Pegatina «${r.pegatina}» en ${r.dia}` : `Quitada la pegatina de ${r.dia}`));
      break;
    }
    case 'super': {
      // Súper recordatorios (fila «todo el día», sin categoría): super [listar] | super crear … | super cambiar <id> … | super borrar <id>
      const [acc = 'listar', id] = pos;
      if (acc === 'listar') {
        const l = (D.cargar().destacados || []).slice().sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
        console.log(json ? JSON.stringify(l, null, 1) : l.length ? l.map((r) => `${r.inicio}${r.fin !== r.inicio ? ' → ' + r.fin : ''} · ${r.titulo} · ${r.color}${r.pegatina ? ' · ' + r.pegatina : ''}  [${r.id}]`).join('\n') : '(ninguno)');
        break;
      }
      const x = {};
      if (op.titulo !== undefined) x.titulo = String(op.titulo);
      if (op.inicio !== undefined) x.inicio = fecha(op.inicio);
      if (op.color !== undefined) x.color = String(op.color);
      if (op.pegatina !== undefined) {
        x.pegatina = op.pegatina === 'ninguna' || op.pegatina === true ? null : String(op.pegatina);
        if (x.pegatina && !D.listarPegatinas().has(x.pegatina)) throw new Error(`No existe la pegatina "${x.pegatina}". Hay: ${[...D.listarPegatinas().keys()].join(', ')}`);
      }
      if (acc === 'crear') { if (!x.titulo || !x.inicio) throw new Error('Uso: super crear --titulo T --inicio F [--color #rrggbb] [--pegatina nombre]'); }
      else if (acc === 'cambiar' || acc === 'borrar') { if (!id) throw new Error(`Uso: super ${acc} <id>`); x.id = id; }
      else throw new Error('Uso: super [listar|crear|cambiar|borrar]');
      const r = D.modificar((d) => D.destacado(d, acc === 'cambiar' ? 'actualizar' : acc, x));
      console.log(json ? JSON.stringify(r) : acc === 'borrar' ? `Borrado «${r.titulo}»` : `${r.inicio}${r.fin !== r.inicio ? ' → ' + r.fin : ''} · ${r.titulo} · ${r.color}  [${r.id}]`);
      break;
    }
    case 'categorias': case 'calendarios': {
      const d = D.cargar();
      if (json) console.log(JSON.stringify(d.categorias, null, 1));
      else for (const c of d.categorias) console.log(`${c.nombre}  (${c.id}, ${c.color})`);
      break;
    }
    default:
      throw new Error(`Orden desconocida: ${orden}. Ejecuta sin argumentos para ver la ayuda.`);
  }
}

try { main(); } catch (e) { console.error('Error: ' + e.message); process.exit(1); }
