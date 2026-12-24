'use strict';
const { app, BrowserWindow, ipcMain, Notification, Menu, Tray, shell, nativeTheme, nativeImage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const D = require('./datos');
const Deseos = require('./deseos');
const Act = require('../arranque/actualizador');

const MAC = process.platform === 'darwin';
const RAIZ = path.join(__dirname, '..');
const VERSION = Act.versionDe(RAIZ);
const DIR_ACT = path.join(app.getPath('userData'), 'actualizaciones');
// Una sola copia abierta: si se abre otra vez, se enseña la que ya está
if (!process.env.CALENDARIO_CAPTURA && !app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => mostrar());

let ventana = null;
let cache = null;
let mtimeCache = 0;

function datos() {
  let m = 0;
  try { m = fs.statSync(D.ARCHIVO).mtimeMs; } catch (_) {}
  if (!cache || m !== mtimeCache) { cache = D.cargar(); mtimeCache = m; }
  return cache;
}
function cambiar(fn) {
  const r = D.modificar(fn);
  cache = null;
  return r;
}

// ───────────── deshacer / rehacer (⌘Z / ⇧⌘Z) ─────────────
// Solo los cambios hechos desde la app. Se guarda el antes y el después de cada evento tocado (y de las pegatinas
// de día), así deshacer no pisa lo que se haya cambiado por la CLI en otros eventos.
const historia = { atras: [], adelante: [] };
const MAX_HISTORIA = 100;
function foto(d) {
  const m = new Map();
  for (const ev of d.eventos) m.set(ev.id, JSON.stringify(ev));
  return { eventos: m, peg: JSON.stringify(d.pegatinasDia || {}), dest: JSON.stringify(d.destacados || []), cat: JSON.stringify(d.categorias) };
}
function conDeshacer(nombre, fn) {
  return cambiar((d) => {
    const a = foto(d);
    const r = fn(d);
    const b = foto(d);
    const cambios = [];
    for (const [id, j] of a.eventos) if (b.eventos.get(id) !== j) cambios.push({ id, antes: JSON.parse(j), despues: b.eventos.has(id) ? JSON.parse(b.eventos.get(id)) : null });
    for (const [id, j] of b.eventos) if (!a.eventos.has(id)) cambios.push({ id, antes: null, despues: JSON.parse(j) });
    const peg = a.peg !== b.peg ? { antes: JSON.parse(a.peg), despues: JSON.parse(b.peg) } : null;
    const dest = a.dest !== b.dest ? { antes: JSON.parse(a.dest), despues: JSON.parse(b.dest) } : null;
    const cat = a.cat !== b.cat ? { antes: JSON.parse(a.cat), despues: JSON.parse(b.cat) } : null;
    if (cambios.length || peg || dest || cat) {
      historia.atras.push({ nombre: typeof nombre === 'function' ? nombre(r) : nombre, cambios, peg, dest, cat });
      if (historia.atras.length > MAX_HISTORIA) historia.atras.shift();
      historia.adelante = [];
    }
    return r;
  });
}
function aplicar(paso, lado) {
  cambiar((d) => {
    for (const c of paso.cambios) {
      const k = d.eventos.findIndex((ev) => ev.id === c.id);
      const v = c[lado];
      if (!v) { if (k >= 0) d.eventos.splice(k, 1); } else if (k >= 0) d.eventos[k] = v; else d.eventos.push(v);
    }
    if (paso.peg) d.pegatinasDia = paso.peg[lado];
    if (paso.dest) d.destacados = paso.dest[lado];
    if (paso.cat) d.categorias = paso.cat[lado];
  });
}
function deshacer() {
  const paso = historia.atras.pop();
  if (!paso) return { hecho: false, texto: 'Nada que deshacer' };
  aplicar(paso, 'antes'); historia.adelante.push(paso);
  return { hecho: true, texto: 'Deshecho: ' + paso.nombre };
}
function rehacer() {
  const paso = historia.adelante.pop();
  if (!paso) return { hecho: false, texto: 'Nada que rehacer' };
  aplicar(paso, 'despues'); historia.atras.push(paso);
  return { hecho: true, texto: 'Rehecho: ' + paso.nombre };
}

// ───────────── ventana ─────────────
function crearVentana() {
  ventana = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    title: 'CalendarioZ',
    ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 18 } } : { autoHideMenuBar: true, icon: path.join(RAIZ, 'build', 'icono.png') }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191919' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  ventana.loadFile(path.join(__dirname, 'ui', 'index.html'));
  ventana.on('closed', () => { ventana = null; });
  ventana.webContents.once('did-finish-load', () => setTimeout(() => { try { Act.confirmar(DIR_ACT, VERSION); } catch (_) {} }, 4000));
  // Solo para pruebas: CALENDARIO_CAPTURA=/ruta/archivo.png [CALENDARIO_GUION="js"] guarda una captura y sale
  if (process.env.CALENDARIO_CAPTURA) {
    ventana.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1200));
      if (process.env.CALENDARIO_GUION) {
        try { console.log('GUION:', JSON.stringify(await ventana.webContents.executeJavaScript(process.env.CALENDARIO_GUION))); } catch (e) { console.error('GUION error:', e.message); }
        await new Promise((r) => setTimeout(r, 900));
      }
      const img = await ventana.webContents.capturePage();
      fs.writeFileSync(process.env.CALENDARIO_CAPTURA, img.toPNG());
      app.exit(0);
    });
  }
  ventana.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function mostrar() {
  if (!ventana) { crearVentana(); return; }
  if (ventana.isMinimized()) ventana.restore();
  ventana.show(); ventana.focus();
}
// En Windows la app se queda junto al reloj al cerrar la ventana, para que sigan saltando los avisos
let bandeja = null;
function crearBandeja() {
  bandeja = new Tray(nativeImage.createFromPath(path.join(RAIZ, 'build', 'icono.png')).resize({ width: 16, height: 16 }));
  bandeja.setToolTip('CalendarioZ');
  bandeja.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir', click: mostrar }, { type: 'separator' }, { label: 'Salir', click: () => app.quit() }]));
  bandeja.on('click', mostrar);
}

