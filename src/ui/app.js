'use strict';
/* Calendario · interfaz. Fechas como texto de pared: "AAAA-MM-DD" y "AAAA-MM-DDTHH:MM". */

document.documentElement.classList.add(window.cal.plataforma === 'darwin' ? 'mac' : 'win');
const DESHACER = window.cal.plataforma === 'darwin' ? '⌘Z' : 'Ctrl+Z';
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, ...hijos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) e.append(h.nodeType ? h : document.createTextNode(String(h)));
  return e;
};

// ───────────── fechas ─────────────
const F = {
  aD: (s) => new Date((s.length === 10 ? s + 'T00:00' : s) + ':00Z'),
  dia: (d) => d.toISOString().slice(0, 10),
  hora: (d) => d.toISOString().slice(0, 16),
  mas: (s, dias) => F.dia(new Date(F.aD(s.slice(0, 10)).getTime() + dias * 864e5)),
  masMin: (s, m) => { const d = new Date(F.aD(s).getTime() + m * 6e4); return s.length === 10 ? F.dia(d) : F.hora(d); },
  dow: (s) => (F.aD(s).getUTCDay() + 6) % 7, // 0 = lunes
  lunes: (s) => F.mas(s, -F.dow(s)),
  min: (s) => (s.length === 10 ? 0 : Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16))),
  hm: (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
  comoHora: (s) => (s.length === 10 ? s + 'T00:00' : s),
  entre: (a, b) => Math.round((F.aD(F.comoHora(b)) - F.aD(F.comoHora(a))) / 6e4),
  fmt: (s, o) => new Intl.DateTimeFormat('es-ES', Object.assign({ timeZone: 'UTC' }, o)).format(F.aD(s)),
  may: (t) => t.charAt(0).toUpperCase() + t.slice(1),
  semanaISO: (s) => { const d = F.aD(s); const j = F.mas(s, 3 - F.dow(s)); const a = F.aD(j.slice(0, 4) + '-01-04'); return 1 + Math.round((F.aD(j) - F.aD(F.lunes(F.dia(a)))) / 6048e5); },
};
const _local = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ahora() { const p = Object.fromEntries(_local.formatToParts(new Date()).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
const hoy = () => ahora().slice(0, 10);

// ───────────── estado ─────────────
const guardado = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (_) { return def; } };
const guardar = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const E = {
  vista: guardado('vista', 'semana'),
  fecha: hoy(),
  mini: hoy().slice(0, 7),
  ocultas: new Set(guardado('ocultas', [])),
  verHechos: guardado('verHechos', true),
  verFindes: guardado('verFindes', true),
  sel: null,          // id de la instancia seleccionada
  borrador: null,     // evento nuevo sin guardar
  inst: [], categorias: [], colores: {}, ajustes: {},
  scroll: null,
};
if (E.vista === 'semana') E.fecha = F.lunes(E.fecha);
let H = 48; // px por hora: se estira para que la jornada (7:30-16:30) llene el alto visible
const H_MIN = 48, VER_DESDE = 7.5, VER_HORAS = 9;
// Ajusta H al alto de la rejilla; si cambia, convierte el scroll guardado a la nueva escala. Devuelve true si cambió.
function ajustarAlto(c) {
  const n = Math.max(H_MIN, Math.floor(c.clientHeight / VER_HORAS));
  if (n === H) return false;
  if (E.scroll !== null) E.scroll = Math.round(E.scroll * n / H);
  H = n;
  document.documentElement.style.setProperty('--hora', H + 'px');
  return true;
}
const PASO = 15; // minutos

// ───────────── datos ─────────────
// En día/semana, E.fecha es el primer día visible (con el desplazamiento horizontal puede ser cualquier día).
const saltaFindes = () => E.vista === 'semana' && !E.verFindes;
const nVisibles = () => (E.vista === 'dia' ? 1 : saltaFindes() ? 5 : 7);
function laborable(s) { while (saltaFindes() && F.dow(s) > 4) s = F.mas(s, 1); return s; }
function paso(s, k) {
  let d = s; const dir = Math.sign(k);
  for (let n = 0; n < Math.abs(k); n++) { d = F.mas(d, dir); while (saltaFindes() && F.dow(d) > 4) d = F.mas(d, dir); }
  return d;
}
function rangoVista() {
  if (E.vista !== 'mes') { const a = laborable(E.fecha); return [a, paso(a, nVisibles())]; }
  const primero = E.fecha.slice(0, 7) + '-01';
  const l = F.lunes(primero);
  return [l, F.mas(l, 42)];
}
async function cargar() {
  const [a, b] = rangoVista();
  // Se cargan 5 semanas a cada lado para poder deslizar sin esperas
  const desde = F.mas(a, -35); const hasta = F.mas(b, 35);
  const turno = (E.turnoCarga = (E.turnoCarga || 0) + 1);
  const r = await window.cal.rango(desde + 'T00:00', hasta + 'T00:00');
  if (turno !== E.turnoCarga) return; // llegó una carga más reciente
  E.inst = r.instancias; E.categorias = r.categorias; E.colores = r.colores; E.ajustes = r.ajustes;
  E.cargado = [desde, hasta];
  E.pegDia = r.pegatinasDia || {};
  E.dest = r.destacados || [];
  pintar();
  cargarDeseos();
}
const visibles = () => E.inst.filter((i) => !E.ocultas.has(i.categoria) && (E.verHechos || !i.hecho));
const categoria = (id) => E.categorias.find((c) => c.id === id) || { nombre: id, color: '#999' };
const colorDe = (i) => (i.colorId && E.colores[i.colorId] ? E.colores[i.colorId].color : categoria(i.categoria).color);

// ───────────── pintar ─────────────
function pintar() {
  pintarVista();
  pintarCategorias();
  // Si estás escribiendo en el panel (título, descripción…), no se rehace: perderías el foco y lo escrito.
  // Se repinta solo al salir del campo (el cambio se guarda y recarga).
  if (escribiendoEnPanel()) return;
  pintarPanel();
}
function escribiendoEnPanel() {
  const a = document.activeElement;
  return !!(a && a.closest && a.closest('#panel') && /INPUT|TEXTAREA/.test(a.tagName) && !/checkbox|radio|date|time/.test(a.type || ''));
}
function pintarVista() {
  const cuerpo = $('#vista .cuerpo');
  if (cuerpo) E.scroll = cuerpo.scrollTop;
  pintarBarra();
  pintarMini();
  const v = $('#vista');
  v.innerHTML = '';
  if (E.vista === 'mes') v.append(vistaMes()); else v.append(...vistaDias());
  let c = $('#vista .cuerpo');
  if (c && ajustarAlto(c)) { v.innerHTML = ''; v.append(...vistaDias()); c = $('#vista .cuerpo'); }
  if (c) {
    c.scrollTop = E.scroll !== null ? E.scroll : VER_DESDE * H;
    const anchoScroll = c.offsetWidth - c.clientWidth;
    v.style.setProperty('--scroll', anchoScroll + 'px');
  }
  pintarFantasma();
}
// Vista previa del evento que estás creando: la zona azul se queda en la rejilla y sigue las horas del panel.
function pintarFantasma() {
  document.querySelectorAll('.fantasma.borrador').forEach((n) => n.remove());
  const b = E.borrador;
  if (!b || b.diaCompleto || E.vista === 'mes') return;
  for (const col of document.querySelectorAll('.col')) {
    const t = tramos(b, col.dataset.dia);
    if (!t) continue;
    const alto = Math.max(((t.e - t.s) / 60) * H, 14);
    col.append(el('div', { class: `fantasma borrador ${alto < 30 ? 'corto' : ''}`, style: `top:${(t.s / 60) * H}px;height:${alto}px` },
      el('span', { class: 'ft' }, b.titulo.trim() || 'Nuevo evento'), el('span', { class: 'fh' }, `${b.inicio.slice(11)} – ${b.fin.slice(11)}`)));
  }
}

function pintarBarra() {
  const [a, b] = rangoVista();
  let t;
  if (E.vista === 'mes') t = F.fmt(E.fecha.slice(0, 7) + '-01', { month: 'long', year: 'numeric' });
  else if (E.vista === 'dia') t = F.fmt(E.fecha, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  else {
    const ult = F.mas(b, -1);
    t = a.slice(0, 7) === ult.slice(0, 7) ? F.fmt(a, { month: 'long', year: 'numeric' })
      : `${F.fmt(a, { month: 'short' })} – ${F.fmt(ult, { month: 'short', year: 'numeric' })}`;
  }
  $('#titulo-periodo').textContent = F.may(t);
  pintarFrase();
  $('#semana-num').textContent = E.vista === 'mes' ? '' : `Semana ${F.semanaISO(E.vista === 'dia' ? E.fecha : paso(a, Math.floor(nVisibles() / 2)))}`;
  for (const b2 of document.querySelectorAll('#selector-vista button')) b2.classList.toggle('activo', b2.dataset.vista === E.vista);
}

function pintarMini() {
  const m = $('#minimes');
  const primero = E.mini + '-01';
  const l = F.lunes(primero);
  const [ra, rb] = rangoVista();
  const h = hoy();
  const rej = el('div', { class: 'mm-rejilla' }, ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => el('span', { class: 'dn' }, x)));
  for (let i = 0; i < 42; i++) {
    const d = F.mas(l, i);
    const cls = [d.slice(0, 7) !== E.mini ? 'otro' : '', d === h ? 'hoy' : '', E.vista !== 'mes' && d >= ra && d < rb ? 'en-rango' : ''].join(' ');
    rej.append(el('span', { class: cls, onclick: () => { if (E.vista === 'mes') { E.vista = 'semana'; guardar('vista', 'semana'); } E.fecha = E.vista === 'semana' ? F.lunes(d) : d; cargar(); } }, Number(d.slice(8))));
  }
  const mover = (n) => { const d = F.aD(primero); d.setUTCMonth(d.getUTCMonth() + n); E.mini = F.dia(d).slice(0, 7); pintarMini(); };
  m.innerHTML = '';
  m.append(el('div', { class: 'mm-cab' }, el('b', {}, F.may(F.fmt(primero, { month: 'long', year: 'numeric' }))),
    el('div', {}, el('button', { onclick: () => mover(-1) }, '‹'), el('button', { onclick: () => mover(1) }, '›'))), rej);
}

function pintarCategorias() {
  const ul = $('#lista-categorias');
  ul.innerHTML = '';
  for (const c of E.categorias) {
    const li = el('li', { class: E.ocultas.has(c.id) ? 'oculta' : '', style: `--c:${c.color}`, title: 'Clic: mostrar/ocultar' },
      el('span', { class: 'caja' }), c.nombre,
      el('span', { class: 'solo', title: 'Ver solo esta', onclick: (ev) => { ev.stopPropagation(); E.ocultas = new Set(E.categorias.filter((x) => x.id !== c.id).map((x) => x.id)); guardar('ocultas', [...E.ocultas]); pintar(); } }, 'solo'));
    li.addEventListener('click', () => { if (E.ocultas.has(c.id)) E.ocultas.delete(c.id); else E.ocultas.add(c.id); guardar('ocultas', [...E.ocultas]); pintar(); });
    ul.append(li);
  }
  if (E.ocultas.size) ul.append(el('li', { style: 'color:var(--texto-2);font-size:12px', onclick: () => { E.ocultas.clear(); guardar('ocultas', []); pintar(); } }, 'Mostrar todas'));
}

// Ventana para crear, renombrar, colorear, ordenar y borrar categorías. Cada cambio se guarda al momento (⌘Z lo deshace al cerrar).
const COLORES_CATEGORIA = ['#2F80ED', '#E8457C', '#F2994A', '#16A3A3', '#E2B203', '#5DB84A', '#9B51E0', '#EB5757', '#9A9A9A'];
async function editarCategorias() {
  const m = $('#modal');
  let uso = await window.cal.usoCategorias();
  let borrando = null; // id de la categoría que se está a punto de borrar
  const lista = el('div', { class: 'cats' });
  const cerrar = async () => {
    const a = document.activeElement;
    if (a && m.contains(a) && a.tagName === 'INPUT') a.blur(); // guarda el nombre a medio escribir
    m.hidden = true; m.innerHTML = ''; m.onclick = null; document.removeEventListener('keydown', tecla, true);
  };
  const tecla = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (borrando) { borrando = null; pintarLista(); } else cerrar(); }
  };
  const hacer = async (accion, x) => {
    try {
      const r = await window.cal.categoria(accion, x);
      uso = await window.cal.usoCategorias();
      await cargar();
      // Al cambiar nombre o color no se rehace la lista: se perdería el clic que venga justo después
      if (accion !== 'actualizar') pintarLista();
      return r;
    } catch (e) { avisar(e.message); pintarLista(); return null; }
  };
  const fila = (c, k) => {
    if (borrando === c.id) {
      const n = uso[c.id] || 0;
      const sel = n ? el('select', {}, E.categorias.filter((y) => y.id !== c.id).map((y) => el('option', { value: y.id }, y.nombre))) : null;
      return el('div', { class: 'cat borrando', style: `--c:${c.color}` },
        el('span', {}, n ? `«${c.nombre}» tiene ${n} ${n === 1 ? 'evento' : 'eventos'}. Pasar a:` : `¿Eliminar «${c.nombre}»? No tiene eventos.`), sel,
        el('div', { class: 'acciones' },
          el('button', { class: 'boton', onclick: () => { borrando = null; pintarLista(); } }, 'Cancelar'),
          el('button', { class: 'boton peligro', onclick: async () => {
            borrando = null;
            const r = await hacer('borrar', { id: c.id, destino: sel && sel.value });
            if (r) { E.ocultas.delete(c.id); guardar('ocultas', [...E.ocultas]); pintar(); }
          } }, 'Eliminar')));
    }
    const nombre = el('input', { class: 'nombre', type: 'text', value: c.nombre, maxlength: 40, 'aria-label': 'Nombre', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); nombre.blur(); } },
      onchange: async () => { const r = await hacer('actualizar', { id: c.id, nombre: nombre.value }); if (r) nombre.value = r.nombre; } });
    return el('div', { class: 'cat', style: `--c:${c.color}`, 'data-cat': c.id },
      el('label', { class: 'color', title: 'Cambiar el color' }, el('input', { type: 'color', value: c.color, oninput: (e) => e.target.closest('.cat').style.setProperty('--c', e.target.value), onchange: (e) => hacer('actualizar', { id: c.id, color: e.target.value }) })),
      nombre,
      el('button', { class: 'mini', title: 'Subir', disabled: k === 0, onclick: () => hacer('mover', { id: c.id, pasos: -1 }) }, '↑'),
      el('button', { class: 'mini', title: 'Bajar', disabled: k === E.categorias.length - 1, onclick: () => hacer('mover', { id: c.id, pasos: 1 }) }, '↓'),
      el('button', { class: 'mini', title: E.categorias.length < 2 ? 'Tiene que quedar al menos una' : 'Eliminar', disabled: E.categorias.length < 2, onclick: () => { borrando = c.id; pintarLista(); } }, '✕'));
  };
  function pintarLista() { lista.replaceChildren(...E.categorias.map(fila)); }
  const colorLibre = () => COLORES_CATEGORIA.find((c) => !E.categorias.some((y) => y.color.toLowerCase() === c.toLowerCase())) || COLORES_CATEGORIA[0];
  const colorNuevo = el('input', { type: 'color', oninput: () => colorNuevo.parentNode.style.setProperty('--c', colorNuevo.value) });
  const ponerColor = () => { colorNuevo.value = colorLibre().toLowerCase(); colorNuevo.parentNode.style.setProperty('--c', colorNuevo.value); };
  const nombreNuevo = el('input', { class: 'nombre', type: 'text', maxlength: 40, placeholder: 'Nueva categoría…', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); crear(); } } });
  const crear = async () => {
    if (!nombreNuevo.value.trim()) { nombreNuevo.focus(); return; }
    if (await hacer('crear', { nombre: nombreNuevo.value, color: colorNuevo.value })) { nombreNuevo.value = ''; ponerColor(); lista.scrollTop = lista.scrollHeight; }
    nombreNuevo.focus();
  };
  const nueva = el('div', { class: 'cat nueva' }, el('label', { class: 'color', title: 'Elegir el color' }, colorNuevo), nombreNuevo, el('button', { class: 'boton primario', onclick: crear }, 'Añadir'));
  ponerColor(); pintarLista();
  document.addEventListener('keydown', tecla, true);
  m.innerHTML = '';
  m.append(el('div', { class: 'dialogo dialogo-cats' }, el('h3', {}, 'Categorías'), lista, nueva,
    el('div', { class: 'acciones' }, el('button', { class: 'boton', onclick: cerrar }, 'Listo'))));
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) cerrar(); };
}

