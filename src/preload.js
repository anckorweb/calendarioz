'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function llamar(canal, ...a) {
  const r = await ipcRenderer.invoke(canal, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.valor;
}

contextBridge.exposeInMainWorld('cal', {
  plataforma: process.platform,
  version: () => llamar('version'),
  reiniciar: () => llamar('reiniciar'),
  alActualizar: (fn) => ipcRenderer.on('actualizacion', (_e, a) => fn(a)),
  rango: (desde, hasta) => llamar('rango', desde, hasta),
  buscar: (texto) => llamar('buscar', texto),
  evento: (id) => llamar('evento', id),
  crear: (d) => llamar('crear', d),
  actualizar: (id, c, alcance) => llamar('actualizar', id, c, alcance),
  marcar: (id, hecho) => llamar('marcar', id, hecho),
  borrar: (id, alcance) => llamar('borrar', id, alcance),
  ajustes: (c) => llamar('ajustes', c),
  adornos: () => llamar('adornos'),
  fondos: () => llamar('fondos'),
  fondo: (nombre) => llamar('fondo', nombre),
  pegatinaDia: (dia, nombre) => llamar('pegatinaDia', dia, nombre),
  destacado: (accion, x) => llamar('destacado', accion, x),
  categoria: (accion, x) => llamar('categoria', accion, x),
  usoCategorias: () => llamar('usoCategorias'),
  deseos: () => llamar('deseos'),
  pedirDeseo: (id) => llamar('pedirDeseo', id),
  deshacer: (adelante) => llamar('deshacer', adelante),
  alDeshacer: (fn) => ipcRenderer.on('deshacer', (_e, adelante) => fn(adelante)),
  alCambiar: (fn) => ipcRenderer.on('cambio', () => fn()),
  alVista: (fn) => ipcRenderer.on('vista', (_e, v) => fn(v)),
  alIrA: (fn) => ipcRenderer.on('ir-a', (_e, id, inicio) => fn(id, inicio)),
});
