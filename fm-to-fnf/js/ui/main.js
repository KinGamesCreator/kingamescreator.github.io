// Interfaz web del conversor: asistente paso a paso (móvil primero).
// Todo el trabajo se hace en el navegador.
import { convertToMod, peekLevel, STORY_DIFFICULTIES } from '../core/build.js';
import { decodeWav, encodeOggVorbis } from '../core/audio.js';
import { LANGS, getLang, setLang, t } from '../core/i18n.js';
import { createLook, renderTitle } from './look.js';

const $ = (id) => document.getElementById(id);

// --- Estado ----------------------------------------------------------------------------

/** Velocidades de Funky Maker (px/s) -> velocidad de FNF. 2500 px/s ≈ 2.1. */
const FM_TO_FNF = 2.1 / 2500;
const fmToFnf = (fm) => Math.round(fm * FM_TO_FNF * 100) / 100;
const DEFAULT_SPEED = fmToFnf(2500);

const state = {
  name: '',
  author: '',
  mode: '',
  difficulty: '',
  levels: [], // { name, bytes, size, title, speed, artist, charter, stars (null = automáticas), autoStars }
  draft: null, // nivel que se está configurando { ...nivel, index: -1 si es nuevo }
  busy: false,
};
let curves = null;
let lastUrl = null;

// --- Navegación ------------------------------------------------------------------------

const screens = new Map([...document.querySelectorAll('.screen')].map((s) => [s.dataset.screen, s]));
const ORDER = ['home', 'name', 'mode', 'diff', 'levels', 'song', 'speed', 'look', 'export', 'work', 'done', 'error'];
let current = 'home';

/** Pantalla a la que lleva el botón "atrás" de cada una. */
const BACK = { name: 'home', mode: 'name', diff: 'mode', levels: 'diff', song: 'levels', speed: 'song', look: 'levels', export: 'look', done: null, error: 'export' };

function show(name, { push = true, back = false } = {}) {
  if (name === current) return;
  const from = screens.get(current);
  const to = screens.get(name);
  const goingBack = back || ORDER.indexOf(name) < ORDER.indexOf(current);
  to.classList.toggle('back-anim', goingBack);
  // Forzar el punto de partida de la animación
  void to.offsetWidth;
  from.classList.remove('active');
  from.classList.toggle('back-anim', !goingBack);
  to.classList.add('active');
  current = name;
  if (push) history.pushState({ screen: name }, '');
  onEnter(name);
  updateBar();
}

function updateBar() {
  const scr = screens.get(current);
  const step = Number(scr.dataset.step || (scr.dataset.sub ? 4 : 0));
  const dots = [...$('steps').children];
  dots.forEach((d, i) => {
    d.classList.toggle('on', i + 1 === step);
    d.classList.toggle('past', i + 1 < step);
  });
  $('steps').classList.toggle('off', !step);
  document.body.dataset.screen = current;
  document.querySelectorAll('#langs button').forEach((b) => { b.disabled = state.busy; });
  $('back').hidden = !BACK[current] || state.busy;
  $('log-box').classList.toggle('show', current === 'work' || current === 'done' || current === 'error');
}

$('back').addEventListener('click', () => history.back());
window.addEventListener('popstate', (e) => {
  // El botón "atrás" del navegador / móvil recorre el asistente.
  if (state.busy) {
    history.pushState({ screen: current }, '');
    return;
  }
  const target = e.state?.screen;
  if (target && screens.has(target) && target !== current) {
    // No volver a pantallas de un nivel ya guardado ni al progreso
    if ((target === 'song' || target === 'speed') && !state.draft) return show('levels', { push: false, back: true });
    if (target === 'work') return show('export', { push: false, back: true });
    show(target, { push: false, back: ORDER.indexOf(target) < ORDER.indexOf(current) });
  } else if (!target) {
    show('home', { push: false, back: true });
  }
});
history.replaceState({ screen: 'home' }, '');

