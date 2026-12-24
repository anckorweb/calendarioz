'use strict';
// Bolas de dragón y deseos. Cada 2 tareas hechas, una bola; con 7 bolas Shenron concede 3 deseos = 3 stickers nuevos.
// No hay racha: un día a medias no quita nada. Las bolas salen de contar tareas hechas, así que desmarcar resta.
// En los datos: d.deseos = { desde: 'AAAA-MM-DD', reuniones: N veces que se han juntado las 7, concedidos: [{ dia, personaje, pedido }] }  (personaje null = deseo sin gastar)
const fs = require('fs');
const path = require('path');
const D = require('./datos');

const LISTA = process.env.CALENDARIO_PERSONAJES || path.join(path.dirname(D.STICKERS), 'personajes.json'); // [{ id, nombre, basico?, oculto?, coste? }]
// Las imágenes de la carpeta pegatinas/ que no estén en la lista entran solas como bloqueadas, con el nombre del archivo.
// basico = disponible desde el principio · oculto: N = sale con «?» hasta haber desbloqueado N · coste: 2 = premium, cuesta 2 deseos
const DESDE = '2026-12-02';      // estreno del calendario propio
const TAREAS_POR_BOLA = 2;
const POR_REUNION = 7 * TAREAS_POR_BOLA;
const DESEOS_POR_REUNION = 3;

function personajes() {
  let l = [];
  try { l = JSON.parse(fs.readFileSync(LISTA, 'utf8')); } catch (_) { return []; }
  const vistos = new Set(l.map((p) => p.id));
  const extra = [...D.listarPegatinas()].filter(([id, ruta]) => !vistos.has(id) && path.dirname(ruta) === D.STICKERS)
    .map(([id]) => ({ id, nombre: (id.charAt(0).toUpperCase() + id.slice(1)).replace(/[-_]+/g, ' ') }));
  return [...l.filter((p) => !p.oculto), ...extra, ...l.filter((p) => p.oculto)];
}
const mas = (dia, n) => new Date(Date.parse(dia + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const concedidos = (d) => (d.deseos && d.deseos.concedidos) || [];
// Hasta el 2026-12-24 cada reunión daba un solo deseo: sin el campo, las reuniones son los deseos concedidos
const reuniones = (d) => (d.deseos && d.deseos.reuniones !== undefined ? d.deseos.reuniones : concedidos(d).length);

// Tareas hechas desde el estreno (sin las de día completo, las libres ni las categorías con sinBolas). Hasta 60 días vista, por si se adelanta algo.
function hechas(d) {
  const desde = (d.deseos && d.deseos.desde) || DESDE;
  const sin = new Set(d.categorias.filter((c) => c.sinBolas).map((c) => c.id));
  return D.listar(d, desde + 'T00:00', mas(D.ahoraPared().slice(0, 10), 60) + 'T00:00')
    .filter((i) => i.hecho && !i.diaCompleto && !i.libre && !sin.has(i.categoria) && i.inicio.slice(0, 10) >= desde).length;
}
const nuevos = (d) => Math.max(0, Math.floor(hechas(d) / POR_REUNION) - reuniones(d));

function conceder(d) {
  const n = nuevos(d); const antes = reuniones(d);
  d.deseos = d.deseos || { desde: DESDE, concedidos: [] };
  d.deseos.reuniones = antes + n;
  for (let k = 0; k < n * DESEOS_POR_REUNION; k++) d.deseos.concedidos.push({ dia: D.ahoraPared().slice(0, 10), personaje: null, pedido: null });
}

function estado(d) {
  const c = concedidos(d);
  const ganados = [...new Set(c.filter((x) => x.personaje).map((x) => x.personaje))]; // un premium ocupa varios deseos
  const sueltas = Math.max(0, hechas(d) - reuniones(d) * POR_REUNION); // tareas hacia la siguiente reunión
  const lista = personajes().map((p) => {
    const mio = !!p.basico || ganados.includes(p.id);
    return Object.assign({}, p, { coste: p.coste || 1, mio, secreto: !mio && ganados.length < (p.oculto || 0) });
  });
  return {
    bolas: Math.min(7, Math.floor(sueltas / TAREAS_POR_BOLA)), faltanTareas: TAREAS_POR_BOLA - (sueltas % TAREAS_POR_BOLA),
    pendientes: Math.min(c.filter((x) => !x.personaje).length, lista.reduce((n, p) => n + (p.mio ? 0 : p.coste), 0)), reuniones: reuniones(d), lista,
  };
}

function pedir(d, id) {
  const p = estado(d).lista.find((x) => x.id === id);
  if (!p) throw new Error('No existe ese sticker');
  if (p.mio) throw new Error('Ese sticker ya es tuyo');
  if (p.secreto) throw new Error('Ese sticker todavía está oculto');
  const libres = concedidos(d).filter((x) => !x.personaje);
  if (!libres.length) throw new Error('Reúne las 7 bolas para pedir un deseo');
  if (libres.length < p.coste) throw new Error(`Este sticker cuesta ${p.coste} deseos`);
  for (const x of libres.slice(0, p.coste)) { x.personaje = id; x.pedido = D.ahoraPared().slice(0, 10); }
  return { id, nombre: p.nombre };
}

module.exports = { nuevos, conceder, estado, pedir };