// ───────────── adornos: pegatinas y frases ─────────────
E.adornos = { pegatinas: new Map(), frases: {} };
async function cargarAdornos() {
  try {
    const a = await window.cal.adornos();
    E.adornos = { pegatinas: new Map(a.pegatinas.map((p) => [p.nombre, p.url])), frases: a.frases || {} };
  } catch (_) {}
}
const urlPeg = (n) => (n ? E.adornos.pegatinas.get(n) : null);
function imgPeg(n, clase) { const u = urlPeg(n); return u ? el('img', { class: `peg ${clase || ''}`, src: u, alt: n, draggable: 'false' }) : null; }
const FRASES_BASE = {
  hecha: ['¡Fuera de combate!'], diaTodoHecho: ['No queda ni un rival en pie'], diaBien: ['Vas en nube y sin escalas'],
  diaEmpezando: ['Siguiente combate: elige rival'], ultima: ['Último rival en pie. Acaba con él'], diaMal: ['El calendario va ganando. Toca remontada'],
  diaVacio: ['Hoy no hay rivales. Día de isla y hamaca'], finde: ['Hoy se entrena en el sofá'], ahora: ['Combate en curso: {tarea}'],
  casiBola: ['Una tarea más y cae otra bola'], casiShenron: ['Falta una bola para despertar a Shenron'], deseos: ['Shenron te espera. ¡Pide algo!'],
};
const frases = (tipo) => { const l = E.adornos.frases[tipo]; return l && l.length ? l : FRASES_BASE[tipo]; };
const hash = (t) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const azar = (l) => l[Math.floor(Math.random() * l.length)];
function estadoDelDia() {
  const h = hoy();
  if (!E.cargado || h < E.cargado[0] || h >= E.cargado[1]) return null;
  if (F.dow(h) > 4) return { tipo: 'finde' };
  const ahoraS = ahora();
  const tareas = E.inst.filter((i) => !i.diaCompleto && !i.libre && !categoria(i.categoria).sinBolas && i.inicio.slice(0, 10) === h);
  if (!tareas.length) return { tipo: 'diaVacio' };
  const hechas = tareas.filter((i) => i.hecho).length;
  const atrasadas = tareas.filter((i) => !i.hecho && F.comoHora(i.fin) <= ahoraS).length;
  const enCurso = tareas.find((i) => !i.hecho && F.comoHora(i.inicio) <= ahoraS && F.comoHora(i.fin) > ahoraS);
  const corto = (t) => (t.length > 34 ? t.slice(0, 33).trimEnd() + '…' : t);
  const e = { hechas, total: tareas.length, atrasadas, tarea: enCurso && enCurso.titulo ? corto(enCurso.titulo.trim()) : undefined };
  if (hechas === tareas.length) return { tipo: 'diaTodoHecho', ...e };
  if (atrasadas >= 3) return { tipo: 'diaMal', ...e };
  if (hechas * 2 >= tareas.length) return { tipo: 'diaBien', ...e };
  return { tipo: 'diaEmpezando', ...e };
}
// La frase sale de lo que está pasando: cómo va el día, la tarea que toca ahora, si estás a punto de conseguir una bola…
// Cambia cada hora y cada vez que marcas algo. En las frases valen {hechas} {quedan} {total} {atrasadas} {tarea}.
const EMOJI_FRASE = { diaTodoHecho: '🏆', diaBien: '💪', diaEmpezando: '☁️', ultima: '🥊', diaMal: '😮‍💨', diaVacio: '📡', finde: '🛋️', ahora: '🥊', casiBola: '🟠', casiShenron: '🐉', deseos: '🐉' };
function temasDeFrase(e) {
  const temas = [e.total - e.hechas === 1 ? 'ultima' : e.tipo];
  const quedaAlgo = e.total > e.hechas;
  if (e.tarea) temas.push('ahora');
  const d = E.deseos;
  if (d && d.pendientes) temas.push('deseos');
  else if (d && quedaAlgo && d.bolas === 6) temas.push('casiShenron');
  else if (d && quedaAlgo && d.faltanTareas === 1) temas.push('casiBola');
  return temas;
}
function pintarFrase() {
  const e = estadoDelDia();
  const n = $('#frase-dia');
  if (!e) return;
  const semilla = `${ahora().slice(0, 13)}|${e.tipo}|${e.hechas || 0}`;
  const temas = temasDeFrase(e);
  const tema = temas[hash('tema' + semilla) % temas.length];
  const l = frases(tema);
  const datos = { hechas: e.hechas, total: e.total, quedan: e.total - e.hechas, atrasadas: e.atrasadas, tarea: e.tarea };
  const f = l[hash(semilla + tema) % l.length].replace(/\{(\w+)\}/g, (x, k) => (datos[k] === undefined ? x : datos[k]));
  const texto = `${EMOJI_FRASE[tema]} ${f}${e.total ? ` · ${e.hechas}/${e.total}` : ''}`;
  if (n.textContent !== texto) n.textContent = texto;
  n.title = texto + '\nTareas de hoy con hora, sin las marcadas como libres';
  n.hidden = false;
}
// ───────────── bolas de dragón, deseos y stickers ─────────────
// Cada 2 tareas hechas, una bola; con 7, tres deseos = tres stickers nuevos. La cuenta va en src/deseos.js.
async function cargarDeseos() {
  let r;
  try { r = await window.cal.deseos(); } catch (_) { return; }
  if (r.lista.some((p) => !urlPeg(p.id))) await cargarAdornos(); // hay stickers recién añadidos a la carpeta
  const antes = E.deseos;
  E.deseos = r;
  pintarTarjeta(antes ? antes.bolas : r.bolas);
  pintarVitrina();
  pintarFrase();
  // Shenron sale una vez por cada tanda de deseos nuevos
  if (r.pendientes && guardado('shenronDeseos', 0) < r.reuniones) { guardar('shenronDeseos', r.reuniones); invocarShenron(r); }
}
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const stickerMio = (n) => { const p = E.deseos && E.deseos.lista.find((x) => x.id === n); return !p || p.mio; };
function invocarShenron(r) {
  const l = (E.adornos.frases.shenron && E.adornos.frases.shenron.length) ? E.adornos.frases.shenron : ['¡Habéis reunido las siete bolas! Pide tu deseo'];
  const capa = el('div', { class: 'shenron', onclick: () => { if (capa.classList.contains('fuera')) return; capa.classList.add('fuera'); setTimeout(() => capa.remove(), 600); abrirVitrina(); } },
    el('div', { class: 'cielo' }),
    urlPeg('shenron') ? el('img', { src: urlPeg('shenron'), alt: 'Shenron' }) : null,
    el('div', { class: 'texto' }, el('strong', {}, azar(l)), el('span', {}, `Tienes ${plural(r.pendientes, 'deseo', 'deseos')}: ${r.pendientes === 1 ? 'elige un sticker nuevo' : 'elige tus stickers nuevos'}`), el('small', {}, 'Clic para elegir')));
  document.body.append(capa);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) for (let k = 0; k < 4; k++) setTimeout(() => confeti(innerWidth / 2, innerHeight / 2, '#f2994a'), 400 + k * 350);
}