document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

function onEnter(name) {
  if (name === 'name') setTimeout(() => $('mod-name').focus({ preventScroll: true }), 320);
  if (name === 'diff') renderDiffs();
  if (name === 'levels') renderLevels();
  if (name === 'song') setTimeout(() => $('song-name').focus({ preventScroll: true }), 320);
  if (name === 'speed') startPreview();
  else stopPreview();
  if (name === 'look') look.enter();
  else look.leave();
  if (name === 'export') renderSummary();
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
}

// --- Paso 1: nombre --------------------------------------------------------------------

$('mod-name').addEventListener('input', () => {
  state.name = $('mod-name').value.trim();
  $('name-next').disabled = !state.name;
});
$('mod-author').addEventListener('input', () => { state.author = $('mod-author').value.trim(); });
$('mod-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('mod-author').focus(); });
$('mod-author').addEventListener('keydown', (e) => { if (e.key === 'Enter' && state.name) $('name-next').click(); });
$('name-next').addEventListener('click', () => {
  $('mod-name').blur();
  $('mod-author').blur();
  show('mode');
});

// --- Paso 2: tipo ----------------------------------------------------------------------

const modeCards = document.querySelectorAll('[data-mode]');
modeCards.forEach((b) => b.addEventListener('click', () => {
  state.mode = b.dataset.mode;
  modeCards.forEach((o) => o.classList.toggle('sel', o === b));
  setTimeout(() => show('diff'), 180);
}));

// --- Paso 3: dificultad ----------------------------------------------------------------

const diffCards = document.querySelectorAll('[data-diff]');

/** El Modo Historia de FNF no admite Erect ni Nightmare: solo se ofrecen en "solo Freeplay". */
function renderDiffs() {
  const week = state.mode !== 'freeplay';
  if (week && !STORY_DIFFICULTIES.includes(state.difficulty)) state.difficulty = '';
  diffCards.forEach((b) => {
    b.hidden = week && !STORY_DIFFICULTIES.includes(b.dataset.diff);
    b.classList.toggle('sel', b.dataset.diff === state.difficulty);
  });
}
diffCards.forEach((b) => b.addEventListener('click', () => {
  state.difficulty = b.dataset.diff;
  renderDiffs();
  setTimeout(() => show('levels'), 180);
}));

// --- Paso 4: niveles -------------------------------------------------------------------

function fmtSize(n) {
  return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
}

function speedName(s) {
  const fm = s / FM_TO_FNF;
  if (Math.abs(fm - 2000) < 1) return t('speed.slow');
  if (Math.abs(fm - 2500) < 1) return t('speed.normal');
  if (Math.abs(fm - 3000) < 1) return t('speed.fast');
  if (Math.abs(fm - 3500) < 1) return t('speed.veryFast');
  return t('speed.custom', { v: s.toFixed(2) });
}

function renderLevels() {
  $('folder-name').textContent = state.name || t('levels.folder');
  const list = $('level-list');
  list.textContent = '';
  const tpl = $('level-tpl');
  state.levels.forEach((lv, i) => {
    const li = tpl.content.firstElementChild.cloneNode(true);
    translate(li);
    li.querySelector('.lv-num').textContent = i + 1;
    li.querySelector('.lv-title').textContent = lv.title;
    li.querySelector('.lv-meta').textContent = `${speedName(lv.speed)} · ${fmtSize(lv.size)}`;
    li.querySelector('.lv-main').addEventListener('click', () => editLevel(i));
    const up = li.querySelector('.up');
    const down = li.querySelector('.down');
    up.disabled = i === 0;
    down.disabled = i === state.levels.length - 1;
    up.addEventListener('click', () => moveLevel(i, -1));
    down.addEventListener('click', () => moveLevel(i, 1));
    li.querySelector('.del').addEventListener('click', () => {
      state.levels.splice(i, 1);
      renderLevels();
      toast(t('levels.removed', { title: lv.title }));
    });
    list.append(li);
  });
  $('levels-next').disabled = state.levels.length === 0;
  $('add-level').lastChild.textContent = ' ' + t(state.levels.length ? 'levels.addMore' : 'levels.add');
}

function moveLevel(i, d) {
  const j = i + d;
  if (j < 0 || j >= state.levels.length) return;
  [state.levels[i], state.levels[j]] = [state.levels[j], state.levels[i]];
  renderLevels();
}

$('add-level').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!/\.(fnmm|fmp|fml|zip)$/i.test(file.name)) {
    toast(t('levels.badFile'));
    return;
  }
  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (err) {
    toast(t('levels.readFail'));
    return;
  }
  const info = peekLevel(bytes);
  const title = info.name || file.name.replace(/\.[^.]+$/, '');
  state.draft = { name: file.name, bytes, size: file.size, title, speed: DEFAULT_SPEED, artist: '', charter: '', stars: null, autoStars: info.stars, index: -1 };
  openDraft();
});
$('levels-next').addEventListener('click', () => show('look'));