// ───────────── actualizaciones ─────────────
let actualizacion = null; let buscando = false;
async function buscarActualizacion(aMano) {
  if (buscando) return;
  buscando = true;
  let texto = '';
  try {
    const c = Act.config(RAIZ);
    const url = process.env.CALENDARIO_ACTUALIZACIONES || c.url;
    actualizacion = await Act.buscar({ dir: DIR_ACT, raiz: RAIZ, url, clave: c.clave, descargar: (u, o) => net.fetch(u, o) });
    if (ventana) ventana.webContents.send('actualizacion', actualizacion);
    texto = { 'al-dia': `Tienes la última versión (${VERSION}).`, 'sin-direccion': 'Las actualizaciones todavía no están activadas.', lista: `La versión ${actualizacion.version} está lista. Reinicia la app para usarla.`, instalador: `Hay una versión ${actualizacion.version}, pero necesita el instalador nuevo.` }[actualizacion.estado];
  } catch (e) { console.error('Actualizaciones:', e.message); texto = 'No se ha podido comprobar. Prueba más tarde.'; }
  buscando = false;
  if (aMano) dialogo(texto);
}
function dialogo(texto) { require('electron').dialog.showMessageBox(ventana || undefined, { type: 'info', title: 'CalendarioZ', message: texto, buttons: ['Vale'] }); }
function reiniciar() { app.relaunch(); app.exit(0); }

// ───────────── vigilar el archivo (cambios hechos desde la terminal) ─────────────
let temporizador = null;
function vigilar() {
  fs.mkdirSync(D.CARPETA, { recursive: true });
  fs.watch(D.CARPETA, (tipo, nombre) => {
    if (nombre !== path.basename(D.ARCHIVO)) return;
    clearTimeout(temporizador);
    temporizador = setTimeout(() => {
      cache = null;
      if (ventana) ventana.webContents.send('cambio');
      programarAvisos();
    }, 150);
  });
}

// ───────────── avisos del Mac ─────────────
const avisados = new Set();
function programarAvisos() { /* se revisa cada 30 s */ }
function revisarAvisos() {
  try {
    const d = datos();
    if (!d.ajustes.avisos) return;
    const ahora = Date.now();
    const desde = D.instanteAPared(new Date(ahora - 5 * 60000).toISOString());
    const hasta = D.instanteAPared(new Date(ahora + 3 * 24 * 3600000).toISOString());
    for (const i of D.listar(d, desde, hasta)) {
      if (i.diaCompleto || i.hecho) continue;
      const lista = i.avisos === null || i.avisos === undefined ? [d.ajustes.avisoPorDefecto] : i.avisos;
      const inicio = D.paredAInstante(i.inicio).getTime();
      for (const min of lista) {
        const t = inicio - min * 60000;
        const k = `${i.id}|${i.inicio}|${min}`;
        if (avisados.has(k)) continue;
        if (t <= ahora && ahora - t < 90 * 1000) {
          avisados.add(k);
          const cuando = min === 0 ? 'Ahora' : min < 60 ? `En ${min} min` : min % 1440 === 0 ? `En ${min / 1440} día(s)` : `En ${Math.round(min / 6) / 10} h`;
          const n = new Notification({ title: i.titulo, body: `${cuando} · ${i.inicio.slice(11)}–${i.fin.slice(11)}`, silent: false });
          n.on('click', () => { if (!ventana) crearVentana(); ventana.show(); ventana.webContents.send('ir-a', i.id, i.inicio); });
          n.show();
        }
      }
    }
  } catch (e) { console.error('Avisos:', e.message); }
}

