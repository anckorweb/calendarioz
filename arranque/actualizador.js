'use strict';
// Actualizaciones sin reinstalar. En la web de publicación hay un «ultima.json» firmado con la lista de archivos de la
// versión y su huella (sha256). Se descargan solo los que cambian, se comprueba cada uno y se guardan aparte; al abrir
// la app otra vez se usa la versión nueva. Si una versión nueva no llega a abrirse bien, se vuelve sola a la anterior.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ARRANQUE = 1; // sube si una versión necesita un instalador nuevo (cambio de Electron o de arranque.js)
const MAX_INTENTOS = 2;

const leerJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return def; } };
const huella = (b) => crypto.createHash('sha256').update(b).digest('hex');
const esVersion = (v) => /^\d+\.\d+\.\d+$/.test(v || '');
function mayor(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return x[k] > y[k];
  return false;
}
const versionDe = (raiz) => (leerJSON(path.join(raiz, 'package.json'), {}).version || '0.0.0');
const config = (raiz) => leerJSON(path.join(raiz, 'arranque', 'publicacion.json'), {}); // { url, clave }

const leerEstado = (dir) => Object.assign({ version: null, anterior: null, buena: false, intentos: 0, vetadas: [] }, leerJSON(path.join(dir, 'estado.json'), {}));
function guardarEstado(dir, e) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'estado.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(e));
  fs.renameSync(tmp, path.join(dir, 'estado.json'));
}
const carpeta = (dir, v) => path.join(dir, 'v' + v);

// Qué versión abrir. Una recién descargada tiene dos intentos: si no se confirma (confirmar), se descarta.
function elegir(dir, base) {
  const e = leerEstado(dir);
  const vale = (v) => esVersion(v) && mayor(v, versionDe(base)) && !e.vetadas.includes(v) && fs.existsSync(path.join(carpeta(dir, v), 'src', 'main.js'));
  if (vale(e.version) && !e.buena) {
    if (e.intentos >= MAX_INTENTOS) { e.vetadas.push(e.version); e.version = e.anterior; e.anterior = null; e.buena = true; } else e.intentos++;
    guardarEstado(dir, e);
  }
  return vale(e.version) ? carpeta(dir, e.version) : base;
}
// La versión abierta funciona: se marca como buena y se borran las viejas.
function confirmar(dir, version) {
  const e = leerEstado(dir);
  if (e.version !== version) return;
  if (!e.buena) { e.buena = true; e.intentos = 0; guardarEstado(dir, e); }
  for (const f of fs.readdirSync(dir)) if (/^v\d/.test(f) && f !== 'v' + e.version && f !== 'v' + e.anterior) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}

const rutaSegura = (r) => typeof r === 'string' && r.length < 300 && /^[^\\:\0]+$/.test(r) && !path.posix.isAbsolute(r) && r.split('/').every((t) => t && t !== '.' && t !== '..');

function comprobarFirma(paquete, clave) {
  const ok = crypto.verify(null, Buffer.from(paquete.datos, 'utf8'), crypto.createPublicKey(clave), Buffer.from(paquete.firma, 'base64'));
  if (!ok) throw new Error('La firma de la actualización no es válida');
  return JSON.parse(paquete.datos);
}

// Busca y descarga. Devuelve { estado: 'sin-direccion' | 'al-dia' | 'lista' | 'instalador', version, notas }
async function buscar({ dir, raiz, url, clave, descargar }) {
  if (!url || !clave) return { estado: 'sin-direccion' };
  if (!/^https:\/\//.test(url) && !/^http:\/\/127\.0\.0\.1:\d+/.test(url)) throw new Error('La dirección de las actualizaciones debe ser https');
  url = url.replace(/\/+$/, '');
  const pedir = async (u) => { const r = await descargar(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`No se pudo descargar (${r.status})`); return Buffer.from(await r.arrayBuffer()); };
  const m = comprobarFirma(JSON.parse((await pedir(`${url}/ultima.json?t=${Date.now()}`)).toString('utf8')), clave);
  const actual = versionDe(raiz);
  const e = leerEstado(dir);
  if (!esVersion(m.version) || !mayor(m.version, actual) || e.vetadas.includes(m.version)) return { estado: 'al-dia', version: actual };
  if ((m.arranque || 1) > ARRANQUE) return { estado: 'instalador', version: m.version, notas: m.notas };
  const fin = carpeta(dir, m.version);
  if (e.version === m.version && fs.existsSync(path.join(fin, 'src', 'main.js'))) return { estado: 'lista', version: m.version, notas: m.notas };
  const parcial = fin + '.parcial';
  fs.mkdirSync(parcial, { recursive: true });
  const cola = m.archivos.slice();
  const uno = async (a) => {
    if (!rutaSegura(a.ruta) || !/^[0-9a-f]{64}$/.test(a.sha256)) throw new Error('Lista de archivos no válida');
    const destino = path.join(parcial, ...a.ruta.split('/'));
    const sirve = (f) => { try { const b = fs.readFileSync(f); return huella(b) === a.sha256 ? b : null; } catch (_) { return null; } };
    if (sirve(destino)) return; // de un intento anterior
    let b = sirve(path.join(raiz, ...a.ruta.split('/')));
    if (!b) { b = await pedir(`${url}/f/${a.sha256}`); if (huella(b) !== a.sha256) throw new Error('Un archivo ha llegado dañado: ' + a.ruta); }
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, b);
  };
  await Promise.all(Array.from({ length: 4 }, async () => { while (cola.length) await uno(cola.shift()); }));
  if (versionDe(parcial) !== m.version) throw new Error('La versión descargada no cuadra');
  fs.rmSync(fin, { recursive: true, force: true });
  fs.renameSync(parcial, fin);
  guardarEstado(dir, { version: m.version, anterior: e.version && e.buena ? e.version : null, buena: false, intentos: 0, vetadas: e.vetadas });
  return { estado: 'lista', version: m.version, notas: m.notas };
}

module.exports = { ARRANQUE, elegir, confirmar, buscar, config, versionDe, huella, mayor, esVersion, rutaSegura };