function editLevel(i) {
  state.draft = { ...state.levels[i], index: i };
  openDraft();
}

function renderDraftTexts() {
  const d = state.draft;
  if (!d) return;
  const label = d.index < 0 ? t('song.new', { n: state.levels.length + 1 }) : t('song.edit', { n: d.index + 1 });
  $('song-kicker').textContent = label;
  $('speed-kicker').textContent = label;
  renderStars();
  $('speed-done').textContent = t(d.index < 0 ? 'speed.add' : 'speed.save');
}

function openDraft() {
  const d = state.draft;
  renderDraftTexts();
  $('song-file').textContent = `${d.name} · ${fmtSize(d.size)}`;
  $('song-name').value = d.title;
  $('song-artist').value = d.artist;
  $('song-charter').value = d.charter;
  // Lo que saldrá si se deja vacío
  $('song-artist').placeholder = $('song-charter').placeholder = state.author || 'Funky Maker';
  $('song-more').open = !!(d.index >= 0 && (d.artist || d.charter || d.stars !== null));
  $('song-next').disabled = !d.title.trim();
  setSpeed(d.speed);
  show('song');
}

$('song-name').addEventListener('input', () => {
  if (state.draft) state.draft.title = $('song-name').value;
  $('song-next').disabled = !$('song-name').value.trim();
});
// Créditos y estrellas (opcional)
$('song-artist').addEventListener('input', () => { if (state.draft) state.draft.artist = $('song-artist').value.trim(); });
$('song-charter').addEventListener('input', () => { if (state.draft) state.draft.charter = $('song-charter').value.trim(); });

function renderStars() {
  const d = state.draft;
  if (!d) return;
  const n = d.stars ?? d.autoStars;
  $('stars-num').textContent = n ? `★ ${n}` : '★';
  $('stars-mode').textContent = t(d.stars === null ? 'song.starsAuto' : 'song.starsOwn');
  $('stars-less').disabled = !!n && n <= 1;
  $('stars-more').disabled = n >= 15;
}
function changeStars(by) {
  const d = state.draft;
  if (!d) return;
  const n = Math.max(1, Math.min(15, ((d.stars ?? d.autoStars) || 3) + by));
  d.stars = n === d.autoStars ? null : n;
  renderStars();
}
$('stars-less').addEventListener('click', () => changeStars(-1));
$('stars-more').addEventListener('click', () => changeStars(1));

$('song-name').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('song-next').disabled) $('song-next').click(); });
$('song-next').addEventListener('click', () => {
  $('song-name').blur();
  show('speed');
});

$('speed-done').addEventListener('click', () => {
  const d = state.draft;
  if (!d) return show('levels');
  const { index, ...lv } = d;
  lv.title = d.title.trim();
  if (index < 0) state.levels.push(lv);
  else state.levels[index] = lv;
  state.draft = null;
  // Volver a la entrada "levels" del historial: así "atrás" desde la carpeta va al paso 3.
  history.go(-2);
});

