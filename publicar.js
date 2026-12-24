'use strict';
// Prepara una versión para que les llegue sola a todos:  node publicar.js "Qué hay de nuevo" [--version 1.2.0]
// Deja en publicacion/ el «ultima.json» firmado y los archivos (con su huella como nombre), listos para subir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const A = require('./arranque/actualizador');

const RAIZ = __dirname;
const SALIDA = process.env.PUBLICAR_SALIDA || path.join(RAIZ, 'publicacion');
const CLAVE = process.env.PUBLICAR_CLAVE || path.join(RAIZ, '.publicar', 'clave-privada.pem');
const INCLUIR = ['arranque', 'src', 'pegatinas', 'fondos', 'frases.json', 'personajes.json', 'build/icono.png', 'package.json',
  'node_modules/rrule/package.json', 'node_modules/rrule/dist/es5/rrule.js', 'node_modules/tslib/package.json', 'node_modules/tslib/tslib.js'];

const args = process.argv.slice(2);
const iv = args.indexOf('--version');
const pedida = iv >= 0 ? args.splice(iv, 2)[1] : null;
const notas = args.join(' ').trim();

function lista(rel) {
  const abs = path.join(RAIZ, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).filter((f) => !f.startsWith('.')).sort().flatMap((f) => lista(rel + '/' + f));
}
const anterior = A.versionDe(RAIZ);
const version = pedida || anterior.replace(/\d+$/, (n) => Number(n) + 1);
if (!A.esVersion(version) || !A.mayor(version, anterior)) throw new Error(`La versión nueva (${version}) debe ser mayor que la actual (${anterior})`);
const paquete = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
paquete.version = version;
const nuevoPaquete = JSON.stringify(paquete, null, 2) + '\n';

fs.mkdirSync(path.join(SALIDA, 'f'), { recursive: true });
const usados = new Set();
const archivos = INCLUIR.flatMap(lista).map((ruta) => {
  if (!A.rutaSegura(ruta)) throw new Error('Nombre de archivo no válido: ' + ruta);
  const b = ruta === 'package.json' ? Buffer.from(nuevoPaquete) : fs.readFileSync(path.join(RAIZ, ruta));
  const sha256 = A.huella(b);
  const f = path.join(SALIDA, 'f', sha256);
  if (!fs.existsSync(f)) fs.writeFileSync(f, b);
  usados.add(sha256);
  return { ruta, sha256 };
});
for (const f of fs.readdirSync(path.join(SALIDA, 'f'))) if (!usados.has(f)) fs.unlinkSync(path.join(SALIDA, 'f', f));
const datos = JSON.stringify({ version, arranque: A.ARRANQUE, fecha: new Date().toISOString(), notas, archivos });
const firma = crypto.sign(null, Buffer.from(datos, 'utf8'), fs.readFileSync(CLAVE)).toString('base64');
fs.writeFileSync(path.join(SALIDA, 'ultima.json'), JSON.stringify({ datos, firma }));
fs.writeFileSync(path.join(SALIDA, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(SALIDA, '_headers'), '/*\n  X-Robots-Tag: noindex\n/ultima.json\n  Cache-Control: no-store\n');
fs.writeFileSync(path.join(RAIZ, 'package.json'), nuevoPaquete);
console.log(`Versión ${version} preparada: ${archivos.length} archivos${notas ? ` · «${notas}»` : ''}`);