// Las bolas de 1 a 7 estrellas según se consiguen (las que faltan, en línea discontinua)
const ESTRELLAS = { 1: [[0, 0]], 2: [[-4, -2], [4, 3]], 3: [[0, -5], [-5, 4], [5, 4]], 4: [[-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5], [4.5, 4.5]], 5: [[0, -6.5], [6.2, -2], [3.8, 5.3], [-3.8, 5.3], [-6.2, -2]], 6: [[0, 0], [0, -7], [6.7, -2.2], [4.1, 5.7], [-4.1, 5.7], [-6.7, -2.2]], 7: [[0, 0], [0, -7.5], [6.5, -3.7], [6.5, 3.7], [0, 7.5], [-6.5, 3.7], [-6.5, -3.7]] };
const estrella = (x, y, r) => `<polygon fill="#d61f1f" points="${Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5; const q = k % 2 ? r * 0.42 : r; return `${(x + q * Math.cos(a)).toFixed(1)},${(y + q * Math.sin(a)).toFixed(1)}`; }).join(' ')}"/>`;
const dibujoBola = (k, nueva) => `<svg class="${nueva ? 'nueva' : ''}" viewBox="-18 -18 36 36" aria-hidden="true"><circle r="17" fill="url(#g-bola)" stroke="#c96a00" stroke-width="1"/>${ESTRELLAS[k].map(([a, b]) => estrella(a, b, k === 1 ? 6.5 : 3.8)).join('')}<ellipse cx="-6" cy="-9" rx="4.5" ry="2.8" fill="white" opacity=".8" transform="rotate(-35 -6 -9)"/></svg>`;
const BOLA_FALTA = '<svg class="falta" viewBox="-18 -18 36 36" aria-hidden="true"><circle r="16"/></svg>';
const DEGRADADO_BOLA = '<svg class="defs" aria-hidden="true"><defs><radialGradient id="g-bola" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#ffe9a0"/><stop offset=".45" stop-color="#ffb52e"/><stop offset="1" stop-color="#ec7d00"/></radialGradient></defs></svg>';
// Fondos de la tarjeta: los GIF de la carpeta fondos/ se turnan cada minuto con un fundido. Un clic pasa al siguiente.
const MINUTOS_FONDO = 1;
let turnoFondo = 0; let relojFondo = null;
async function rotarFondo(mismo) {
  clearTimeout(relojFondo);
  relojFondo = setTimeout(rotarFondo, MINUTOS_FONDO * 60000);
  const turno = ++turnoFondo;
  try {
    const lista = await window.cal.fondos(); // se relee cada vez: los que se añadan a la carpeta entran solos
    const actual = guardado('fondoLateral', '');
    const k = lista.indexOf(actual);
    const nombre = mismo === true && k >= 0 ? actual : lista[(k + 1) % lista.length];
    const caja = $('#deseos .fondos');
    if (!nombre || (nombre === actual && caja.childElementCount)) return;
    const img = el('img', { src: await window.cal.fondo(nombre), alt: '', draggable: 'false' });
    await img.decode();
    if (turno !== turnoFondo) return; // ya se ha pedido otro
    guardar('fondoLateral', nombre);
    const viejos = [...caja.children];
    caja.append(img);
    setTimeout(() => viejos.forEach((v) => v.remove()), 1000);
  } catch (_) {}
}
// Tarjeta del lateral: el fondo, las 7 bolas en fila y el botón de los stickers
function pintarTarjeta(antes) {
  const r = E.deseos; const caja = $('#deseos');
  if (!r || !r.lista.length) { caja.hidden = true; return; }
  caja.hidden = false;
  const firma = JSON.stringify([r.bolas, r.faltanTareas, r.pendientes, r.lista]);
  if (E.firmaTarjeta === firma) return; // sin cambios: no se repite la animación
  E.firmaTarjeta = firma;
  const todos = r.lista.every((p) => p.mio);
  caja.classList.toggle('con-deseo', r.pendientes > 0);
  let bolas = DEGRADADO_BOLA;
  for (let k = 1; k <= 7; k++) bolas += k <= r.bolas ? dibujoBola(k, k > antes) : BOLA_FALTA;
  if (!$('.fondos', caja)) {
    caja.replaceChildren(el('div', { class: 'fondos', title: 'Clic: cambiar el fondo', onclick: rotarFondo }), el('div', { class: 'pie' }));
    rotarFondo(true);
  }
  $('.pie', caja).replaceChildren(
      el('div', { class: 'bolas', role: 'img', title: 'Cada 2 tareas hechas cae una bola. Con 7, tres deseos', 'aria-label': `${r.bolas} de 7 bolas de dragón`, html: bolas }),
      el('p', {}, r.pendientes ? '¡Shenron te espera!' : todos ? '¡Los tienes todos!' : `Otra bola en ${plural(r.faltanTareas, 'tarea', 'tareas')}`),
      el('button', { class: 'abrir-vitrina', onclick: abrirVitrina }, r.pendientes ? `Pedir deseo · te ${r.pendientes === 1 ? 'queda' : 'quedan'} ${r.pendientes}` : `Ver stickers · ${r.lista.filter((p) => p.mio).length}/${r.lista.length}`));
}

// Vitrina: ventana con todos los stickers en grande. Los tuyos a color, los que faltan en gris y los ocultos con «?».
function abrirVitrina() {
  if (!E.deseos || $('#vitrina')) return;
  const l = E.deseos.lista;
  E.sticker = ((E.deseos.pendientes && l.find((p) => !p.mio && !p.secreto && p.coste <= E.deseos.pendientes)) || l.find((p) => p.mio) || l[0]).id;
  const v = el('div', { id: 'vitrina', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Stickers', onclick: (e) => { if (e.target === v) cerrarVitrina(); } }, el('div', { class: 'consola' }));
  document.body.append(v);
  document.addEventListener('keydown', teclaVitrina, true);
  pintarVitrina();
}
function cerrarVitrina() { const v = $('#vitrina'); if (v) v.remove(); document.removeEventListener('keydown', teclaVitrina, true); }
function teclaVitrina(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const salto = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
  if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return; }
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); cerrarVitrina(); return; }
  if (!salto) return;
  e.preventDefault();
  const l = E.deseos.lista; const n = l.findIndex((p) => p.id === E.sticker) + salto;
  if (n >= 0 && n < l.length) { elegirSticker(l[n].id); const b = $('#vitrina .elegido'); b.focus(); b.scrollIntoView({ block: 'nearest' }); }
}
function pintarVitrina() {
  const c = $('#vitrina .consola'); if (!c) return;
  const r = E.deseos;
  c.replaceChildren(
    el('header', {}, el('h2', {}, r.pendientes ? 'Pide tu deseo' : 'Stickers'),
      el('span', {}, r.pendientes ? `Te ${r.pendientes === 1 ? 'queda 1 deseo' : `quedan ${r.pendientes} deseos`}` : `${r.bolas} de 7 bolas para los próximos 3 deseos`),
      el('span', { class: 'cuenta' }, `${r.lista.filter((p) => p.mio).length} de ${r.lista.length}`),
      el('button', { class: 'cerrar', title: 'Cerrar (Esc)', 'aria-label': 'Cerrar', onclick: cerrarVitrina }, '×')),
    el('div', { class: 'escenario' }),
    el('div', { class: 'plantel' }, r.lista.map((p) => el('button', { class: `luchador ${p.mio ? 'mio' : ''} ${p.secreto ? 'secreto' : ''} ${p.coste > 1 ? 'premium' : ''}`, 'data-id': p.id, title: p.secreto ? 'Oculto' : p.nombre, 'aria-label': (p.secreto ? 'Sticker oculto' : p.nombre) + (p.coste > 1 && !p.mio ? `, cuesta ${p.coste} deseos` : ''), onclick: () => elegirSticker(p.id) },
      p.secreto ? '?' : el('img', { src: urlPeg(p.id) || '', alt: '', draggable: 'false' }),
      p.coste > 1 && !p.mio ? el('span', { class: 'coste' }, `${p.coste} deseos`) : null))));
  elegirSticker(E.sticker);
}
function elegirSticker(id) {
  const r = E.deseos; const p = r.lista.find((x) => x.id === id); const esc = $('#vitrina .escenario');
  if (!p || !esc) return;
  E.sticker = id;
  for (const b of document.querySelectorAll('#vitrina .luchador')) b.classList.toggle('elegido', b.dataset.id === id);
  const pj = E.adornos.frases.personajes && E.adornos.frases.personajes[id];
  const texto = p.secreto ? `Se descubre cuando hayas desbloqueado ${p.oculto} stickers` : p.mio ? (pj && pj.frases && pj.frases.length ? `«${azar(pj.frases)}»` : 'Ya es tuyo') 
    : p.coste > 1 && r.pendientes < p.coste ? `Premium: cuesta ${p.coste} deseos${r.pendientes ? ` y te ${r.pendientes === 1 ? 'queda 1' : `quedan ${r.pendientes}`}` : ''}`
      : r.pendientes ? 'Pídeselo a Shenron y podrás usarlo en tu calendario' : 'Reúne las 7 bolas para pedirlo';
  esc.className = `escenario ${p.mio ? 'mio' : ''} ${p.coste > 1 ? 'premium' : ''}`;
  esc.replaceChildren(el('div', { class: 'halo' }),
    p.secreto ? el('div', { class: 'duda' }, '?') : el('img', { src: urlPeg(id) || '', alt: p.nombre, draggable: 'false' }),
    el('strong', {}, p.secreto ? 'Oculto' : p.nombre), el('p', {}, texto),
    r.pendientes >= p.coste && !p.mio && !p.secreto ? el('button', { class: 'pedir', onclick: () => pedirDeseo(p) }, p.coste > 1 ? `Pedir por ${p.coste} deseos` : 'Pedir este deseo') : '');
}
async function pedirDeseo(p) {
  if (E.pidiendo) return; // un doble clic no gasta dos deseos
  E.pidiendo = true;
  try { await window.cal.pedirDeseo(p.id); await cargarDeseos(); } catch (e) { avisar(e.message); return; } finally { E.pidiendo = false; }
  const c = $('#vitrina .escenario'); if (!c) return;
  c.classList.add('destello');
  const q = c.getBoundingClientRect();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) confeti(q.left + q.width / 2, q.top + q.height / 3, '#f2994a');
}

