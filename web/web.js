'use strict';
const $ = (id) => document.getElementById(id);

// ── Descarga según el ordenador: por defecto Mac; en Windows cambian los botones y los pasos ──
const MAC = ['Mac', 'descargas/CalendarioZ-Mac.dmg?v=4']; const WIN = ['Windows', 'descargas/CalendarioZ-Windows.exe?v=1'];
const verPasos = (so) => {
  document.querySelectorAll('[data-pasos]').forEach((n) => { n.hidden = n.dataset.pasos !== so; });
  document.querySelectorAll('[data-ver]').forEach((n) => n.setAttribute('aria-pressed', n.dataset.ver === so));
};
document.querySelectorAll('[data-ver]').forEach((n) => n.addEventListener('click', () => verPasos(n.dataset.ver)));
const agente = navigator.userAgent;
if (/Windows NT/.test(agente)) {
  document.querySelectorAll('[data-so]').forEach((n) => { n.textContent = WIN[0]; });
  document.querySelectorAll('[data-descarga]').forEach((n) => { n.href = WIN[1]; });
  document.querySelector('[data-otro]').innerHTML = `También para <a href="${MAC[1]}" download>${MAC[0]}</a>`;
  verPasos('win');
} else if (/Android|iPhone|iPad/.test(agente) || (/Macintosh/.test(agente) && navigator.maxTouchPoints > 1)) {
  // En el móvil no se puede instalar: los botones llevan a elegir ordenador
  document.querySelectorAll('[data-so]').forEach((n) => { n.textContent = 'ordenador'; });
  document.querySelectorAll('[data-descarga]').forEach((n) => { n.href = '#instalar'; n.removeAttribute('download'); });
  document.querySelector('[data-otro]').textContent = 'Para Mac y Windows. Ábrelo desde tu ordenador para instalarlo.';
}

// ── Demostración: las mismas reglas que la app (2 tareas = 1 bola; 7 bolas = 3 deseos) ──
const TAREAS = ['Entrenar', 'Llamar a mamá', 'Hacer la compra', 'Pagar la luz', 'Reunión de equipo', 'Regar las plantas', 'Responder correos', 'Ir al dentista', 'Poner lavadora', 'Sacar al perro', 'Revisar facturas', 'Cocinar arroz', 'Ordenar la mesa', 'Salvar la Tierra'];
const DESEOS = [['vegeta', 'Vegeta'], ['bulma', 'Bulma'], ['krilin', 'Krilin'], ['goku-nino', 'Goku'], ['androide-18', 'Androide 18'], ['kaio', 'Kaio']];
// Posición de las estrellas de cada bola
const ESTRELLAS = [[[50, 50]], [[34, 38], [66, 62]], [[50, 30], [30, 66], [70, 66]], [[50, 24], [24, 50], [76, 50], [50, 76]], [[30, 30], [70, 30], [50, 50], [30, 72], [70, 72]], [[32, 24], [68, 24], [32, 50], [68, 50], [32, 76], [68, 76]], [[50, 20], [24, 35], [76, 35], [50, 50], [24, 67], [76, 67], [50, 80]]];
const estrella = ([x, y]) => {
  const p = [];
  for (let k = 0; k < 10; k++) { const r = k % 2 ? 5 : 12; const a = -Math.PI / 2 + k * Math.PI / 5; p.push((x + r * Math.cos(a)).toFixed(1) + ',' + (y + r * Math.sin(a)).toFixed(1)); }
  return `<polygon points="${p.join(' ')}"/>`;
};
const seccion = $('prueba');
let bolas = 0; let quedan = 3;