// --- Velocidad + vista previa ------------------------------------------------------------

function setSpeed(s) {
  s = Math.max(1, Math.min(4, Math.round(s * 100) / 100));
  if (state.draft) state.draft.speed = s;
  $('speed-num').textContent = s.toFixed(2).replace(/0$/, '');
  $('speed-range').value = s;
  document.querySelectorAll('#presets button').forEach((b) => {
    b.classList.toggle('sel', Math.abs(fmToFnf(Number(b.dataset.fm)) - s) < 0.001);
  });
}
document.querySelectorAll('#presets button').forEach((b) => b.addEventListener('click', () => setSpeed(fmToFnf(Number(b.dataset.fm)))));
$('speed-range').addEventListener('input', (e) => setSpeed(Number(e.target.value)));

// Flechas de Funky Maker (skin por defecto): una flecha blanca que apunta hacia
// arriba, teñida con el color de la columna y girada; receptores en gris (#888888)
// que se tiñen al pulsar; sombra negra al 70 % y cola de nota larga.
const FM_COLORS = ['#ca4e9d', '#00fffe', '#10fa05', '#fc3844'];
const FM_ANGLES = [-Math.PI / 2, Math.PI, 0, Math.PI / 2];
const RECEPTOR_IDLE = '#888888';
const TAIL_END = 46; // sliceEnd de la cola (px del sprite)

function loadImg(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}

/** Copia de [img] multiplicada por [color] (como modulate en Godot), conservando su alfa. */
function tinted(img, color, alpha = 1) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.globalAlpha = alpha;
  x.drawImage(img, 0, 0);
  return c;
}

function mixWhite(hex, k) {
  const v = parseInt(hex.slice(1), 16);
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => Math.round(c + (255 - c) * k));
  return `rgb(${ch.join(',')})`;
}

let sprites = null;
async function loadSprites() {
  if (sprites) return sprites;
  const [arrow, tail] = await Promise.all([
    loadImg(new URL('../../assets/fm/spr_default_arrows_0.png', import.meta.url).href),
    loadImg(new URL('../../assets/web/tail.png', import.meta.url).href),
  ]);
  const black = document.createElement('canvas');
  black.width = arrow.width;
  black.height = arrow.height;
  const bx = black.getContext('2d');
  bx.drawImage(arrow, 0, 0);
  bx.globalCompositeOperation = 'source-in';
  bx.fillStyle = 'rgba(0,0,0,0.7)';
  bx.fillRect(0, 0, black.width, black.height);
  sprites = {
    size: arrow.width,
    note: FM_COLORS.map((c) => tinted(arrow, c)),
    pressed: FM_COLORS.map((c) => tinted(arrow, mixWhite(c, 0.3))),
    idle: tinted(arrow, RECEPTOR_IDLE),
    shadow: black,
    tail: FM_COLORS.map((c) => tinted(tail, c)),
    tailW: tail.width,
    tailH: tail.height,
  };
  return sprites;
}

// Patrón de notas (en beats) que se repite
const PATTERN = (() => {
  const out = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < 16; b += 0.5) {
    if (rnd() < 0.78) out.push({ beat: b, col: Math.floor(rnd() * 4), hold: rnd() < 0.12 ? 1 + Math.floor(rnd() * 2) : 0 });
  }
  return out;
})();
const PREVIEW_BPM = 130;
let previewRaf = 0;
let previewT0 = 0;
const press = [0, 0, 0, 0]; // tiempo (ms) de la última pulsación de cada columna

function drawPiece(ctx, img, x, y, size, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.restore();
}