// Súper recordatorio: título, días, color y pegatina. Sin categoría ni hora.
const COLORES_SUPER = ['#eb5757', '#f2994a', '#f2c94c', '#27ae60', '#2d9cdb', '#7c3aed', '#e84393', '#333333'];
function editarDestacado(r, dia) {
  const nuevo = !r;
  const x = r ? Object.assign({}, r) : { titulo: '', inicio: dia, color: COLORES_SUPER[0], pegatina: null };
  const m = $('#modal');
  const cerrar = () => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', tecla, true); };
  const guardarlo = async () => {
    x.titulo = tit.value.trim();
    if (!x.titulo) { tit.focus(); return; }
    x.inicio = di.value || x.inicio;
    try { await window.cal.destacado(nuevo ? 'crear' : 'actualizar', x); cerrar(); await cargar(); } catch (e) { avisar(e.message); }
  };
  const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } if (e.key === 'Enter' && e.target === tit) { e.preventDefault(); guardarlo(); } };
  document.addEventListener('keydown', tecla, true);
  const tit = el('input', { class: 'tit-super', type: 'text', value: x.titulo, placeholder: '¿Qué no se te puede olvidar?' });
  const di = el('input', { type: 'date', value: x.inicio });
  const muestra = el('div', { class: 'barra-ev super muestra' });
  const pintarMuestra = () => { muestra.style.setProperty('--c', x.color); muestra.innerHTML = ''; muestra.append(el('span', { class: 'tt' }, tit.value || 'Súper recordatorio')); const pg = imgPeg(x.pegatina, 'peg-super'); if (pg) muestra.append(pg); };
  tit.addEventListener('input', pintarMuestra);
  const colores = el('div', { class: 'colores' });
  const pintarColores = () => {
    colores.innerHTML = '';
    for (const c of COLORES_SUPER) colores.append(el('span', { style: `--c:${c}`, class: x.color === c ? 'sel' : '', onclick: () => { x.color = c; pintarColores(); pintarMuestra(); } }));
    colores.append(el('label', { class: `color-libre ${COLORES_SUPER.includes(x.color) ? '' : 'sel'}`, title: 'Cualquier color', style: COLORES_SUPER.includes(x.color) ? '' : `--c:${x.color}` },
      el('input', { type: 'color', value: x.color, oninput: (e) => { x.color = e.target.value; pintarMuestra(); }, onchange: () => pintarColores() })));
  };
  const botonPeg = el('button', { class: 'boton-peg' });
  const pintarPeg = () => { botonPeg.innerHTML = ''; botonPeg.append(x.pegatina && urlPeg(x.pegatina) ? el('img', { src: urlPeg(x.pegatina), alt: x.pegatina }) : el('span', { style: 'color:var(--texto-3)' }, '＋ Añadir')); };
  botonPeg.onclick = async () => {
    document.removeEventListener('keydown', tecla, true);
    const guardado = [...m.childNodes];
    const n = await elegirPegatina('Pegatina del súper recordatorio', x.pegatina);
    m.innerHTML = ''; m.append(...guardado); m.hidden = false; m.onclick = fuera;
    document.addEventListener('keydown', tecla, true);
    if (n !== undefined) { x.pegatina = n; pintarPeg(); pintarMuestra(); }
  };
  const fuera = (e) => { if (e.target === m) cerrar(); };
  pintarColores(); pintarPeg(); pintarMuestra();
  m.innerHTML = '';
  m.append(el('div', { class: 'dialogo dialogo-super' },
    el('h3', {}, nuevo ? '⭐ Nuevo súper recordatorio' : '⭐ Súper recordatorio'),
    muestra, tit,
    el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Día'), el('div', { class: 'grupo' }, di)),
    el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Color'), colores),
    el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Pegatina'), botonPeg),
    el('div', { class: 'acciones' },
      nuevo ? null : el('button', { class: 'boton peligro', onclick: async () => { try { await window.cal.destacado('borrar', { id: x.id }); cerrar(); await cargar(); avisar(`Borrado · ${DESHACER} para deshacer`); } catch (e) { avisar(e.message); } } }, 'Borrar'),
      el('button', { class: 'boton', onclick: cerrar }, 'Cancelar'),
      el('button', { class: 'boton primario', onclick: guardarlo }, nuevo ? 'Crear' : 'Guardar'))));
  m.hidden = false;
  m.onclick = fuera;
  setTimeout(() => tit.focus(), 30);
}
function elegirPegatina(titulo, actual) {
  return new Promise((res) => {
    const m = $('#modal');
    const fin = (v) => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', esc, true); res(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fin(undefined); } };
    document.addEventListener('keydown', esc, true);
    const rej = el('div', { class: 'rejilla-peg' });
    for (const [nombre, url] of E.adornos.pegatinas) {
      if (!stickerMio(nombre) && nombre !== actual) continue; // los bloqueados se consiguen con los deseos
      rej.append(el('button', { class: `opc-peg ${nombre === actual ? 'sel' : ''}`, title: nombre, onclick: () => fin(nombre) }, el('img', { src: url, alt: nombre })));
    }
    m.innerHTML = '';
    m.append(el('div', { class: 'dialogo dialogo-peg' }, el('h3', {}, titulo), rej,
      el('button', { class: 'nota-peg enlace', onclick: () => { fin(undefined); abrirVitrina(); } }, 'Desbloquea más con las bolas de dragón'),
      el('div', { class: 'acciones' }, actual ? el('button', { class: 'boton', onclick: () => fin(null) }, 'Quitar pegatina') : null, el('button', { class: 'boton', onclick: () => fin(undefined) }, 'Cancelar'))));
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m) fin(undefined); };
  });
}
async function pegatinaDelDia(d) {
  const n = await elegirPegatina(`Pegatina para el ${F.fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}`, E.pegDia[d]);
  if (n === undefined) return;
  try { await window.cal.pegatinaDia(d, n); await cargar(); } catch (e) { avisar(e.message); }
}
function celebrar(x, y, i) {
  // Sale un personaje de Dragon Ball con una frase suya: el de la pegatina del evento si es uno de ellos; si no, uno al azar de los desbloqueados
  const pj = E.adornos.frases.personajes || {};
  const conPeg = Object.keys(pj).filter((n) => urlPeg(n) && stickerMio(n) && pj[n].frases && pj[n].frases.length);
  const nombres = [...E.adornos.pegatinas.keys()].filter(stickerMio);
  const peg = i.pegatina && pj[i.pegatina] && urlPeg(i.pegatina) ? i.pegatina : conPeg.length ? azar(conPeg) : i.pegatina && urlPeg(i.pegatina) ? i.pegatina : (nombres.length ? azar(nombres) : null);
  const quien = peg && pj[peg];
  const caja = el('div', { class: 'celebracion' }, peg ? el('img', { src: urlPeg(peg), alt: '' }) : null,
    el('div', { class: 'bocadillo' }, quien ? el('small', {}, quien.nombre) : null, quien ? azar(quien.frases) : azar(frases('hecha'))));
  const ancho = 220;
  caja.style.left = Math.max(10, Math.min(innerWidth - ancho - 10, x - ancho / 2)) + 'px';
  caja.style.top = Math.max(10, Math.min(innerHeight - 190, y - 170)) + 'px';
  document.body.append(caja);
  setTimeout(() => caja.classList.add('fuera'), 1900);
  setTimeout(() => caja.remove(), 2400);
}

// Casilla de "hecho": un clic la marca o desmarca (solo esa repetición si se repite)
function casilla(i) {
  const c = el('span', { class: `check ${i.hecho ? 'on' : ''} ${i.hecho && E.recien === i.id ? 'pop' : ''}`, title: i.hecho ? 'Hecha · clic para desmarcar' : 'Marcar como hecha', role: 'checkbox', 'aria-checked': i.hecho ? 'true' : 'false' });
  c.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
  c.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); marcar(i, c); });
  c.addEventListener('dblclick', (e) => e.stopPropagation());
  return c;
}

// ───────────── vista día/semana ─────────────
// Días pintados: los visibles más PAG "páginas" a cada lado, para deslizar sin cortes
const PAG = 3;
function diasPista() {
  const V = nVisibles();
  const dias = [];
  let d = paso(laborable(E.fecha), -PAG * V);
  for (let n = 0; n < (2 * PAG + 1) * V; n++) { dias.push(d); d = paso(d, 1); }
  return dias;
}
const baseDesp = () => ((-100 * PAG) / (2 * PAG + 1)).toFixed(5);
const pista = (dias) => el('div', { class: 'pista', style: `width:${(dias.length / nVisibles()) * 100}%;grid-template-columns:repeat(${dias.length}, 1fr);transform:translateX(calc(${baseDesp()}% + ${E.desp || 0}px))` });
function tramos(i, dia) {
  const ini = F.comoHora(i.inicio); const fin = F.comoHora(i.fin);
  const a = dia + 'T00:00'; const b = F.mas(dia, 1) + 'T00:00';
  if (ini >= b || (fin <= a && !(fin === ini && ini >= a))) return null;
  const s = ini < a ? 0 : F.min(ini);
  const e = fin >= b ? 1440 : Math.max(F.min(fin), s);
  return { s, e };
}
function colocar(lista, anchoCol) {
  // Reparte los solapados. Si un evento empieza más abajo del título y la hora de otro que ya está,
  // va ENCIMA de él (un poco sangrado, como Google Calendar); si caería sobre su título, va al lado, en otra columna.
  lista.sort((x, y) => x.s - y.s || (y.e - y.s) - (x.e - x.s));
  const porLinea = Math.max(8, ((anchoCol || 180) - 34) / 6.6); // letras de título por línea, aprox.
  const cabecera = (g) => { const lineas = Math.min(3, Math.ceil(((g.i && g.i.titulo) || ' ').length / porLinea)); return ((lineas * 15 + 24) / H) * 60; }; // minutos que ocupan título + hora
  // Fin a efectos de solape: el real si dura 15 min o más (uno que acaba a las 9:15 y otro que empieza a las 9:15 van uno
  // debajo del otro); si es más corto, lo que ocupa en pantalla con la altura mínima.
  const finVis = (g) => (g.e - g.s >= 15 ? g.e : Math.max(g.e, g.s + (18 / H) * 60));
  let grupo = []; let finGrupo = -1;
  const cerrar = () => {
    const n = Math.max(...grupo.map((g) => g.col)) + 1;
    for (const g of grupo) {
      g.n = n;
      // Se estira hacia la derecha mientras en esas columnas no haya nada a su hora
      const fin = finVis(g);
      g.span = 1;
      while (g.col + g.span < n && !grupo.some((o) => o.col === g.col + g.span && o.s < fin && finVis(o) > g.s)) g.span++;
    }
    grupo = [];
  };
  for (const t of lista) {
    const e = finVis(t);
    if (grupo.length && t.s >= finGrupo) { cerrar(); finGrupo = -1; }
    const solapan = grupo.filter((g) => finVis(g) > t.s);
    const usadas = new Set(solapan.filter((g) => t.s < g.s + cabecera(g)).map((g) => g.col));
    let c = 0; while (usadas.has(c)) c++;
    const debajo = solapan.filter((g) => g.col === c);
    t.col = c; t.nivel = debajo.length ? Math.max(...debajo.map((g) => g.nivel)) + 1 : 0;
    grupo.push(t); finGrupo = Math.max(finGrupo, e);
  }
  if (grupo.length) cerrar();
  return lista;
}

function vistaDias() {
  const dias = diasPista();
  const cuerpoPrevio = $('#vista .cuerpo');
  const anchoCol = ((cuerpoPrevio ? cuerpoPrevio.clientWidth : innerWidth - 248) - 56) / nVisibles();
  const h = hoy();
  const inst = visibles();
  // cabecera
  const pCab = pista(dias);
  const cab = el('div', { class: 'cab-dias' }, el('div', { class: 'zona' }), el('div', { class: 'vp' }, pCab));
  for (const d of dias) {
    pCab.append(el('div', { class: `cab-dia ${d === h ? 'hoy' : ''} ${F.dow(d) > 4 ? 'finde' : ''}`, onclick: () => { E.fecha = d; E.vista = 'dia'; guardar('vista', 'dia'); cargar(); } },
      el('span', { class: 'num' }, Number(d.slice(8))), el('span', { class: 'nom' }, F.fmt(d, { weekday: 'short' }).replace('.', '')),
      imgPeg(E.pegDia[d], 'peg-dia'),
      el('button', { class: 'mas-peg', title: 'Pegatina para este día', onclick: (ev) => { ev.stopPropagation(); pegatinaDelDia(d); } }, E.pegDia[d] ? '✎' : '＋')));
  }
  // día completo
  const pTd = pista(dias);
  const td = el('div', { class: 'todo-dia' }, el('div', { class: 'zona' }, 'todo el día'), el('div', { class: 'vp' }, pTd));
  dias.forEach((d) => pTd.append(el('div', { class: 'celda', 'data-dia': d, ondblclick: () => editarDestacado((E.dest || []).find((r) => r.inicio <= d && r.fin >= d) || null, d), onclick: (ev) => { if (ev.target.classList.contains('celda')) cerrarPanel(); } })));
  const barras = el('div', { class: 'barras' });
  const largos = inst.filter((i) => i.diaCompleto || F.entre(i.inicio, i.fin) >= 1440);
  const carriles = [];
  const primero = dias[0]; const ultimo = F.mas(dias[dias.length - 1], 1);
  const idx = (d) => { let k = dias.findIndex((x) => x >= d); return k < 0 ? dias.length : k; };
  const filas = [];
  // Súper recordatorios: uno por día, llenan la casilla del día en esta fila
  const HS = 36; let haySuper = false; const supers = [];
  for (const r of E.dest || []) {
    for (let a = idx(r.inicio); a < dias.length && dias[a] <= r.fin; a++) {
      haySuper = true;
      const ancho = 100 / dias.length;
      const sb = el('div', { class: 'barra-ev super', style: `--c:${r.color};left:calc(${a * ancho}% + 1px);width:calc(${ancho}% - 1px);top:-2px;height:${HS}px`,
        title: `${r.titulo}\nClic para editar`, onclick: (ev) => { ev.stopPropagation(); editarDestacado(r); } },
      el('span', { class: 'tt' }, r.titulo), imgPeg(r.pegatina, 'peg-super'));
      barras.append(sb); supers.push([sb, a]);
    }
  }
  const altoS = haySuper ? HS : 0;
  for (const i of largos.sort((x, y) => (x.inicio < y.inicio ? -1 : 1))) {
    const ini = i.inicio.slice(0, 10); let fin = i.diaCompleto ? i.fin.slice(0, 10) : F.mas(i.fin.slice(0, 10), i.fin.slice(11) === '00:00' ? 0 : 1);
    if (fin <= primero || ini >= ultimo) continue;
    const a = idx(ini < primero ? primero : ini); const b = idx(fin > ultimo ? ultimo : fin);
    if (b <= a) continue;
    let carril = 0; while ((carriles[carril] || []).some(([x, y]) => a < y && b > x)) carril++;
    (carriles[carril] = carriles[carril] || []).push([a, b]);
    filas.push({ i, a, b, carril });
  }
  const MAXC = 5;
  for (const f of filas) {
    if (f.carril >= MAXC && !E.todoDiaAbierto) continue;
    const ancho = 100 / dias.length;
    barras.append(el('div', {
      class: `barra-ev ${f.i.libre ? 'libre' : ''} ${f.i.hecho ? 'hecho' : ''} ${E.sel === f.i.id ? 'sel' : ''}`, 'data-id': f.i.id,
      style: `--c:${colorDe(f.i)};left:calc(${f.a * ancho}% + 2px);width:calc(${(f.b - f.a) * ancho}% - 5px);top:${altoS + f.carril * 24}px`,
      title: f.i.titulo, onmousedown: (ev) => arrastrarBarra(ev, f.i, dias),
    }, casilla(f.i), el('span', { class: 'tt' }, f.i.titulo)));
  }
  const nCarriles = Math.min(carriles.length, E.todoDiaAbierto ? 99 : MAXC);
  if (carriles.length > MAXC) barras.append(el('div', { class: 'mas-todo-dia', style: `top:${altoS + nCarriles * 24}px;left:${(PAG * nVisibles() * 100) / dias.length}%`, onclick: () => { E.todoDiaAbierto = !E.todoDiaAbierto; pintar(); } }, E.todoDiaAbierto ? 'ver menos' : `+${carriles.length - MAXC} filas más`));
  td.style.height = `${altoS + (nCarriles || !altoS ? Math.max(1, nCarriles + (carriles.length > MAXC ? 1 : 0)) * 24 + 6 : 0)}px`;
  // Si ese día no tiene otros eventos de día completo, el súper recordatorio llena la casilla hasta abajo
  const altoFila = parseInt(td.style.height, 10);
  for (const [sb, a] of supers) {
    if (filas.some((f) => a >= f.a && a < f.b && (f.carril < MAXC || E.todoDiaAbierto))) continue;
    sb.style.height = `${altoFila - 1}px`; sb.style.lineHeight = `${altoFila - 1}px`;
    const im = sb.querySelector('.peg-super'); if (im) { const t = Math.min(altoFila - 10, 60); im.style.width = im.style.height = `${t}px`; }
  }
  pTd.append(barras);

  // cuerpo
  const cuerpo = el('div', { class: 'cuerpo' });
  const rej = el('div', { class: 'rejilla', style: `height:${24 * H}px` });
  const pCols = pista(dias);
  const horas = el('div', { class: 'horas' });
  for (let k = 0; k < 24; k++) horas.append(el('div', {}, k ? el('span', {}, `${String(k).padStart(2, '0')}:00`) : ''));
  rej.append(horas, el('div', { class: 'vp' }, pCols));
  const ahoraS = ahora();
  for (const d of dias) {
    const dow = F.dow(d);
    const col = el('div', { class: `col ${dow > 4 ? 'finde' : ''}`, 'data-dia': d });
    const jor = E.ajustes.jornada && E.ajustes.jornada[dow]; // [hora de entrada, hora de salida]; si no hay, no se sombrea nada
    if (jor) {
      const finJ = jor[1] * 60;
      col.append(el('div', { class: 'fuera', style: `top:0;height:${jor[0] * H}px` }), el('div', { class: 'fuera', style: `top:${(finJ / 60) * H}px;bottom:0` }));
    }
    const lista = [];
    for (const i of inst) {
      if (i.diaCompleto || F.entre(i.inicio, i.fin) >= 1440) continue;
      const t = tramos(i, d);
      if (t) lista.push(Object.assign(t, { i }));
    }
    for (const t of colocar(lista, anchoCol)) col.append(bloque(t, d));
    if (d === ahoraS.slice(0, 10)) {
      const y = (F.min(ahoraS) / 60) * H;
      col.append(el('div', { class: 'linea-ahora', style: `top:${y}px` }));
    }
    col.addEventListener('mousedown', (ev) => { if (ev.target === col || ev.target.classList.contains('fuera')) crearArrastrando(ev, col, d); });
    pCols.append(col);
  }
  cuerpo.append(rej);
  return [cab, td, cuerpo];
}