// ───────────── menú ─────────────
function menu() {
  const porMenu = (ev, v) => { if (ev && ev.triggeredByAccelerator) return; if (ventana) ventana.webContents.send('vista', v); };
  const d = datos();
  const plantilla = [
    { label: 'CalendarioZ', submenu: [
      { role: 'about', label: 'Acerca de CalendarioZ' },
      { label: 'Buscar actualizaciones…', click: () => buscarActualizacion(true) },
      { type: 'separator' },
      { label: 'Avisos', type: 'checkbox', checked: !!d.ajustes.avisos, click: (it) => { cambiar((x) => { x.ajustes.avisos = it.checked; }); } },
      { label: 'Abrir al iniciar sesión', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (it) => app.setLoginItemSettings({ openAtLogin: it.checked }) },
      { label: 'Abrir carpeta de datos', click: () => shell.openPath(D.CARPETA) },
      { type: 'separator' },
      ...(MAC ? [{ role: 'hide', label: 'Ocultar CalendarioZ' }, { role: 'hideOthers', label: 'Ocultar otros' }, { type: 'separator' }] : []),
      { role: 'quit', label: 'Salir de CalendarioZ' },
    ] },
    { label: 'Edición', submenu: [
      // En un campo de texto deshace lo escrito; fuera, el último cambio del calendario (lo decide la ventana).
      { label: 'Deshacer', accelerator: 'CmdOrCtrl+Z', click: () => ventana && ventana.webContents.send('deshacer', false) },
      { label: 'Rehacer', accelerator: MAC ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: () => ventana && ventana.webContents.send('deshacer', true) },
      { type: 'separator' },
      { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' },
    ] },
    // D, W, M y T sin modificador: en el Mac el menú las captura aunque estés escribiendo (p. ej. la «d» de un título).
    // Por teclado ya las atiende la ventana (que ignora las teclas dentro de un campo); el menú solo actúa al hacer clic.
    { label: 'Ver', submenu: [
      { label: 'Día', accelerator: 'D', registerAccelerator: false, click: (_i, _v, ev) => porMenu(ev, 'dia') },
      { label: 'Semana', accelerator: 'W', registerAccelerator: false, click: (_i, _v, ev) => porMenu(ev, 'semana') },
      { label: 'Mes', accelerator: 'M', registerAccelerator: false, click: (_i, _v, ev) => porMenu(ev, 'mes') },
      { label: 'Hoy', accelerator: 'T', registerAccelerator: false, click: (_i, _v, ev) => porMenu(ev, 'hoy') },
      { type: 'separator' },
      { role: 'reload', label: 'Recargar' }, { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
      { type: 'separator' }, { role: 'togglefullscreen', label: 'Pantalla completa' },
    ] },
    { role: 'windowMenu', label: 'Ventana' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(plantilla));
}

// ───────────── IPC ─────────────
function manejar(canal, fn) {
  ipcMain.handle(canal, async (_e, ...a) => {
    try { return { ok: true, valor: fn(...a) }; } catch (e) { return { ok: false, error: e.message }; }
  });
}
manejar('rango', (desde, hasta) => {
  const d = datos();
  return { instancias: D.listar(d, desde, hasta), categorias: d.categorias, ajustes: d.ajustes, colores: D.COLORES_EVENTO, ahora: D.ahoraPared(), pegatinasDia: d.pegatinasDia || {}, destacados: d.destacados || [] };
});
manejar('version', () => ({ version: VERSION, actualizacion }));
manejar('reiniciar', reiniciar);
// Pegatinas (como data URL) y frases (frases.json)
const MIME = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', apng: 'image/apng' };
manejar('adornos', () => {
  const pegatinas = [];
  for (const [nombre, ruta] of D.listarPegatinas()) {
    try {
      const ext = ruta.split('.').pop().toLowerCase();
      pegatinas.push({ nombre, url: `data:${MIME[ext] || 'image/png'};base64,${fs.readFileSync(ruta).toString('base64')}` });
    } catch (_) {}
  }
  let frases = {};
  try { frases = JSON.parse(fs.readFileSync(path.join(path.dirname(D.STICKERS), 'frases.json'), 'utf8')); } catch (_) {}
  return { pegatinas, frases };
});
// Fondos de la tarjeta del lateral: todo lo que haya en la carpeta fondos/ del proyecto. Se van turnando.
const FONDOS = path.join(path.dirname(D.STICKERS), 'fondos');
const listarFondos = () => { try { return fs.readdirSync(FONDOS).filter((f) => !f.startsWith('.') && MIME[f.split('.').pop().toLowerCase()]).sort(); } catch (_) { return []; } };
manejar('fondos', listarFondos);
manejar('fondo', (nombre) => {
  if (!listarFondos().includes(nombre)) throw new Error('No existe ese fondo');
  return `data:${MIME[nombre.split('.').pop().toLowerCase()]};base64,${fs.readFileSync(path.join(FONDOS, nombre)).toString('base64')}`;
});
manejar('destacado', (accion, x) => conDeshacer({ crear: 'súper recordatorio', actualizar: 'cambiar súper recordatorio', borrar: 'borrar súper recordatorio' }[accion] || accion, (d) => D.destacado(d, accion, x)));
manejar('pegatinaDia', (dia, nombre) => conDeshacer(nombre ? 'pegatina del día' : 'quitar pegatina del día', (d) => D.pegatinaDia(d, dia, nombre)));
manejar('categoria', (accion, x) => conDeshacer({ crear: 'categoría nueva', actualizar: 'cambio de categoría', mover: 'orden de las categorías', borrar: 'eliminar categoría' }[accion] || accion, (d) => D.categoria(d, accion, x)));
// Cuántos eventos tiene cada categoría (una serie cuenta como uno)
manejar('usoCategorias', () => { const n = {}; for (const ev of datos().eventos) n[ev.categoria] = (n[ev.categoria] || 0) + 1; return n; });
manejar('buscar', (texto) => {
  const d = datos();
  const res = D.listar(d, '2000-01-01T00:00', '2031-01-01T00:00', { texto });
  return res.slice(-300).reverse();
});
manejar('evento', (id) => {
  const d = datos();
  const { ev, clave } = D.buscarEvento(d, id);
  const i = D.instanciaDe(ev, clave);
  i.color = D.colorDe(d, i);
  i.google = ev.google || null;
  i.recurrencia = ev.recurrencia || null;
  i.inicioSerie = ev.inicio;
  return i;
});
const tit = (d, id) => { try { return '«' + D.buscarEvento(d, id).ev.titulo + '»'; } catch (_) { return 'evento'; } };
manejar('crear', (datosEv) => conDeshacer((r) => `crear «${r.titulo}»`, (d) => D.crear(d, Object.assign({ origen: 'app' }, datosEv))));
manejar('actualizar', (id, c, alcance) => conDeshacer((c.inicio || c.fin) && Object.keys(c).every((k) => k === 'inicio' || k === 'fin') ? 'mover ' + tit(datos(), id) : 'cambio en ' + tit(datos(), id), (d) => D.actualizar(d, id, c, alcance)));
manejar('marcar', (id, hecho) => conDeshacer((hecho ? 'marcar hecho ' : 'desmarcar ') + tit(datos(), id), (d) => D.marcarHecho(d, id, hecho)));
manejar('borrar', (id, alcance) => conDeshacer('borrar ' + tit(datos(), id), (d) => D.borrar(d, id, alcance)));
// Bolas de dragón: al reunir 7 se guarda un deseo; con él se desbloquea un sticker (no entra en deshacer)
manejar('deseos', () => {
  if (Deseos.nuevos(datos())) cambiar((d) => Deseos.conceder(d));
  return Deseos.estado(datos());
});
manejar('pedirDeseo', (id) => cambiar((d) => Deseos.pedir(d, id)));
manejar('deshacer', (adelante) => (adelante ? rehacer() : deshacer()));
manejar('ajustes', (c) => cambiar((d) => { Object.assign(d.ajustes, c); return d.ajustes; }));

// ───────────── arranque ─────────────
app.setName('CalendarioZ');
if (!MAC) app.setAppUserModelId('com.constelladev.calendarioz');
app.setAboutPanelOptions({ applicationName: 'CalendarioZ', applicationVersion: VERSION, version: '' });
app.whenReady().then(() => {
  // Icono del Dock (temática actual: Dragon Ball). Con el selector de temáticas se cambiará aquí.
  try { if (app.dock) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icono.png')); } catch (e) {}
  if (!fs.existsSync(D.ARCHIVO)) D.guardar(D.vacio(), { copia: false });
  menu();
  crearVentana();
  vigilar();
  revisarAvisos();
  setInterval(revisarAvisos, 30 * 1000);
  if (!MAC && !process.env.CALENDARIO_CAPTURA) crearBandeja();
  if (!process.env.CALENDARIO_CAPTURA || process.env.CALENDARIO_ACTUALIZACIONES) setTimeout(buscarActualizacion, process.env.CALENDARIO_ACTUALIZACIONES ? 100 : 8000);
  setInterval(buscarActualizacion, 4 * 3600 * 1000);
  ipcMain.on('menu', () => menu());
  app.on('activate', () => { if (!ventana) crearVentana(); else ventana.show(); });
});
// La app sigue viva (para los avisos) aunque cierres la ventana: en el Mac, en el Dock; en Windows, junto al reloj
app.on('window-all-closed', () => { if (!MAC && !bandeja) app.quit(); });