/** Cola de nota larga (hacia abajo, upscroll): cuerpo estirado + extremo a su tamaño. */
function drawTail(ctx, sp, col, x, y0, y1, k) {
  const w = sp.tailW * k;
  const endH = Math.min(TAIL_END * k, y1 - y0);
  const bodyH = y1 - y0 - endH;
  const img = sp.tail[col];
  const srcBody = sp.tailH - TAIL_END;
  if (bodyH > 0) ctx.drawImage(img, 0, 0, sp.tailW, srcBody, x - w / 2, y0, w, bodyH);
  if (endH > 0) ctx.drawImage(img, 0, sp.tailH - TAIL_END, sp.tailW, TAIL_END, x - w / 2, y1 - endH, w, endH);
}

function previewFrame(now) {
  previewRaf = requestAnimationFrame(previewFrame);
  const sp = sprites;
  const cv = $('preview');
  if (!sp) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(cv.clientWidth * dpr);
  const h = Math.round(cv.clientHeight * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, w, h);
  // FNF a 720 px de alto: 0.45 px por ms y velocidad; la vista es una pantalla escalada.
  const scale = h / 720;
  const speed = state.draft ? state.draft.speed : DEFAULT_SPEED;
  const pxPerMs = 0.45 * speed * scale;
  const size = Math.min(110 * scale * 1.15, w / 5);
  const k = size / sp.size; // escala del sprite (260 px)
  const gap = size * 1.06;
  const x0 = w / 2 - gap * 1.5;
  const strumY = h * 0.15;
  const shadowY = 20 * k;
  const beatMs = 60000 / PREVIEW_BPM;
  const loopMs = 16 * beatMs;
  const t = (now - previewT0) % loopMs;
  const visible = [];
  const holding = [false, false, false, false];
  for (let rep = 0; rep < 2; rep++) {
    for (const n of PATTERN) {
      const nt = n.beat * beatMs + rep * loopMs;
      const dt = nt - t;
      const len = n.hold * beatMs;
      if (dt <= 0 && dt > -20) press[n.col] = now;
      if (len > 0 && dt <= 0 && dt + len > 0) holding[n.col] = true;
      if (dt + len < 0) continue;
      const y = strumY + dt * pxPerMs;
      if (y - size > h) continue;
      visible.push({ col: n.col, y, dt, len });
    }
  }
  // Colas (debajo de todo), receptores, y notas encima
  for (const n of visible) {
    if (n.len <= 0) continue;
    const x = x0 + n.col * gap;
    const y0 = Math.max(strumY, n.y);
    const y1 = strumY + (n.dt + n.len) * pxPerMs;
    if (y1 > y0) drawTail(ctx, sp, n.col, x, y0, y1, k);
  }
  for (let c = 0; c < 4; c++) {
    const since = holding[c] ? 0 : now - press[c];
    const p = since < 140 ? 1 - since / 140 : 0;
    const bs = 1 - 0.1 * p;
    const x = x0 + c * gap;
    drawPiece(ctx, sp.shadow, x, strumY + shadowY * bs, size * bs, FM_ANGLES[c]);
    drawPiece(ctx, p > 0.05 ? sp.pressed[c] : sp.idle, x, strumY, size * bs, FM_ANGLES[c]);
  }
  for (const n of visible) {
    if (n.dt <= 0) continue;
    const x = x0 + n.col * gap;
    drawPiece(ctx, sp.shadow, x, n.y + shadowY, size, FM_ANGLES[n.col]);
    drawPiece(ctx, sp.note[n.col], x, n.y, size, FM_ANGLES[n.col]);
  }
}

function startPreview() {
  if (previewRaf) return;
  loadSprites().catch(() => {});
  previewT0 = performance.now() - 2000;
  previewRaf = requestAnimationFrame(previewFrame);
}
function stopPreview() {
  if (previewRaf) cancelAnimationFrame(previewRaf);
  previewRaf = 0;
}

// --- Paso 5: aspecto ---------------------------------------------------------------------