function bloque(t, dia) {
  const i = t.i;
  const top = (t.s / 60) * H;
  const alto = Math.max(((t.e - t.s) / 60) * H - 1, 17);
  const ancho = 100 / t.n;
  const corto = alto < 34;
  const sangria = (t.nivel || 0) * 14; // apilado encima de otro: se corre un poco a la derecha
  const hIni = i.inicio.slice(11, 16); const hFin = i.fin.slice(11, 16);
  const e = el('div', {
    class: `ev ${i.libre ? 'libre' : ''} ${i.hecho ? 'hecho' : ''} ${corto ? 'corto' : ''} ${E.sel === i.id ? 'sel' : ''} ${t.nivel ? 'encima' : ''}`,
    'data-id': i.id,
    style: `--c:${colorDe(i)};top:${top}px;height:${alto}px;left:calc(${t.col * ancho}% + ${1 + sangria}px);width:calc(${ancho * (t.span || 1)}% - ${(t.col + (t.span || 1) === t.n ? 6 : 2) + sangria}px)${t.nivel ? `;z-index:${2 + t.nivel}` : ''};--peg:${corto ? 22 : Math.max(30, Math.min(46, Math.round(alto - 14)))}px`,
    title: `${i.titulo}\n${hIni}–${hFin}${i.recurrente ? ' · se repite' : ''}`,
  },
  corto ? el('div', { class: 'fila-t' }, casilla(i), el('div', { class: 't' }, el('span', { class: 'tt' }, i.titulo), el('span', { class: 'h', style: 'font-weight:400' }, `  ${hIni}`)))
    : [el('div', { class: 'fila-t' }, casilla(i), el('div', { class: 't' }, imgPeg(i.pegatina, 'peg-ev flota'), el('span', { class: 'tt' }, i.titulo))), el('div', { class: 'h' }, `${hIni} – ${hFin}${i.recurrente ? '  ↻' : ''}`)],
  el('div', { class: 'tirador' }), corto ? imgPeg(i.pegatina, 'peg-ev corta') : null);
  e.addEventListener('mousedown', (ev) => arrastrarEvento(ev, e, i, dia));
  e.addEventListener('dblclick', () => { seleccionar(i.id); setTimeout(() => { const t2 = $('#panel .titulo-ev'); if (t2) { t2.focus(); t2.select(); } }, 30); });
  return e;
}

// ───────────── arrastres ─────────────
// ⌥ (Opción) al arrastrar = duplicar: el original se queda y se crea una copia suelta (sin repetición, sin hecho) donde se suelte.
async function duplicar(i, inicio, fin) {
  const copia = { titulo: i.titulo, categoria: i.categoria, descripcion: i.descripcion, ubicacion: i.ubicacion, colorId: i.colorId,
    libre: i.libre, avisos: i.avisos, pegatina: i.pegatina, diaCompleto: i.diaCompleto, inicio, fin, hecho: false };
  try { await window.cal.crear(copia); avisar('Duplicado'); await cargar(); } catch (e) { avisar('No se pudo duplicar: ' + e.message); pintar(); }
}
// Deja una copia visual del evento en su sitio mientras se arrastra con ⌥.
function marcaCopia(nodo) {
  let fijo = null;
  return (copiar) => {
    document.body.classList.toggle('copiando', copiar);
    if (copiar && !fijo) { fijo = nodo.cloneNode(true); fijo.classList.remove('arrastrando'); fijo.style.pointerEvents = 'none'; nodo.parentElement.insertBefore(fijo, nodo); }
    if (fijo) fijo.style.display = copiar ? '' : 'none';
    if (copiar === null) { if (fijo) fijo.remove(); document.body.classList.remove('copiando'); }
  };
}
const ajustar = (m) => Math.round(m / PASO) * PASO;
function minutoEn(col, y) { const r = col.getBoundingClientRect(); return Math.max(0, Math.min(1440, ajustar(((y - r.top) / H) * 60))); }
function colEn(x) { return [...document.querySelectorAll('.col')].find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; }); }

function crearArrastrando(ev, col, dia) {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const m0 = Math.min(minutoEn(col, ev.clientY), 1440 - PASO);
  let m1 = m0 + PASO;
  const f = el('div', { class: 'fantasma' });
  // Un clic no crea nada (solo cierra el panel si está abierto); para crear: doble clic (30 min) o arrastrar marcando las horas.
  const doble = ev.detail >= 2;
  if (!doble) f.style.display = 'none';
  col.append(f);
  const mover = (e) => {
    const m = minutoEn(col, e.clientY);
    m1 = Math.max(m, m0 + PASO);
    const a = Math.min(m0, m); const b = m >= m0 ? m1 : m0 + PASO;
    f.style.top = (a / 60) * H + 'px'; f.style.height = ((b - a) / 60) * H + 'px';
    f.textContent = `${F.hm(a)} – ${F.hm(b)}`;
    f._a = a; f._b = b;
  };
  f._a = m0; f._b = m0 + 60; mover({ clientY: ev.clientY });
  if (doble) { f.style.height = (30 / 60) * H + 'px'; f.textContent = `${F.hm(m0)} – ${F.hm(Math.min(m0 + 30, 1440))}`; }
  let movido = false;
  const mm = (e) => { movido = true; f.style.display = ''; mover(e); };
  const up = () => {
    document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', up);
    f.remove();
    const a = f._a; const b = movido ? f._b : Math.min(f._a + 30, 1440);
    if (!movido && !doble) { if (E.borrador || E.sel) cerrarPanel(); return; }
    if (E.borrador || E.sel) cerrarPanel();
    nuevoBorrador(dia, [a, b], false);
  };
  document.addEventListener('mousemove', mm); document.addEventListener('mouseup', up);
}

function arrastrarEvento(ev, nodo, i, dia) {
  if (ev.button !== 0) return;
  ev.stopPropagation(); ev.preventDefault();
  const redimensionar = ev.target.classList.contains('tirador');
  const x0 = ev.clientX; const y0 = ev.clientY;
  const dur = F.entre(i.inicio, i.fin);
  const colOrigen = nodo.parentElement;
  const mOff = minutoEn(colOrigen, y0) - F.min(F.comoHora(i.inicio.slice(0, 10) === dia ? i.inicio : dia + 'T00:00'));
  let activo = false; let nuevoIni = i.inicio; let nuevoFin = i.fin;
  let copiar = !redimensionar && ev.altKey; let copia = null;
  const mm = (e) => {
    if (!activo && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 4) return;
    if (!activo && !redimensionar) copia = marcaCopia(nodo);
    activo = true; nodo.classList.add('arrastrando');
    if (copia) { copiar = e.altKey; copia(copiar); }
    if (redimensionar) {
      const m = Math.max(minutoEn(colOrigen, e.clientY), F.min(F.comoHora(i.inicio)) + PASO);
      nuevoFin = (i.inicio.slice(0, 10) === dia ? dia : dia) + 'T' + F.hm(Math.min(m, 1439 + 1) === 1440 ? 1439 : m);
      if (m === 1440) nuevoFin = F.mas(dia, 1) + 'T00:00';
      const s = i.inicio.slice(0, 10) === dia ? F.min(i.inicio) : 0;
      nodo.style.height = Math.max(((m - s) / 60) * H - 1, 17) + 'px';
      const hh = nodo.querySelector('.h'); if (hh) hh.textContent = `${i.inicio.slice(11)} – ${F.hm(m % 1440)}`;
    } else {
      const col = colEn(e.clientX) || colOrigen;
      if (col !== nodo.parentElement) col.append(nodo);
      let m = minutoEn(col, e.clientY) - mOff; m = Math.max(0, Math.min(1440 - PASO, ajustar(m)));
      nuevoIni = col.dataset.dia + 'T' + F.hm(m);
      nuevoFin = F.masMin(nuevoIni, dur);
      nodo.style.top = (m / 60) * H + 'px'; nodo.style.left = '1px'; nodo.style.width = 'calc(100% - 6px)';
      const hh = nodo.querySelector('.h'); if (hh) hh.textContent = `${nuevoIni.slice(11)} – ${nuevoFin.slice(11)}`;
    }
  };
  const up = async () => {
    document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', up);
    if (copia) copia(null);
    if (!activo) { seleccionar(i.id); return; }
    if (copiar) { if (nuevoIni === i.inicio) { pintar(); return; } await duplicar(i, nuevoIni, nuevoFin); return; }
    const c = redimensionar ? { fin: nuevoFin } : { inicio: nuevoIni, fin: nuevoFin };
    if ((c.inicio || i.inicio) === i.inicio && c.fin === i.fin) { pintar(); return; }
    await guardarCambios(i, c, true);
  };
  document.addEventListener('mousemove', mm); document.addEventListener('mouseup', up);
}

