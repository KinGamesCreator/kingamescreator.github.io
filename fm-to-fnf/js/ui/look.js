// Paso "Aspecto": menú de FNF de mentira con lo generado a partir del nivel, y
// unas pocas opciones para cambiarlo. Todo tiene un valor automático.
import { openScene, coverImage, accentColor, STORY_W, STORY_H, STORY_Y, MAX_PROPS, DEFAULT_COLOR } from '../core/appearance.js';
import { t } from '../core/i18n.js';

const FONTS = { funky: '"FM Funky"', poster: '"FM Poster"', clean: '"FM Clean"' };
/** Hueco del título entre la lista de canciones y la dificultad del menú de FNF. */
const TITLE_W = 440, TITLE_H = 130;

const toCanvas = (img) => {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), img.width, img.height), 0, 0);
  return c;
};
const toImage = (canvas) => {
  const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return { width: d.width, height: d.height, data: new Uint8Array(d.data.buffer) };
};

function shade(hex, k) {
  const v = parseInt(hex.slice(1), 16);
  return `rgb(${[(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => Math.round(c * k)).join(',')})`;
}

/** Título de la semana (como mucho dos líneas) con relieve. */
export async function renderTitle(text, color = '#ffffff', style = 'funky') {
  const family = `${FONTS[style] || FONTS.funky}, "Arial Black", system-ui, sans-serif`;
  try { await document.fonts.load(`80px ${family}`, text); } catch (e) { /* se usa la de reserva */ }
  const m = document.createElement('canvas').getContext('2d');
  m.font = `100px ${family}`;
  const width = (s) => m.measureText(s).width;
  // Tamaño que permite cada forma de partir el texto; gana la más grande
  const fit = (lines) => Math.min(82, (TITLE_W - 24) / Math.max(...lines.map(width)) * 100, (TITLE_H - 20) / lines.length / 1.02);
  const words = text.trim().split(/\s+/);
  let best = [words.join(' ')];
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    if (fit(two) > fit(best) * 1.15) best = two;
  }
  const size = Math.max(12, fit(best));
  const c = document.createElement('canvas');
  c.width = Math.ceil(Math.max(...best.map(width)) * size / 100) + 24;
  c.height = Math.ceil(best.length * size * 1.02) + 20;
  const x = c.getContext('2d');
  x.font = `${size}px ${family}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineJoin = 'round';
  const each = (dy, fn) => best.forEach((l, i) => fn.call(x, l, c.width / 2, 8 + size * 1.02 * (i + 0.5) + dy));
  const depth = Math.max(2, size * 0.07);
  x.lineWidth = Math.max(3, size * 0.11);
  x.strokeStyle = x.fillStyle = shade(color, 0.38);
  each(depth, x.strokeText);
  each(0, x.strokeText);
  x.fillStyle = color;
  each(0, x.fillText);
  return toImage(c);
}

/** Lee una imagen elegida por el usuario (reducida si es enorme). */
async function readImage(file, max) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

export function createLook({ $, state, toast, env }) {
  const fresh = () => ({
    level: null, // nivel de portada elegido; null = el primero
    bg: 'auto', bgColor: '', bgImage: null, focus: [0.5, 0.5],
    chars: null, // null = automáticos
    style: 'funky', color: '', logo: null,
    icon: null,
  });
  let sel = fresh();
  let scene = null; // { bytes, bg, bgCanvas, accent, chars, auto, icon, art }
  let props = []; // personajes colocados, con sus canvas
  let propsKey = '';
  let title = null; // { key, image, canvas }
  let visible = false;
  let raf = 0;
  let run = 0;
  let pending = null; // tarea en marcha
  let pick = ''; // para qué es la imagen que se está eligiendo
  let appIcon = null;

  const week = () => state.mode !== 'freeplay';
  const level = () => (state.levels.includes(sel.level) ? sel.level : state.levels[0]);
  const color = () => sel.bgColor || (week() && scene?.accent && scene.accent !== '#ffffff' ? scene.accent : DEFAULT_COLOR);
  const isCustom = () => !!(sel.icon || (week() && (sel.bg !== 'auto' || sel.chars || sel.style !== 'funky' || sel.color || (sel.level && sel.level !== state.levels[0]))));

  // --- Datos -----------------------------------------------------------------------------

  /** Abre el nivel de portada si ha cambiado. Si falla, se sigue con un aspecto sencillo. */
  async function loadScene() {
    const lv = level();
    if (!lv || (scene && scene.bytes === lv.bytes && (scene.full || !week()))) return;
    if (scene && scene.bytes !== lv.bytes) sel.chars = null;
    const s = { bytes: lv.bytes, full: week(), bg: null, bgCanvas: null, accent: '#ffffff', chars: [], auto: [], icon: null, art: null };
    propsKey = '';
    props = [];
    try {
      s.art = await openScene(lv.bytes, env());
      s.icon = await s.art.icon();
      if (s.full) {
        s.bg = await s.art.background();
        if (s.bg) {
          s.bgCanvas = toCanvas(s.bg);
          s.accent = accentColor(s.bg);
        }
        s.chars = await s.art.characters();
        s.auto = await s.art.defaultChars();
      }
    } catch (e) {
      console.warn(e);
    }
    scene = s;
  }

  const charIds = () => sel.chars || scene?.auto || [];

  async function loadProps() {
    const ids = week() && scene?.art ? charIds() : [];
    const key = ids.join();
    if (key === propsKey) return;
    let list = [];
    try {
      if (ids.length) list = await scene.art.layout(ids);
    } catch (e) {
      console.warn(e);
    }
    props = list.map((p) => ({ ...p, canvases: p.frames.map(toCanvas) }));
    propsKey = key;
  }

  async function loadTitle() {
    if (!week()) return;
    const logo = sel.style === 'image' && sel.logo;
    const c = sel.color || scene?.accent || '#ffffff';
    const key = logo ? logo : [state.name, sel.style, c].join('|');
    if (title && title.key === key) return;
    let image;
    if (logo) {
      const k = Math.min(TITLE_W / logo.width, TITLE_H / logo.height, 1.5);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(logo.width * k));
      cv.height = Math.max(1, Math.round(logo.height * k));
      const x = cv.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(logo, 0, 0, cv.width, cv.height);
      image = toImage(cv);
    } else {
      image = await renderTitle(state.name.toUpperCase(), c, sel.style);
    }
    title = { key, image, canvas: toCanvas(image) };
  }

  /** Pone al día lo que haga falta. Las llamadas se encadenan: nunca hay dos a la vez. */
  function refresh() {
    const id = ++run;
    pending = (pending || Promise.resolve()).then(async () => {
      if (id !== run) return; // ya hay otra más nueva en cola
      const slow = setTimeout(() => $('look-load').classList.add('on'), 120);
      try {
        await loadScene();
        await loadProps();
        await loadTitle();
      } catch (e) {
        console.warn(e);
      }
      clearTimeout(slow);
      $('look-load').classList.remove('on');
      render();
    });
    render();
    return pending;
  }

  /** Lo que se mete en el mod (opción "art" de convertToMod). */
  async function art() {
    await refresh();
    const out = {};
    const icon = sel.icon || scene?.icon;
    if (icon) out.icon = icon;
    if (!week()) return out;
    if (sel.bg === 'image' && sel.bgImage) out.bg = coverImage(toImage(sel.bgImage), STORY_W, STORY_H, ...sel.focus);
    else out.bg = sel.bg === 'auto' && scene?.bg ? scene.bg : color();
    out.props = props.map(({ canvases, ...p }) => p);
    out.title = title?.image;
    return out;
  }

  // --- Vista previa ------------------------------------------------------------------------

  function draw(now) {
    raf = visible && week() ? requestAnimationFrame(draw) : 0;
    const x = $('look-canvas').getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#000';
    x.fillRect(0, 0, 1280, 720);
    if (sel.bg === 'image' && sel.bgImage) {
      const im = sel.bgImage;
      const k = Math.max(STORY_W / im.width, STORY_H / im.height);
      const w = STORY_W / k, h = STORY_H / k;
      x.drawImage(im, (im.width - w) * sel.focus[0], (im.height - h) * sel.focus[1], w, h, 0, STORY_Y, STORY_W, STORY_H);
    } else if (sel.bg === 'auto' && scene?.bgCanvas) {
      x.drawImage(scene.bgCanvas, 0, STORY_Y);
    } else if (scene || sel.bg === 'color') {
      x.fillStyle = color();
      x.fillRect(0, STORY_Y, STORY_W, STORY_H);
    }
    // En FNF la animación vuelve a empezar con cada pulso de la música del menú (102 BPM)
    const beat = (now % (60000 / 102)) / 1000;
    for (const p of props) {
      const len = p.canvases.length;
      const frame = len / p.fps <= 60 / 102 ? Math.min(len - 1, Math.floor(beat * p.fps)) : Math.floor(now / 1000 * p.fps) % len;
      x.drawImage(p.canvases[frame], p.x, p.y);
    }
    const mono = 'ui-monospace, Consolas, monospace';
    x.font = `30px ${mono}`;
    x.textBaseline = 'top';
    x.fillStyle = '#fff';
    x.textAlign = 'left';
    x.fillText('LEVEL SCORE: 0', 10, 13);
    x.textAlign = 'right';
    x.fillStyle = 'rgba(255,255,255,0.7)';
    x.fillText(state.name.toUpperCase(), 1270, 13, 700);
    x.textAlign = 'center';
    x.fillStyle = '#e55777';
    const songs = state.levels.map((l) => l.title);
    ['TRACKS', '', ...songs.slice(0, 4), ...(songs.length > 4 ? ['…'] : [])].forEach((s, i) => x.fillText(s, 218, 500 + i * 32, 400));
    x.fillStyle = '#fff';
    x.font = `52px ${FONTS.funky}, sans-serif`;
    x.fillText(`◂ ${t('diff.' + (state.difficulty || 'normal') + 'Name').toUpperCase()} ▸`, 1062, 494, 390);
    if (title) x.drawImage(title.canvas, Math.round(640 - title.canvas.width / 2), 480);
  }

  // --- Controles ---------------------------------------------------------------------------

  const mark = (box, attr, value) => [...$(box).children].forEach((b) => {
    const on = b.dataset[attr] === value;
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', String(on));
  });

  function render() {
    const w = week();
    document.querySelector('[data-screen="look"] h1').textContent = t(w ? 'look.title' : 'look.titleFree');
    $('look-hint').textContent = t('look.hint');
    $('look-story').hidden = !w;
    for (const id of ['row-bg', 'row-chars', 'row-title']) $(id).hidden = !w;
    if (!w) $('row-icon').open = true;

    // Nivel de portada (solo si hay varios)
    $('look-level-row').hidden = state.levels.length < 2;
    const list = $('look-level');
    list.textContent = '';
    state.levels.forEach((l, i) => list.add(new Option(`${i + 1}. ${l.title}`, i, false, l === level())));

    mark('bg-type', 'bg', sel.bg);
    $('val-bg').textContent = t('look.' + sel.bg);
    $('bg-colors').hidden = sel.bg !== 'color';
    mark('bg-colors', 'color', sel.bgColor);
    $('bg-drag').hidden = sel.bg !== 'image';
    $('look-story').classList.toggle('drag', sel.bg === 'image');

    const ids = charIds();
    const chars = scene?.chars || [];
    $('chars-hint').textContent = t(chars.length ? 'look.charsHint' : 'look.charsNone', { n: MAX_PROPS });
    $('val-chars').textContent = sel.chars ? String(sel.chars.length || t('look.none')) : t('look.auto');
    const box = $('char-list');
    box.textContent = '';
    chars.forEach((c, i) => {
      const b = document.createElement('button');
      const on = ids.includes(c.id);
      b.className = 'char' + (on ? ' sel' : '');
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', t('look.char', { n: i + 1 }));
      b.append(c.canvas || (c.canvas = toCanvas(c.thumb)));
      b.addEventListener('click', () => {
        const now = charIds();
        if (!now.includes(c.id) && now.length >= MAX_PROPS) return toast(t('look.charsMax', { n: MAX_PROPS }));
        const next = now.includes(c.id) ? now.filter((v) => v !== c.id) : [...now, c.id];
        const auto = scene.auto;
        sel.chars = next.length === auto.length && auto.every((v) => next.includes(v)) ? null : next;
        refresh();
      });
      box.append(b);
    });

    mark('title-style', 'style', sel.style);
    $('title-colors').hidden = sel.style === 'image';
    mark('title-colors', 'color', sel.color);
    $('val-title').textContent = sel.style === 'image' ? t('look.logo') : sel.style === 'funky' && !sel.color ? t('look.auto') : t('look.custom');

    mark('icon-type', 'icon', sel.icon ? 'image' : 'auto');
    const icon = sel.icon || scene?.icon;
    const src = icon ? (icon.url || (icon.url = toCanvas(icon).toDataURL())) : (appIcon ||= new URL('../../assets/web/icon.png', import.meta.url).href);
    if ($('icon-thumb').src !== src) $('icon-thumb').src = src;

    if (visible && w && !raf) raf = requestAnimationFrame(draw);
  }

  const askImage = (what) => {
    pick = what;
    $('image-input').click();
  };
  const onPick = (box, fn) => $(box).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) fn(b.dataset);
  });

  $('look-level').addEventListener('change', (e) => {
    sel.level = state.levels[Number(e.target.value)] || null;
    sel.chars = null;
    refresh();
  });
  onPick('bg-type', ({ bg }) => {
    // Volver a pulsar "Mi imagen" sirve para cambiarla
    if (bg === 'image' && (!sel.bgImage || sel.bg === 'image')) return askImage('bg');
    sel.bg = bg;
    render();
  });
  onPick('bg-colors', ({ color: c }) => { sel.bgColor = c; render(); });
  onPick('title-style', ({ style }) => {
    if (style === 'image' && (!sel.logo || sel.style === 'image')) return askImage('logo');
    sel.style = style;
    refresh();
  });
  onPick('title-colors', ({ color: c }) => { sel.color = c; refresh(); });
  onPick('icon-type', ({ icon }) => {
    if (icon === 'image') return askImage('icon');
    sel.icon = null;
    render();
  });

  $('image-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const c = await readImage(file, pick === 'bg' ? 2560 : 1024);
      if (pick === 'bg') {
        sel.bgImage = c;
        sel.focus = [0.5, 0.5];
        sel.bg = 'image';
      } else if (pick === 'logo') {
        sel.logo = c;
        sel.style = 'image';
      } else {
        sel.icon = coverImage(toImage(c), 150, 150);
      }
      refresh();
    } catch (err) {
      toast(t('look.badImage'));
    }
  });

  // Encuadrar la imagen propia arrastrando
  const cv = $('look-canvas');
  let from = null;
  cv.addEventListener('pointerdown', (e) => {
    if (sel.bg !== 'image' || !sel.bgImage) return;
    from = { x: e.clientX, y: e.clientY, focus: [...sel.focus] };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!from) return;
    const im = sel.bgImage;
    const k = Math.max(STORY_W / im.width, STORY_H / im.height) * cv.clientWidth / 1280;
    const spare = [im.width * k - cv.clientWidth, im.height * k - STORY_H * cv.clientWidth / 1280];
    const move = [e.clientX - from.x, e.clientY - from.y];
    sel.focus = from.focus.map((f, i) => (spare[i] > 1 ? Math.max(0, Math.min(1, f - move[i] / spare[i])) : 0.5));
  });
  for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, () => { from = null; });

  return {
    render, art, isCustom,
    enter() {
      visible = true;
      refresh();
    },
    leave() {
      visible = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    reset() {
      sel = fresh();
      scene = null;
      props = [];
      propsKey = '';
      title = null;
      document.querySelectorAll('.opt-row').forEach((d) => { d.open = false; });
    },
  };
}