const look = createLook({ $, state, toast, env: () => ({ decodeImage, yield: yieldUI }) });
$('look-next').addEventListener('click', () => show('export'));

// --- Paso 6: exportar --------------------------------------------------------------------

function renderSummary() {
  $('sum-name').textContent = state.name;
  $('sum-mode').textContent = t(state.mode === 'freeplay' ? 'export.freeplay' : 'export.week');
  $('sum-diff').textContent = t('diff.' + (state.difficulty || 'normal') + 'Name');
  $('sum-levels').textContent = state.levels.length === 1 ? state.levels[0].title : t('export.nLevels', { n: state.levels.length });
  $('sum-look').textContent = t(look.isCustom() ? 'look.custom' : 'look.auto');
}

let result = null; // datos del último mod creado { size, songs, secs, warns, mode }
function renderDone() {
  if (!result) return;
  const r = result;
  $('download').textContent = t('done.download', { size: fmtSize(r.size) });
  $('done-info').textContent = t(r.songs === 1 ? 'done.info1' : 'done.infoN', { n: r.songs, s: r.secs });
  $('done-warn').hidden = !r.warns;
  $('done-warn').textContent = r.warns ? t('done.warns', { n: r.warns }) : '';
  $('howto-where').textContent = t(r.mode === 'freeplay' ? 'done.how3freeplay' : 'done.how3week');
}

function log(msg, cls = '') {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = msg;
  $('log').append(line);
  $('log').scrollTop = $('log').scrollHeight;
}

let lastFrac = 0;
function setProgress(frac, text) {
  if (frac === undefined) frac = lastFrac;
  lastFrac = frac;
  const f = Math.max(0, Math.min(1, frac));
  $('ring-val').style.strokeDashoffset = String(326.7 * (1 - f));
  $('ring-pct').textContent = Math.round(f * 100) + '%';
  if (text) $('work-status').textContent = text;
}

// Entorno del navegador para el núcleo
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

async function loadAsset(path) {
  const r = await fetch(new URL('../../assets/' + path, import.meta.url));
  if (!r.ok) throw new Error(t('err.asset', { path }));
  return new Uint8Array(await r.arrayBuffer());
}

/** Imágenes que no son PNG (JPEG, WebP, GIF...) con el decodificador del navegador. */
async function decodeImage(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: d.width, height: d.height, data: new Uint8Array(d.data.buffer) };
}

async function decodeAudio(bytes, ext) {
  if (ext === 'wav') {
    try {
      return decodeWav(bytes);
    } catch (e) {
      // WAV comprimido u otro formato: que lo intente el navegador
    }
  }
  const ctx = new OfflineAudioContext(2, 1, 44100);
  const buf = await ctx.decodeAudioData(bytes.slice().buffer);
  const channels = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c));
  return { sampleRate: buf.sampleRate, channels };
}

async function encodeOgg(bytes, ext, progress) {
  const pcm = await decodeAudio(bytes, ext);
  const wasm = new URL('../../vendor/ogg.wasm', import.meta.url).href;
  return encodeOggVorbis(globalThis.WasmMediaEncoder.createEncoder, wasm, pcm, progress, yieldUI);
}