function arrastrarBarra(ev, i, dias) {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const nodo = ev.currentTarget;
  const celdas = [...document.querySelectorAll('.todo-dia .celda')];
  const diaEn = (x) => { const c = celdas.find((k) => { const r = k.getBoundingClientRect(); return x >= r.left && x < r.right; }); return c ? c.dataset.dia : null; };
  const d0 = diaEn(ev.clientX);
  let activo = false; let desp = 0; const x0 = ev.clientX;
  const ancho = celdas[0].getBoundingClientRect().width;
  const left0 = nodo.offsetLeft;
  let copiar = ev.altKey; let copia = null;
  const mm = (e) => {
    if (!activo && Math.abs(e.clientX - x0) < 4) return;
    if (!activo) copia = marcaCopia(nodo);
    activo = true; nodo.classList.add('arrastrando');
    copiar = e.altKey; copia(copiar);
    const d = diaEn(e.clientX); if (!d || !d0) return;
    desp = Math.round((F.aD(d) - F.aD(d0)) / 864e5);
    nodo.style.left = (left0 + desp * ancho) + 'px';
  };
  const up = async () => {
    document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', up);
    if (copia) copia(null);
    if (!activo) { seleccionar(i.id); return; }
    if (!desp) { pintar(); return; }
    const c = i.diaCompleto ? { inicio: F.mas(i.inicio, desp), fin: F.mas(i.fin, desp) } : { inicio: F.masMin(i.inicio, desp * 1440), fin: F.masMin(i.fin, desp * 1440) };
    if (copiar) { await duplicar(i, c.inicio, c.fin); return; }
    await guardarCambios(i, c, true);
  };
  document.addEventListener('mousemove', mm); document.addEventListener('mouseup', up);
}

// ───────────── vista mes ─────────────
function vistaMes() {
  const mes = E.fecha.slice(0, 7);
  const l = F.lunes(mes + '-01');
  const h = hoy();
  const nCol = E.verFindes ? 7 : 5;
  const semanas = F.mas(l, 35).slice(0, 7) === mes ? 6 : 5;
  const inst = visibles();
  const cont = el('div', { class: 'mes', style: `--cols:${nCol}` });
  const cab = el('div', { class: 'mes-cab' });
  for (let k = 0; k < nCol; k++) cab.append(el('div', {}, F.fmt(F.mas(l, k), { weekday: 'short' }).replace('.', '')));
  const rej = el('div', { class: 'mes-rejilla', style: `grid-template-rows:repeat(${semanas}, 1fr)` });
  for (let s = 0; s < semanas; s++) {
    for (let k = 0; k < nCol; k++) {
      const d = F.mas(l, s * 7 + k);
      const delDia = inst.filter((i) => { const t = tramos(i, d); if (!t) return false; if (!i.diaCompleto && i.fin.slice(0, 10) === d && i.fin.slice(11) === '00:00' && i.inicio.slice(0, 10) !== d) return false; return true; })
        .sort((a, b) => (b.diaCompleto - a.diaCompleto) || (a.inicio < b.inicio ? -1 : 1));
      const celda = el('div', { class: `mes-dia ${d.slice(0, 7) !== mes ? 'otro' : ''} ${d === h ? 'hoy' : ''}`, 'data-dia': d,
        ondblclick: (ev) => { if (ev.target === celda) nuevoBorrador(d, [9 * 60, 9 * 60 + 30], false); },
        onclick: (ev) => { if (ev.target === celda) cerrarPanel(); },
        ondragover: (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = ev.altKey ? 'copy' : 'move'; celda.classList.add('sobre'); },
        ondragleave: () => celda.classList.remove('sobre'),
        ondrop: async (ev) => {
          ev.preventDefault(); celda.classList.remove('sobre');
          const id = ev.dataTransfer.getData('text/plain'); const i = E.inst.find((x) => x.id === id); if (!i) return;
          const desp = Math.round((F.aD(d) - F.aD(i.inicio.slice(0, 10))) / 864e5); if (!desp) return;
          const c = i.diaCompleto ? { inicio: F.mas(i.inicio, desp), fin: F.mas(i.fin, desp) } : { inicio: F.masMin(i.inicio, desp * 1440), fin: F.masMin(i.fin, desp * 1440) };
          if (ev.altKey) { await duplicar(i, c.inicio, c.fin); return; }
          await guardarCambios(i, c, true);
        } },
      imgPeg(E.pegDia[d], 'peg-mes'),
      el('div', { class: 'mes-num', onclick: () => { E.fecha = d; E.vista = 'dia'; guardar('vista', 'dia'); cargar(); } }, d.slice(8) === '01' ? F.fmt(d, { day: 'numeric', month: 'short' }) : Number(d.slice(8))));
      rej.append(celda);
      celda._eventos = delDia;
    }
  }
  cont.append(cab, rej);
  // Rellenar después de medir cuánto cabe
  requestAnimationFrame(() => {
    for (const celda of rej.children) {
      const sup = (E.dest || []).filter((r) => r.inicio <= celda.dataset.dia && r.fin >= celda.dataset.dia);
      for (const r of sup) celda.append(el('div', { class: 'mes-ev super', style: `--c:${r.color}`, title: r.titulo, onclick: () => editarDestacado(r) }, el('span', { class: 'tt' }, r.titulo)));
      const cabe = Math.max(1, Math.floor((celda.clientHeight - 32) / 19) - sup.length);
      const lista = celda._eventos;
      const mostrar = lista.length > cabe ? lista.slice(0, cabe - 1) : lista;
      for (const i of mostrar) {
        celda.append(el('div', {
          class: `mes-ev ${i.diaCompleto ? 'dc' : ''} ${i.hecho ? 'hecho' : ''} ${E.sel === i.id ? 'sel' : ''}`, style: `--c:${colorDe(i)}`, draggable: 'true', title: i.titulo,
          onclick: () => seleccionar(i.id), ondragstart: (ev) => { ev.dataTransfer.setData('text/plain', i.id); ev.dataTransfer.effectAllowed = 'copyMove'; },
        }, casilla(i), i.diaCompleto ? '' : el('span', { class: 'hh' }, i.inicio.slice(11)), el('span', { class: 'tt' }, i.titulo)));
      }
      if (lista.length > mostrar.length) celda.append(el('div', { class: 'mes-mas', onclick: () => { E.fecha = celda.dataset.dia; E.vista = 'dia'; guardar('vista', 'dia'); cargar(); } }, `${lista.length - mostrar.length} más`));
    }
  });
  return cont;
}

// ───────────── panel de evento ─────────────
async function seleccionar(id) {
  E.borrador = null;
  E.sel = id;
  document.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel'));
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach((n) => n.classList.add('sel'));
  await pintarPanel();
}
function cerrarPanel() {
  E.sel = null; E.borrador = null;
  pintarFantasma();
  document.querySelectorAll('.sel').forEach((n) => n.classList.remove('sel'));
  $('#panel').hidden = true;
}
function nuevoBorrador(dia, rango, diaCompleto) {
  E.sel = null;
  let cat = guardado('ultimaCategoria', 'desarrollo');
  if (!E.categorias.some((c) => c.id === cat)) cat = (E.categorias[0] || {}).id;
  E.borrador = diaCompleto
    ? { titulo: '', categoria: cat, diaCompleto: true, inicio: dia, fin: F.mas(dia, 1), libre: true, colorId: null, avisos: null, descripcion: '', recurrencia: null }
    : { titulo: '', categoria: cat, diaCompleto: false, inicio: `${dia}T${F.hm(rango[0])}`, fin: rango[1] >= 1440 ? F.mas(dia, 1) + 'T00:00' : `${dia}T${F.hm(rango[1])}`, libre: false, colorId: null, avisos: null, descripcion: '', recurrencia: null };
  pintarFantasma();
  pintarPanel().then(() => { const t = $('#panel .titulo-ev'); if (t) t.focus(); });
}

const OPC_REPETIR = (inicio) => {
  const dow = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][F.aD(inicio.slice(0, 10)).getUTCDay()];
  const nomDia = F.fmt(inicio.slice(0, 10), { weekday: 'long' });
  const dm = Number(inicio.slice(8, 10));
  return [
    ['', 'No se repite'],
    ['RRULE:FREQ=DAILY', 'Cada día'],
    ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 'Días laborables (L–V)'],
    [`RRULE:FREQ=WEEKLY;BYDAY=${dow}`, `Cada semana, el ${nomDia}`],
    ['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=' + dow, `Cada 2 semanas, el ${nomDia}`],
    [`RRULE:FREQ=MONTHLY;BYMONTHDAY=${dm}`, `Cada mes, el día ${dm}`],
    ['RRULE:FREQ=YEARLY', `Cada año, el ${F.fmt(inicio.slice(0, 10), { day: 'numeric', month: 'long' })}`],
  ];
};
function describirRegla(r) {
  if (!r) return 'No se repite';
  const s = r.join(' ');
  const m = {
    DAILY: 'Cada día', WEEKLY: 'Cada semana', MONTHLY: 'Cada mes', YEARLY: 'Cada año',
  };
  const f = (s.match(/FREQ=(\w+)/) || [])[1];
  const iv = (s.match(/INTERVAL=(\d+)/) || [])[1];
  const by = (s.match(/BYDAY=([\w,]+)/) || [])[1];
  const md = (s.match(/BYMONTHDAY=(\d+)/) || [])[1];
  const u = (s.match(/UNTIL=(\d{8})/) || [])[1];
  const D2 = { MO: 'L', TU: 'M', WE: 'X', TH: 'J', FR: 'V', SA: 'S', SU: 'D' };
  let t = m[f] || s;
  if (iv && iv !== '1') t = `Cada ${iv} ${{ DAILY: 'días', WEEKLY: 'semanas', MONTHLY: 'meses', YEARLY: 'años' }[f]}`;
  if (by) t += ' · ' + by.split(',').map((x) => x.replace(/^(-?\d)(\w\w)$/, (q, n, d) => `${n}º ${D2[d]}`).replace(/^\w\w$/, (d) => D2[d])).join(',');
  if (md) t += ` · día ${md}`;
  if (u) t += ` · hasta ${u.slice(6, 8)}/${u.slice(4, 6)}/${u.slice(0, 4)}`;
  return t;
}
const OPC_AVISO = [['', 'Por defecto (30 min antes)'], ['none', 'Sin aviso'], ['0', 'Al empezar'], ['5', '5 min antes'], ['10', '10 min antes'], ['15', '15 min antes'], ['30', '30 min antes'], ['60', '1 hora antes'], ['120', '2 horas antes'], ['1440', '1 día antes']];

function limpiarHTML(html) {
  const txt = String(html || '');
  if (!/<[a-z][\s\S]*>/i.test(txt)) return txt.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank">$1</a>').replace(/\n/g, '<br>');
  const doc = new DOMParser().parseFromString(txt, 'text/html');
  const OK = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'UL', 'OL', 'LI', 'DIV', 'SPAN']);
  const recorrer = (n) => {
    for (const h of [...n.childNodes]) {
      if (h.nodeType === 1) {
        if (!OK.has(h.tagName)) { h.replaceWith(...h.childNodes); recorrer(n); return; }
        for (const a of [...h.attributes]) if (!(h.tagName === 'A' && a.name === 'href')) h.removeAttribute(a.name);
        if (h.tagName === 'A') { if (!/^https?:/i.test(h.getAttribute('href') || '')) h.removeAttribute('href'); h.setAttribute('target', '_blank'); }
        recorrer(h);
      } else if (h.nodeType !== 3) h.remove();
    }
  };
  recorrer(doc.body);
  return doc.body.innerHTML;
}

