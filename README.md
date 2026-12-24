<p align="center"><img src="web/img/icono.webp" alt="Icono de CalendarioZ" width="160"></p>

# CalendarioZ

**Español** · [English](README.en.md)

**Un calendario gratis para Mac en el que cumplir con tus tareas tiene premio.** Cada dos tareas hechas consigues una bola de dragón. Con las siete aparece Shenron y te concede tres deseos para desbloquear personajes.

Sin cuenta, sin anuncios y sin versión de pago.

### [Descargar gratis en calendarioz.constelladev.com](https://calendarioz.constelladev.com)

![Vista de semana de CalendarioZ](web/img/app-semana.webp)

## Qué puedes hacer

- **Ver tu día, tu semana o tu mes** y cambiar de vista con una tecla.
- **Mover, alargar o duplicar eventos** arrastrándolos.
- **Repetir eventos** cada día, cada semana, cada mes o solo los días laborables.
- **Recibir un aviso** antes de cada evento.
- **Crear tus categorías**, con el nombre y el color que quieras.
- **Destacar un día** con un súper recordatorio.
- **Pegar stickers** en tus días y en tus eventos.
- **Deshacer** cualquier cambio.

## Las siete bolas

1. Marca tareas como hechas. Cada dos, cae una bola.
2. Al juntar las siete, aparece Shenron y te da tres deseos.
3. Con los deseos eliges personajes nuevos. Empiezas con 12 stickers y hay 40, ocho de ellos ocultos.

Si un día no cumples, no pierdes nada.

![Pantalla para elegir personaje](web/img/app-elegir.webp)

## Cómo se instala

Necesitas un Mac con macOS 12 o posterior, con chip de Apple o Intel.

1. Descarga el instalador desde [la web](https://calendarioz.constelladev.com) y ábrelo.
2. Arrastra CalendarioZ a la carpeta Aplicaciones.
3. Abre la app.

**¿Tu Mac dice que no puede verificarla?** Es normal: la app no está registrada en Apple. Ve a *Ajustes del Sistema → Privacidad y seguridad* y pulsa *Abrir igualmente*. Solo pasa la primera vez.

## Atajos de teclado

| Tecla | Qué hace |
| --- | --- |
| `D` `W` `M` | Ver el día, la semana o el mes |
| `T` | Volver a hoy |
| `←` `→` | Ir hacia atrás o hacia delante |
| `/` | Buscar |
| `H` | Marcar como hecho el evento elegido |
| `Supr` | Borrar el evento elegido |
| `⌘Z` | Deshacer |
| `⇧⌘Z` | Rehacer |
| `⌥` al arrastrar | Duplicar el evento |

## Preguntas frecuentes

**¿Cuánto cuesta?** Nada.

**¿Dónde se guardan mis eventos?** Solo en tu ordenador. Para verlos, usa el menú *CalendarioZ → Abrir carpeta de datos*.

**¿Hay versión para Windows o para el móvil?** De momento, solo se puede descargar para Mac.

**He encontrado un fallo o tengo una idea. ¿Dónde lo cuento?** En la pestaña *Issues* de este repositorio. No hace falta saber programar.

## Para programadores

La app está hecha con Electron y JavaScript, sin frameworks. Necesitas [Node.js](https://nodejs.org).

```bash
npm install
npm start                 # abre la app
npm run instalador-mac    # crea dist/CalendarioZ-Mac.dmg
```

| Carpeta o archivo | Qué contiene |
| --- | --- |
| `src/` | La aplicación |
| `arranque/` | El inicio de la app y las actualizaciones |
| `pegatinas/` y `personajes.json` | Los stickers y cómo se desbloquean |
| `frases.json` | Las frases de los personajes |
| `cli.js` | El calendario desde la terminal (`node cli.js` muestra la ayuda) |
| `web/` | La página de descarga |

Si quieres proponer un cambio, haz una copia del repositorio (*fork*), prepáralo en una rama y envía un *pull request* explicando qué mejora.

## Autoría

Hecho por [Constelladev](https://www.constelladev.com/).

CalendarioZ es un proyecto gratuito hecho por fans. No es un producto oficial ni tiene relación con los titulares de Dragon Ball, cuyos personajes y marcas pertenecen a sus dueños.