$('build').addEventListener('click', async () => {
  if (state.busy || !state.levels.length) return;
  state.busy = true;
  $('log').textContent = '';
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = null;
  setProgress(0, t('work.start'));
  show('work');
  let wakeLock = null;
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch (e) { /* no pasa nada */ }
  const n = state.levels.length;
  try {
    if (!curves) curves = JSON.parse(new TextDecoder().decode(await loadAsset('fm/curves.json')));
    const options = {
      title: state.name,
      author: state.author,
      mode: state.mode || 'week',
      difficulty: state.difficulty || 'normal',
      intro: true,
      arrowStyle: $('opt-fm-arrows').checked ? 'fm' : 'fnf',
      pillarbox: $('opt-pillarbox').checked,
      art: await look.art(),
    };
    const inputs = state.levels.map((l) => ({ name: l.name, bytes: l.bytes, title: l.title, scrollSpeed: l.speed, artist: l.artist, charter: l.charter, stars: l.stars ?? undefined }));
    let current = 0;
    const env = {
      loadAsset, curves, decodeImage, encodeOgg, renderTitle,
      yield: yieldUI,
      log: (m, kind) => {
        log(m);
        let text = m.replace(/^\[[^\]]*\]\s*/, '');
        if (kind === 'done') text = t('work.levelDone');
        setProgress(undefined, (n > 1 ? t('work.levelOf', { i: current + 1, n }) : '') + text);
      },
      warn: (m) => log(t('work.warn') + m, 'warn'),
      progress: (i, f) => {
        current = i;
        setProgress((i + f) / n * 0.97);
      },
    };
    const t0 = performance.now();
    const res = await convertToMod(inputs, options, env);
    setProgress(1, t('work.done'));
    const blob = new Blob([res.zip], { type: 'application/zip' });
    lastUrl = URL.createObjectURL(blob);
    $('download').href = lastUrl;
    $('download').download = res.fileName;
    result = {
      size: res.zip.length,
      songs: res.report.songs.length,
      secs: ((performance.now() - t0) / 1000).toFixed(1),
      warns: res.report.warnings.length,
      mode: options.mode,
    };
    renderDone();
    state.busy = false;
    show('done');
  } catch (e) {
    console.error(e);
    log(t('work.error') + (e && e.message ? e.message : e), 'err');
    $('error-text').textContent = e && e.message ? e.message : String(e);
    state.busy = false;
    show('error');
  } finally {
    state.busy = false;
    try { await wakeLock?.release(); } catch (e) { /* nada */ }
    updateBar();
  }
});

$('restart').addEventListener('click', () => {
  state.levels = [];
  state.draft = null;
  state.name = '';
  state.author = '';
  state.mode = '';
  state.difficulty = '';
  look.reset();
  $('mod-name').value = '';
  $('mod-author').value = '';
  $('name-next').disabled = true;
  document.querySelectorAll('.option').forEach((o) => o.classList.remove('sel'));
  show('name', { back: true });
});

window.addEventListener('beforeunload', (e) => {
  if (state.busy || state.levels.length) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// --- Idioma ------------------------------------------------------------------------------

/** Pone los textos fijos de [root] (atributos data-i18n*) en el idioma actual. */
function translate(root) {
  root.querySelectorAll('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((e) => { e.innerHTML = t(e.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-ph]').forEach((e) => { e.placeholder = t(e.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-aria]').forEach((e) => e.setAttribute('aria-label', t(e.dataset.i18nAria)));
}

function applyLang(lang) {
  setLang(lang);
  document.documentElement.lang = getLang();
  document.title = t('page.title');
  $('langs').setAttribute('aria-label', t('lang'));
  document.querySelectorAll('#langs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === getLang())));
  translate(document);
  // Textos que dependen del estado
  renderLevels();
  renderDraftTexts();
  renderSummary();
  renderDone();
  look.render();
}

/** Idioma guardado; si no, el del dispositivo; si no es uno de los tres, inglés (como la app). */
function initialLang() {
  try {
    const saved = localStorage.getItem('fm-lang');
    if (LANGS.includes(saved)) return saved;
  } catch (e) { /* almacenamiento bloqueado */ }
  for (const l of navigator.languages || [navigator.language || '']) {
    const code = l.slice(0, 2).toLowerCase();
    if (LANGS.includes(code)) return code;
  }
  return 'en';
}

document.querySelectorAll('#langs button').forEach((b) => b.addEventListener('click', () => {
  applyLang(b.dataset.lang);
  try { localStorage.setItem('fm-lang', b.dataset.lang); } catch (e) { /* nada */ }
}));

// Arranque
applyLang(initialLang());
screens.get('home').classList.add('active');
updateBar();