async function pintarPanel() {
  const p = $('#panel');
  let i;
  const nuevo = !!E.borrador;
  if (nuevo) i = E.borrador;
  else if (E.sel) {
    try { i = await window.cal.evento(E.sel); } catch (e) { cerrarPanel(); return; }
  } else { p.hidden = true; return; }
  p.hidden = false;
  p.innerHTML = '';
  const c = categoria(i.categoria);
  const color = i.colorId && E.colores[i.colorId] ? E.colores[i.colorId].color : c.color;
  const cambiar = async (cambios) => {
    if (nuevo) { Object.assign(E.borrador, cambios); if (cambios.categoria) guardar('ultimaCategoria', cambios.categoria); pintarFantasma(); pintarPanel(); return; }
    await guardarCambios(i, cambios, false);
  };

  p.append(el('button', { class: 'cerrar', title: 'Cerrar (Esc)', onclick: cerrarPanel }, '×'));
  const titulo = el('textarea', { class: 'titulo-ev', rows: 1, placeholder: nuevo ? 'Nuevo evento' : 'Sin título' });
  titulo.value = i.titulo;
  const autoalto = () => { titulo.style.height = 'auto'; titulo.style.height = titulo.scrollHeight + 'px'; };
  titulo.addEventListener('input', () => { autoalto(); if (nuevo && E.borrador) { E.borrador.titulo = titulo.value; document.querySelectorAll('.fantasma.borrador .ft').forEach((n) => { n.textContent = titulo.value.trim() || 'Nuevo evento'; }); } });
  titulo.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (nuevo) { E.borrador.titulo = titulo.value; await crearBorrador(); } else titulo.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (nuevo) cerrarPanel(); else { titulo.value = i.titulo; titulo.blur(); } }
  });
  titulo.addEventListener('change', () => { if (nuevo) E.borrador.titulo = titulo.value; else if (titulo.value.trim() && titulo.value !== i.titulo) cambiar({ titulo: titulo.value.trim() }); });
  if (nuevo) p.append(titulo);
  else {
    const cb = casilla(i); cb.classList.add('grande'); cb.style.setProperty('--c', color);
    p.append(el('div', { class: `cab-panel ${i.hecho ? 'hecho' : ''}` }, cb, titulo));
    p.append(el('div', { class: 'estado-hecho' }, i.hecho ? 'Hecha · clic en el círculo (o H) para desmarcar' : 'Pendiente · clic en el círculo (o H) para marcarla como hecha'));
  }
  setTimeout(autoalto, 0);

  // categoría
  const sc = el('select', { onchange: (e) => cambiar({ categoria: e.target.value }) }, E.categorias.map((k) => el('option', { value: k.id, selected: k.id === i.categoria }, k.nombre)));
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Categoría'), el('span', { class: 'punto', style: `--c:${c.color}` }), sc));

  // fechas
  const dc = el('input', { type: 'checkbox', checked: i.diaCompleto, onchange: (e) => {
    if (e.target.checked) cambiar({ diaCompleto: true, inicio: i.inicio.slice(0, 10), fin: F.mas(i.inicio.slice(0, 10), 1), libre: true });
    else cambiar({ diaCompleto: false, inicio: i.inicio.slice(0, 10) + 'T09:00', fin: i.inicio.slice(0, 10) + 'T10:00', libre: false });
  } });
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Todo el día'), dc));
  if (i.diaCompleto) {
    const ultimo = F.mas(i.fin, -1);
    const di = el('input', { type: 'date', value: i.inicio, onchange: (e) => { const dur = Math.round((F.aD(i.fin) - F.aD(i.inicio)) / 864e5); cambiar({ inicio: e.target.value, fin: F.mas(e.target.value, dur) }); } });
    const df = el('input', { type: 'date', value: ultimo, onchange: (e) => { if (e.target.value >= i.inicio) cambiar({ fin: F.mas(e.target.value, 1) }); } });
    p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Fecha'), el('div', { class: 'grupo' }, di, '→', df)));
  } else {
    const dur = F.entre(i.inicio, i.fin);
    const di = el('input', { type: 'date', value: i.inicio.slice(0, 10) });
    const hi = el('input', { type: 'time', value: i.inicio.slice(11), step: 300 });
    const df = el('input', { type: 'date', value: i.fin.slice(0, 10) });
    const hf = el('input', { type: 'time', value: i.fin.slice(11), step: 300 });
    const alIni = () => { if (!di.value || !hi.value) return; const ini = `${di.value}T${hi.value}`; cambiar({ inicio: ini, fin: F.masMin(ini, dur) }); };
    const alFin = () => { if (!df.value || !hf.value) return; const fin = `${df.value}T${hf.value}`; if (fin > i.inicio) cambiar({ fin }); };
    di.onchange = alIni; hi.onchange = alIni; df.onchange = alFin; hf.onchange = alFin;
    p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Empieza'), el('div', { class: 'grupo' }, di, hi)));
    p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Termina'), el('div', { class: 'grupo' }, df, hf, el('span', { style: 'color:var(--texto-3);font-size:11px;margin-left:4px' }, dur < 60 ? `${dur} min` : `${Math.floor(dur / 60)} h${dur % 60 ? ' ' + (dur % 60) + ' min' : ''}`))));
  }

  // repetición
  const regla = i.recurrencia ? i.recurrencia.filter((l) => /^RRULE/.test(l)).join('') : '';
  const opciones = OPC_REPETIR(i.inicioSerie || i.inicio);
  const conocida = opciones.some(([v]) => v === regla);
  const sr = el('select', { onchange: async (e) => {
    const v = e.target.value;
    if (v === '__actual') return;
    const rec = v ? [v] : null;
    if (nuevo) { E.borrador.recurrencia = rec; return; }
    if (!i.recurrente) return guardarCambios(i, { recurrencia: rec }, false);
    const alc = await preguntarAlcance('¿A qué repeticiones se aplica?', false);
    if (!alc) { pintarPanel(); return; }
    await guardarCambios(i, { recurrencia: rec }, false, alc);
  } }, conocida ? null : el('option', { value: '__actual', selected: true }, describirRegla(i.recurrencia)), opciones.map(([v, t]) => el('option', { value: v, selected: conocida && v === regla }, t)));
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Repetir'), sr));

  // color
  const colores = el('div', { class: 'colores' },
    el('span', { style: `--c:${c.color}`, class: !i.colorId ? 'sel' : '', title: `Color de la categoría (${c.nombre})`, onclick: () => cambiar({ colorId: null }) }),
    Object.entries(E.colores).map(([k, v]) => el('span', { style: `--c:${v.color}`, class: i.colorId === k ? 'sel' : '', title: v.nombre, onclick: () => cambiar({ colorId: k }) })));
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Color'), colores));
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Pegatina'),
    el('button', { class: 'boton-peg', onclick: async () => { const n = await elegirPegatina('Pegatina para el evento', i.pegatina); if (n !== undefined) cambiar({ pegatina: n }); } },
      i.pegatina && urlPeg(i.pegatina) ? el('img', { src: urlPeg(i.pegatina), alt: i.pegatina }) : el('span', { style: 'color:var(--texto-3)' }, '＋ Añadir'))));

  // disponibilidad y avisos
  p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Mostrar como'),
    el('select', { onchange: (e) => cambiar({ libre: e.target.value === 'libre' }) }, el('option', { value: 'ocupado', selected: !i.libre }, 'Ocupado'), el('option', { value: 'libre', selected: i.libre }, 'Libre'))));
  if (!i.diaCompleto) {
    const actual = i.avisos === null || i.avisos === undefined ? '' : i.avisos.length === 0 ? 'none' : i.avisos.length === 1 ? String(i.avisos[0]) : 'varios';
    const fmtMin = (m) => (m % 1440 === 0 ? `${m / 1440} d` : m % 60 === 0 ? `${m / 60} h` : `${m} min`);
    const sa = el('select', { onchange: (e) => { const v = e.target.value; if (v === 'varios') return; cambiar({ avisos: v === '' ? null : v === 'none' ? [] : [Number(v)] }); } },
      actual === 'varios' || (actual && !OPC_AVISO.some(([v]) => v === actual)) ? el('option', { value: 'varios', selected: true }, i.avisos.map(fmtMin).join(', ') + ' antes') : null,
      OPC_AVISO.map(([v, t]) => el('option', { value: v, selected: v === actual }, t)));
    p.append(el('div', { class: 'fila' }, el('span', { class: 'et' }, 'Aviso'), sa));
  }

  p.append(el('div', { class: 'separador' }));
  // descripción
  const desc = el('div', { class: `descripcion ${i.descripcion ? '' : 'vacia'}`, html: i.descripcion ? limpiarHTML(i.descripcion) : 'Añadir descripción…' });
  desc.addEventListener('click', (e) => {
    if (e.target.tagName === 'A') return;
    const ta = el('textarea', { class: 'descripcion-ed' });
    ta.value = i.descripcion || '';
    desc.replaceWith(ta); ta.focus();
    ta.addEventListener('blur', () => { if (ta.value !== (i.descripcion || '')) cambiar({ descripcion: ta.value }); else pintarPanel(); });
    ta.addEventListener('keydown', (k) => { if (k.key === 'Escape') { k.stopPropagation(); ta.value = i.descripcion || ''; ta.blur(); } });
  });
  p.append(desc);
  if (i.enlaces && i.enlaces.length) p.append(el('div', { class: 'enlaces' }, i.enlaces.map((a) => el('a', { href: a.url, target: '_blank', title: a.url }, '🔗 ' + a.titulo))));

  if (nuevo) {
    p.append(el('div', { class: 'acciones' }, el('button', { class: 'boton primario', onclick: async () => { E.borrador.titulo = titulo.value; await crearBorrador(); } }, 'Crear evento'), el('button', { class: 'boton', onclick: cerrarPanel }, 'Cancelar')));
  } else {
    p.append(el('div', { class: 'acciones' }, el('button', { class: 'boton peligro', onclick: () => borrar(i) }, 'Borrar')));
    const meta = [];
    if (i.recurrente) meta.push(`Se repite: ${describirRegla(i.recurrencia)}`);
    if (i.google) meta.push(`Importado de Google · ${i.google.calendario || ''}`);
    meta.push(`id: ${i.id}`);
    p.append(el('div', { class: 'meta' }, meta.map((m) => el('div', {}, m))));
  }
}

async function crearBorrador() {
  const b = E.borrador;
  if (!b) return;
  if (!b.titulo.trim()) b.titulo = '(Sin título)';
  try {
    const r = await window.cal.crear(b);
    guardar('ultimaCategoria', b.categoria);
    E.borrador = null; E.sel = r.id;
    await cargar();
  } catch (e) { avisar('No se pudo crear: ' + e.message); }
}

// ───────────── acciones ─────────────
function preguntarAlcance(titulo, conEsta = true) {
  return new Promise((res) => {
    const m = $('#modal');
    const fin = (v) => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', esc, true); res(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fin(null); } };
    document.addEventListener('keydown', esc, true);
    m.innerHTML = '';
    m.append(el('div', { class: 'dialogo' }, el('h3', {}, titulo), el('p', {}, 'Es un evento que se repite.'),
      conEsta ? el('button', { class: 'boton', onclick: () => fin('esta') }, 'Solo este') : null,
      el('button', { class: 'boton', onclick: () => fin('siguientes') }, 'Este y los siguientes'),
      el('button', { class: 'boton', onclick: () => fin('todas') }, 'Todos'),
      el('button', { class: 'boton', style: 'color:var(--texto-2)', onclick: () => fin(null) }, 'Cancelar')));
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m) fin(null); };
  });
}
function confirmar(titulo, texto, boton) {
  return new Promise((res) => {
    const m = $('#modal');
    const fin = (v) => { m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', tecla, true); res(v); };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fin(false); } if (e.key === 'Enter') { e.preventDefault(); fin(true); } };
    document.addEventListener('keydown', tecla, true);
    m.innerHTML = '';
    m.append(el('div', { class: 'dialogo' }, el('h3', {}, titulo), el('p', {}, texto),
      el('button', { class: 'boton peligro', onclick: () => fin(true) }, boton),
      el('button', { class: 'boton', onclick: () => fin(false) }, 'Cancelar')));
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m) fin(false); };
  });
}
let temporizadorAviso = null;
function avisar(texto) {
  const a = $('#aviso-flotante');
  a.textContent = texto; a.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { a.hidden = true; }, 3500);
}

async function guardarCambios(i, cambios, preguntar, alcanceFijo) {
  let alcance = alcanceFijo || 'esta';
  if (!alcanceFijo && i.recurrente) {
    const soloHecho = Object.keys(cambios).every((k) => k === 'hecho');
    if (!soloHecho) {
      alcance = await preguntarAlcance(preguntar ? '¿Mover qué repeticiones?' : '¿Cambiar qué repeticiones?');
      if (!alcance) { pintar(); return; }
    }
  }
  try {
    const r = await window.cal.actualizar(i.id, cambios, alcance);
    if (cambios.categoria) guardar('ultimaCategoria', cambios.categoria);
    // Arrastrando (preguntar = true) no se abre el panel: solo se actualiza si ya estaba abierto con ese evento
    if (!preguntar || E.sel === i.id) E.sel = r.id;
    await cargar();
  } catch (e) { avisar('No se pudo guardar: ' + e.message); pintar(); }
}
async function marcar(i, origen) {
  try {
    if (!i.hecho) {
      const r = origen && origen.isConnected ? origen.getBoundingClientRect() : null;
      const cx = r ? r.left + r.width / 2 : innerWidth / 2; const cy = r ? r.top + r.height / 2 : innerHeight / 2;
      confeti(cx, cy, colorDe(i));
      celebrar(cx, cy, i);
      E.recien = i.id; setTimeout(() => { if (E.recien === i.id) E.recien = null; }, 900);
    }
    await window.cal.marcar(i.id, !i.hecho);
    if (i.hecho) avisar('Vuelve a estar pendiente');
    await cargar();
  } catch (e) { avisar(e.message); }
}

