'use strict';
// Lo primero que se ejecuta. Elige qué versión abrir: la que venía en el instalador o una más nueva ya descargada.
// Esta parte solo cambia con un instalador nuevo; todo lo demás (src/, imágenes, frases) se actualiza solo.
const { app } = require('electron');
const path = require('path');
const A = require('./actualizador');

app.setName('CalendarioZ');
// La carpeta de datos conserva el nombre de antes («Calendario») para no perder lo guardado; datos.js usa la misma.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'Calendario'));
const base = path.join(__dirname, '..');
let raiz = base;
try { raiz = A.elegir(path.join(app.getPath('userData'), 'actualizaciones'), base); } catch (e) { console.error('Actualizador:', e.message); }
require(path.join(raiz, 'src', 'main.js'));