$('bolas').innerHTML = ESTRELLAS.map(() => '<i></i>').join('');
$('tareas').innerHTML = TAREAS.map((t) => `<button type="button" aria-pressed="false">${t}</button>`).join('');
$('tareas').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || bolas === 7) return;
  b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
  contar();
});
function contar() {
  const hechas = document.querySelectorAll('#tareas [aria-pressed=true]').length;
  bolas = Math.floor(hechas / 2);
  [...$('bolas').children].forEach((n, k) => {
    const on = k < bolas;
    if (on === n.classList.contains('on')) return;
    n.classList.toggle('on', on);
    n.innerHTML = on ? `<svg viewBox="0 0 100 100">${ESTRELLAS[k].map(estrella).join('')}</svg>` : '';
  });
  if (bolas === 7) return invocar();
  $('estado').textContent = !hechas ? 'El radar todavía no detecta ninguna bola.'
    : hechas % 2 ? 'Una tarea más y cae otra bola.' : `${bolas} de 7. ${bolas > 4 ? 'El cielo se está poniendo raro…' : '¡Sigue así!'}`;
}
function invocar() {
  quedan = 3;
  seccion.classList.add('noche');
  $('estado').textContent = '«Pide tres deseos.» Elige tus stickers.';
  $('deseos').innerHTML = DESEOS.map(([id, n]) => `<button type="button" aria-pressed="false" aria-label="${n}"><img src="img/s/${id}.webp" alt=""></button>`).join('');
  $('deseos').hidden = false; $('otra').hidden = false;
  // En una columna, Shenron sale encima de las tareas: se sube hasta él
  if (matchMedia('(max-width:900px)').matches) document.querySelector('.tablero').scrollIntoView();
}
$('deseos').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !quedan || b.classList.contains('mio')) return;
  b.classList.add('mio'); b.setAttribute('aria-pressed', 'true'); quedan--;
  const n = b.getAttribute('aria-label');
  $('estado').textContent = quedan ? `¡${n} es tuyo! Te ${quedan === 1 ? 'queda 1 deseo' : `quedan ${quedan} deseos`}.` : 'Deseos concedidos. En la app te los quedas.';
});
$('otra').addEventListener('click', () => {
  document.querySelectorAll('#tareas button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  seccion.classList.remove('noche'); $('deseos').hidden = true; $('otra').hidden = true;
  contar(); $('tareas').firstElementChild.focus();
});

// ── Parallax: cada capa se mueve a su ritmo al bajar y un poco con el ratón ──
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const q = (s) => document.querySelector(s);
  // [elemento, cuánto se queda atrás al bajar, cuánto sigue al ratón]
  const portada = [['.sol', .42, -10], ['.n1', .16, -34], ['.n2', .3, 26], ['.n3', .55, -18], ['.goku', .2, 22]].map(([s, v, r]) => ({ n: q('.portada ' + s), v, r }));
  // Fuera de la portada: se desplazan según lo lejos que estén del centro de la pantalla
  const sueltos = [['.cero', .14], ['.karin', .22]].map(([s, v]) => ({ n: q(s), v, y: 0 }));
  let rx = 0; let ry = 0; let pedido = false; let alto = 0;
  const mover = () => {
    pedido = false;
    const y = scrollY; const f = innerWidth <= 640 ? .5 : 1;
    if (y < alto) for (const c of portada) c.n.style.translate = `${(rx * c.r).toFixed(1)}px ${(y * c.v * f + ry * c.r * .6).toFixed(1)}px`;
    for (const c of sueltos) { const d = c.y - y - innerHeight / 2; if (Math.abs(d) < innerHeight) c.n.style.translate = `0 ${(d * c.v * f).toFixed(1)}px`; }
  };
  const pedir = () => { if (!pedido) { pedido = true; requestAnimationFrame(mover); } };
  const medir = () => {
    alto = q('.portada').offsetHeight;
    for (const c of sueltos) { c.n.style.translate = 'none'; const r = c.n.getBoundingClientRect(); c.y = r.top + scrollY + r.height / 2; }
    pedir();
  };
  // Las imágenes diferidas y la demo cambian el alto de la página: se vuelve a medir
  new ResizeObserver(medir).observe(document.body);
  addEventListener('scroll', pedir, { passive: true });
  if (matchMedia('(hover: hover)').matches) q('.portada').addEventListener('pointermove', (e) => { rx = e.clientX / innerWidth - .5; ry = e.clientY / innerHeight - .5; pedir(); });
}