// ───────────── confeti ─────────────
function confeti(x, y, colorBase) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const lienzo = el('canvas', { class: 'confeti' });
  const dpr = devicePixelRatio || 1;
  lienzo.width = innerWidth * dpr; lienzo.height = innerHeight * dpr;
  document.body.append(lienzo);
  const ctx = lienzo.getContext('2d');
  ctx.scale(dpr, dpr);
  const colores = [colorBase, '#2F80ED', '#E8457C', '#F2994A', '#16A3A3', '#E2B203', '#5DB84A', '#9B51E0'];
  const piezas = Array.from({ length: 90 }, () => {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const vel = 4 + Math.random() * 7;
    return {
      x, y, vx: Math.cos(ang) * vel, vy: Math.sin(ang) * vel - 2,
      w: 4 + Math.random() * 5, h: 6 + Math.random() * 7, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35,
      color: colores[Math.floor(Math.random() * colores.length)], forma: Math.random() < 0.25 ? 'circulo' : 'papel',
    };
  });
  const inicio = performance.now();
  const DUR = 1500;
  const cuadro = (t) => {
    const p = (t - inicio) / DUR;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const c of piezas) {
      c.vy += 0.22; c.vx *= 0.985; c.vy *= 0.985;
      c.x += c.vx; c.y += c.vy; c.rot += c.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, p - 0.6) / 0.4);
      ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      if (c.forma === 'circulo') { ctx.beginPath(); ctx.arc(0, 0, c.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * Math.abs(Math.cos(c.rot * 1.7)) + 1);
      ctx.restore();
    }
    if (p < 1) requestAnimationFrame(cuadro); else lienzo.remove();
  };
  requestAnimationFrame(cuadro);
}
async function borrar(i) {
  let alcance = 'esta';
  if (i.recurrente) { alcance = await preguntarAlcance('¿Borrar qué repeticiones?'); if (!alcance) return; }
  else if (!(await confirmar('¿Borrar este evento?', `«${i.titulo}». Queda una copia del calendario en la carpeta de datos.`, 'Borrar'))) return;
  try { await window.cal.borrar(i.id, alcance); cerrarPanel(); avisar('Borrado'); await cargar(); } catch (e) { avisar(e.message); }
}

// ───────────── navegación ─────────────
function mover(n) {
  if (E.vista !== 'mes') E.fecha = paso(laborable(E.fecha), n * nVisibles());
  else { const d = F.aD(E.fecha.slice(0, 7) + '-01'); d.setUTCMonth(d.getUTCMonth() + n); E.fecha = F.dia(d); }
  E.mini = E.fecha.slice(0, 7);
  E.scroll = $('#vista .cuerpo') ? $('#vista .cuerpo').scrollTop : null;
  cargar();
}
function cambiarVista(v) {
  const h = hoy();
  E.desp = 0;
  if (v === 'hoy') {
    E.fecha = E.vista === 'semana' ? F.lunes(h) : h;
    E.mini = h.slice(0, 7); E.scroll = null; return cargar();
  }
  const [a, b] = rangoVista();
  const centro = E.vista === 'mes' ? (h.slice(0, 7) === E.fecha.slice(0, 7) ? h : E.fecha.slice(0, 7) + '-01')
    : h >= a && h < b ? h : paso(a, Math.floor(nVisibles() / 2));
  E.vista = v; guardar('vista', v);
  E.fecha = v === 'semana' ? F.lunes(centro) : centro;
  E.mini = centro.slice(0, 7);
  cargar();
}

// ───────────── desplazamiento horizontal infinito (trackpad / Mayús + rueda) ─────────────
function anchoCol() { const vp = $('#vista .cuerpo .vp'); return vp ? vp.clientWidth / nVisibles() : 100; }
function aplicarDesp(animado) {
  for (const p of document.querySelectorAll('.pista')) {
    p.style.transition = animado ? 'transform .22s cubic-bezier(.2,.7,.3,1)' : 'none';
    p.style.transform = `translateX(calc(${baseDesp()}% + ${E.desp}px))`;
  }
}
function fijarDesp() {
  // Recoloca la vista en el día al que se ha llegado y vuelve a pintar alrededor
  clearTimeout(E.tFijar); E.tFijar = null;
  const k = Math.round((E.desp || 0) / anchoCol());
  E.desp = 0;
  if (k) E.fecha = paso(laborable(E.fecha), -k);
  E.mini = paso(laborable(E.fecha), Math.floor(nVisibles() / 2)).slice(0, 7);
  const [a, b] = rangoVista();
  if (!E.cargado || F.mas(a, -PAG * 7 - 7) < E.cargado[0] || F.mas(b, PAG * 7 + 7) > E.cargado[1]) cargar();
  else pintarVista();
}
function asentar() {
  const w = anchoCol();
  E.desp = Math.round((E.desp || 0) / w) * w;
  aplicarDesp(true);
  E.tFijar = setTimeout(fijarDesp, 230);
}
function desplazar(dx) {
  clearTimeout(E.tAsentar);
  if (E.tFijar) { clearTimeout(E.tFijar); E.tFijar = null; }
  const lim = PAG * nVisibles() * anchoCol();
  E.desp = Math.max(-lim, Math.min(lim, (E.desp || 0) + dx));
  aplicarDesp(false);
  E.tAsentar = setTimeout(asentar, 150);
}
$('#vista').addEventListener('wheel', (e) => {
  if (E.vista === 'mes' || !$('.pista')) return;
  let dx = e.deltaX;
  if (e.shiftKey && !dx) dx = e.deltaY;
  if (!e.shiftKey && Math.abs(dx) <= Math.abs(e.deltaY)) return; // scroll vertical normal
  e.preventDefault();
  if (e.deltaMode === 1) dx *= 16;
  desplazar(-dx);
}, { passive: false });

async function irA(id, inicio) {
  E.desp = 0;
  E.fecha = inicio.slice(0, 10); E.mini = E.fecha.slice(0, 7);
  if (E.vista === 'mes') { E.vista = 'semana'; guardar('vista', 'semana'); }
  if (E.vista === 'semana') E.fecha = F.lunes(E.fecha);
  E.sel = id; E.scroll = Math.max(0, (F.min(F.comoHora(inicio)) / 60) * H - 120);
  await cargar();
}

// búsqueda
let tBusca = null;
$('#buscar').addEventListener('input', (e) => {
  clearTimeout(tBusca);
  const q = e.target.value.trim();
  const r = $('#resultados');
  if (q.length < 2) { r.hidden = true; r.innerHTML = ''; return; }
  tBusca = setTimeout(async () => {
    const lista = await window.cal.buscar(q);
    r.innerHTML = '';
    r.hidden = false;
    if (!lista.length) r.append(el('div', { class: 'res' }, 'Sin resultados'));
    for (const i of lista.slice(0, 150)) {
      r.append(el('div', { class: 'res', onclick: () => irA(i.id, i.inicio) }, el('span', { class: 'punto', style: `--c:${i.color}` }),
        el('div', {}, i.titulo, el('small', {}, `${F.fmt(i.inicio.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${i.diaCompleto ? '' : ' · ' + i.inicio.slice(11)} · ${categoria(i.categoria).nombre}`))));
    }
  }, 220);
});
$('#buscar').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; e.target.dispatchEvent(new Event('input')); e.target.blur(); } });

// controles
$('#b-categorias').onclick = editarCategorias;
$('#b-hoy').onclick = () => cambiarVista('hoy');
$('#b-ant').onclick = () => mover(-1);
$('#b-sig').onclick = () => mover(1);
for (const b of document.querySelectorAll('#selector-vista button')) b.onclick = () => cambiarVista(b.dataset.vista);
$('#ver-hechos').checked = E.verHechos;
$('#ver-hechos').onchange = (e) => { E.verHechos = e.target.checked; guardar('verHechos', E.verHechos); pintar(); };
$('#ver-findes').checked = E.verFindes;
$('#ver-findes').onchange = (e) => { E.verFindes = e.target.checked; guardar('verFindes', E.verFindes); if (E.vista === 'semana') E.fecha = F.lunes(paso(laborable(E.fecha), 2)); E.desp = 0; cargar(); };
$('#avisos-on').onchange = async (e) => { await window.cal.ajustes({ avisos: e.target.checked }); avisar(e.target.checked ? 'Avisos activados' : 'Avisos desactivados'); };

document.addEventListener('keydown', (e) => {
  const enCampo = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (e.key === 'Escape' && !$('#modal').hidden) return;
  if (e.key === 'Escape') { if (enCampo) document.activeElement.blur(); else cerrarPanel(); return; }
  if (enCampo || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 't') cambiarVista('hoy');
  else if (k === 'd') cambiarVista('dia');
  else if (k === 'w' || k === 's') cambiarVista('semana');
  else if (k === 'm') cambiarVista('mes');
  else if (k === 'arrowleft' || k === 'j') mover(-1);
  else if (k === 'arrowright' || k === 'k') mover(1);
  else if (k === '/') { e.preventDefault(); $('#buscar').focus(); }
  else if (k === 'h' && E.sel) { const i = E.inst.find((x) => x.id === E.sel); if (i) marcar(i, document.querySelector(`[data-id="${CSS.escape(i.id)}"] .check`) || $('#panel .check')); }
  else if ((k === 'backspace' || k === 'delete') && E.sel) { const i = E.inst.find((x) => x.id === E.sel); if (i) borrar(i); }
  else if (k === 'enter' && E.sel) { const t = $('#panel .titulo-ev'); if (t) { e.preventDefault(); t.focus(); } }
});

// Actualizaciones: cuando hay una versión nueva descargada sale un botón abajo a la izquierda
function pintarActualizacion(a) {
  const b = $('#b-actualizar');
  b.hidden = !a || !['lista', 'instalador'].includes(a.estado);
  if (b.hidden) return;
  b.replaceChildren(el('b', {}, a.estado === 'lista' ? '✨ Hay novedades' : '✨ Versión nueva'), a.estado === 'lista' ? 'Reiniciar para verlas' : 'Hace falta el instalador nuevo');
  b.title = a.notas || '';
  b.disabled = a.estado !== 'lista';
}
$('#b-actualizar').onclick = () => window.cal.reiniciar();
window.cal.alActualizar(pintarActualizacion);
window.cal.version().then((v) => pintarActualizacion(v.actualizacion));

window.cal.alCambiar(() => { cargarAdornos().then(cargar); });
window.cal.alVista((v) => cambiarVista(v));
window.cal.alIrA((id, inicio) => irA(id, inicio));
// ⌘Z / ⇧⌘Z: en un campo de texto deshace lo escrito; fuera, el último cambio del calendario.
window.cal.alDeshacer(async (adelante) => {
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA/.test(a.tagName)) { document.execCommand(adelante ? 'redo' : 'undo'); return; }
  if (!$('#modal').hidden) return;
  try {
    const r = await window.cal.deshacer(adelante);
    avisar(r.texto);
    if (!r.hecho) return;
    E.borrador = null;
    await cargar();
    if (E.sel && !E.inst.some((x) => x.id === E.sel)) cerrarPanel(); else if (E.sel) pintarPanel();
  } catch (e) { avisar('No se pudo deshacer: ' + e.message); }
});

// Línea de "ahora" y cambio de día
let diaActual = hoy();
setInterval(() => {
  if (hoy() !== diaActual) { diaActual = hoy(); cargar(); return; }
  const l = $('.linea-ahora'); if (l) l.style.top = (F.min(ahora()) / 60) * H + 'px';
  pintarFrase();
}, 30000);
window.addEventListener('resize', () => { const c = $('#vista .cuerpo'); if (E.vista === 'mes' || (c && Math.max(H_MIN, Math.floor(c.clientHeight / VER_HORAS)) !== H)) pintar(); });

cargarAdornos().then(cargar).then(() => { $('#avisos-on').checked = !!E.ajustes.avisos; });
