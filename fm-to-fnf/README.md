# Conversor Funky Maker → Friday Night Funkin'

Web estática que convierte niveles de **Funky Maker** (`.fnmm`, `.fmp`, `.fml` o `.zip`)
en un **mod para Friday Night Funkin' v0.8.x** (sistema de mods Polymod que trae el juego).
Todo se procesa en el navegador del usuario: no hace falta servidor ni se sube nada.

## Publicarla

Es una carpeta de archivos estáticos: súbela tal cual a cualquier hosting (GitHub Pages,
Netlify, Cloudflare Pages, itch.io como HTML…). Sin compilar, sin dependencias.

Para probarla en local hace falta un servidor (los módulos JS no funcionan con `file://`):

```powershell
python -m http.server 8765
```

y abrir `http://localhost:8765`.

## Línea de comandos (Node 18+)

El mismo núcleo funciona en Node, útil para pruebas o conversiones por lotes:

```powershell
node tools/convert.mjs "nivel.fnmm" "otro.fml" -o mimod.zip --title "Mi mod" --author "Yo"
```

Opciones: `--speed 2.1`, `--arrows fnf|fm`, `--no-pillarbox`, `--difficulty easy|normal|hard|erect|nightmare` (las dos últimas, solo con `--freeplay`), `--freeplay` (solo Freeplay), `--no-intro`, `--unzip` (escribe la carpeta
del mod en vez del ZIP). También acepta una carpeta de nivel ya descomprimida.
En Node la música MP3/Opus no se puede convertir (en la web sí, con WebAudio); WAV y Ogg Vorbis sí.

## Qué genera

Un ZIP con una carpeta `fm-<nombre>-<hash>/` para copiar en `mods/`:

| Archivo | Contenido |
|---|---|
| `_polymod_meta.json`, `_polymod_icon.png` | datos del mod (API `0.8.0`) |
| `data/levels/<mod>.json` + `images/storymenu/titles/<mod>.png` | semana del Modo Historia (y así salen en Freeplay) |
| `images/storymenu/backgrounds/…`, `images/storymenu/props/…` | fondo y personajes de la semana |
| `scripts/modules/<mod>.hxc`, `images/fm/gameover-*.png` | pantalla de muerte |
| `data/songs/<id>/<id>-metadata.json`, `-chart.json` | BPM, personajes, escenario y notas (formato 2.2.4 / 2.0.0) |
| `songs/<id>/Inst.ogg` | música (los Ogg Vorbis se copian; el resto se codifica a Vorbis) |
| `data/stages/<id>.json` + `scripts/stages/<id>.hxc` | escenario vacío + script que reproduce Funky Maker |
| `data/fm/<id>.json` | datos del nivel para el script |
| `images/fm/<id>/<n>.png` + `.xml` | sprites en atlas Sparrow |
| `data/characters/<id>-o.json`, `images/icons/…`, `images/freeplay/icons/…` | rival invisible con el icono del nivel |
| `data/notestyles/…`, `scripts/notekinds/…`, `images/fm/notes/…` | flechas especiales de Funky Maker |

## Novedades 1.2

- Paso "Aspecto": vista previa del menú de FNF con fondo, personajes animados y título sacados del nivel (`js/core/appearance.js`). Se puede cambiar el fondo (color o imagen propia), los personajes (hasta 3), el título (estilo, color o logo) y el icono del mod.
- El fondo automático usa el primer momento de la canción con escenario, jugador y rival visibles, porque muchos niveles empiezan con todo oculto.
- Estrellas de Freeplay calculadas con las notas (ajustadas con las canciones oficiales de FNF), y artista y autor por canción.
- Pantalla de muerte común a todos los niveles (`scripts/modules/<mod>.hxc`): una flecha que se parte, sin personaje concreto. La música y los controles son los de FNF.

## Novedades 1.1

- Formato de nivel 5 (Funky Maker 1.12.9). Incluye "Swap L/R" y el evento ObjectSwapPosesSet, los objetos "Sobre el HUD", la acción GUI por partes (flechas J/E y barra de vida, con fundido y curva) y los beats reales. Los niveles viejos se actualizan igual que en el juego.
- Texturas de 4096 px como máximo, para FNF en móvil.
- Intro "Made with Funky Maker" de unos 1,5 s al entrar a cada canción. Al reiniciar no aparece.
- Web nueva paso a paso (móvil primero): nombre, Semana o Solo Freeplay, carpeta de niveles con nombre y velocidad por nivel, y exportar.

## Fidelidad

El script de escenario (`js/core/runtime.js`) es una traducción del código de Funky Maker
(`stage.gd`, `stage_object.gd`, `gameplay_events.gd`, `gameplay.gd`, `health_bar.gd`):

- **Escenario**: mundo de 2160×1920, proyección de cámara idéntica (incluido el ajuste a la
  proporción de pantalla), parallax (`scrollFactor`), objetos fijos a pantalla, opacidad,
  color, filtro lineal/píxel, orden de dibujo.
- **Animaciones**: velocidad en fps o en pulsos, bucles, vuelta a reposo, notas largas
  (`hold`), bloqueo de 10 frames de `ObjectAnimationSet`.
- **Cámara**: cámaras del nivel, cámara automática (jugador/rival/líneas extra),
  transiciones con las 9 curvas de suavizado (muestreadas de los `.tres`), zoom de pulso
  cada 4 tiempos, temblores, `CameraZoom`.
- **Eventos y action packs**: las 15 acciones, con el mismo orden de proceso por frame
  (primero efectos, después eventos) y las mismas velocidades.
- **Líneas de notas extra** (2+): invisibles, animan personajes y lanzan action packs como
  en Funky Maker.
- **Vida**: escala 0–30 de Funky Maker (+0.7 al acertar, −2.5 al fallar, notas largas,
  packs que quitan regeneración o penalización, mínimo de vida); el botplay falla adrede
  las notas que hacen más daño al pulsarlas, igual que el de Funky Maker.
- **Iconos**: sprites animados del nivel, con cambio a "perdiendo" y el rebote por pulso.
- **Interfaz**: `GUI` oculta/muestra el HUD con el mismo fundido.

Lo que es de FNF y no se toca: juicios, puntuación, controles, menús, cuenta atrás y las
músicas de pausa y de game over.

## Estructura del código

```
index.html, css/, js/ui/main.js   interfaz
js/ui/look.js                     paso "Aspecto" y vista previa del menú
js/core/appearance.js             fondo, personajes, icono y estrellas a partir del nivel
js/core/level.js                  abrir niveles + actualizar formatos antiguos (port de LevelUpgrader)
js/core/atlas.js                  sprites → atlas (reutiliza el de .fml; empaqueta .fmp)
js/core/png.js, image.js          PNG y operaciones de imagen en JS puro (píxeles exactos)
js/core/audio.js                  WAV, duración Ogg, codificación Vorbis
js/core/runtime.js                script HScript del escenario y de los tipos de nota
js/core/build.js                  ensamblado del mod y del ZIP
tools/convert.mjs                 CLI
assets/fm/                        recursos de Funky Maker (flechas, caras por defecto, curvas)
vendor/                           fflate, wasm-media-encoders (MIT)
```
