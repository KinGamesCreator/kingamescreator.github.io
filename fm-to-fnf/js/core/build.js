// Convierte uno o varios niveles de Funky Maker en un mod de Friday Night Funkin'
// (v0.8.x, Polymod). Todo en memoria: devuelve los bytes del ZIP.
//
// Estructura del ZIP (una carpeta lista para soltar en "mods/"):
//   <modId>/_polymod_meta.json, _polymod_icon.png
//   <modId>/data/levels/<modId>.json                  semana con todas las canciones
//   <modId>/images/storymenu/titles/<modId>.png       título de la semana
//   <modId>/images/storymenu/backgrounds|props/...    fondo y personajes de la semana (appearance.js)
//   <modId>/scripts/modules/<modId>.hxc               pantalla de muerte (runtime.js)
//   <modId>/data/songs/<sid>/<sid>-metadata.json      metadatos (BPM, personajes, escenario)
//   <modId>/data/songs/<sid>/<sid>-chart.json         notas
//   <modId>/songs/<sid>/Inst.ogg                      música
//   <modId>/data/stages/<sid>.json                    escenario vacío (lo dibuja el script)
//   <modId>/scripts/stages/<sid>.hxc                  runtime de Funky Maker (runtime.js)
//   <modId>/data/fm/<sid>.json                        datos del nivel para el runtime
//   <modId>/images/fm/<sid>/<n>.png + .xml            atlas Sparrow de los sprites
//   <modId>/data/characters/<sid>-o.json              rival invisible (solo icono)
//   <modId>/images/icons/icon-<sid>-o.png             icono de la barra / menús
//   <modId>/images/freeplay/icons/<sid>-opixel.png    icono pixelado de Freeplay
//   <modId>/data/notestyles/<modId>-skinN.json + scripts/notekinds/<modId>.hxc  flechas de Funky Maker
import { t } from './i18n.js';
import { zipSync, strToU8, strFromU8, unzipSync } from '../../vendor/fflate.js';
import { openArchive, upgradeLevel, readLevel, upgradeGuiProps, DATA_VERSION } from './level.js';
import { buildSpriteSet } from './atlas.js';
import { decodePng, encodePng } from './png.js';
import { createImage, crop, blit, fitInto, resizeNearest, tintRotate, decodeImage } from './image.js';
import { makeStageScript, makeNoteKindScript, makeGameOverScript } from './runtime.js';
import { openScene, extendBackground, propSheet, propData, starsFromLines, accentColor, DEFAULT_COLOR } from './appearance.js';
import { oggDuration } from './audio.js';

export const CONVERTER_VERSION = '1.2.0';
const GENERATED_BY = 'Funky Maker -> FNF converter ' + CONVERTER_VERSION;

/** Colores de columna de las flechas de Funky Maker (izquierda, abajo, arriba, derecha). */
const ARROW_COLORS = ['#ca4e9d', '#00fffe', '#10fa05', '#fc3844'];
/** Giros (cuartos de vuelta en sentido horario) de la flecha base, que apunta hacia arriba. */
const ARROW_TURNS = [3, 2, 0, 1];
const DIRS = ['Left', 'Down', 'Up', 'Right'];
const SKIN_NAMES = ['normal', 'peligro', 'objetivo', 'barra'];

/** Dificultades de FNF. El Modo Historia solo muestra las tres primeras. */
export const STORY_DIFFICULTIES = ['easy', 'normal', 'hard'];
export const DIFFICULTIES = [...STORY_DIFFICULTIES, 'erect', 'nightmare'];

export const DEFAULT_OPTIONS = {
  title: '',
  author: '',
  description: '',
  scrollSpeed: 2.1,
  /** 'week': semana en el Modo Historia (y Freeplay); 'freeplay': solo en Freeplay. */
  mode: 'week',
  /** Dificultad de FNF en la que salen las canciones (ver DIFFICULTIES). */
  difficulty: 'normal',
  /** Intro "Made with Funky Maker" al entrar a cada canción. */
  intro: true,
  /** 'fnf': solo las flechas especiales usan el estilo de Funky Maker; 'fm': todas. */
  arrowStyle: 'fnf',
  /** Niveles verticales con bandas negras (2:3) en vez de ocupar la pantalla 16:9. */
  pillarbox: true,
  pngLevel: 6,
  /**
   * Aspecto en los menús; lo que falte se genera a partir del primer nivel:
   * { bg: imagen 1280x400 | '#color', props: SceneArt.layout(), title: imagen, icon: imagen }
   */
  art: {},
};

// --- Utilidades -------------------------------------------------------------------------

/** Hash corto y estable (FNV-1a de 32 bits) en hexadecimal. */
export function shortHash(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const bytes = typeof p === 'string' ? strToU8(p) : p;
    if (!bytes) continue;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

/** Identificador válido para FNF: minúsculas, números y guiones. */
export function slugify(s, fallback = 'nivel') {
  const out = String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return out || fallback;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hexColor(h) {
  const v = parseInt(h.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function round(v, k = 5) {
  const m = 10 ** k;
  return Math.round(v * m) / m;
}

/** Los Ogg con Vorbis se copian tal cual; el resto se convierte. */
function isOggVorbis(bytes) {
  if (!bytes || bytes.length < 36) return false;
  if (bytes[0] !== 0x4f || bytes[1] !== 0x67 || bytes[2] !== 0x67 || bytes[3] !== 0x53) return false;
  const tag = String.fromCharCode(...bytes.subarray(28, 35));
  return tag === '\x01vorbis';
}

class ModWriter {
  constructor(root, pngLevel) {
    this.root = root;
    this.files = new Map();
    this.pngLevel = pngLevel;
  }
  bytes(path, data) { this.files.set(this.root + '/' + path, data); }
  text(path, s) { this.bytes(path, strToU8(s)); }
  json(path, v) { this.text(path, JSON.stringify(v, null, 2)); }
  /** JSON compacto (datos grandes del runtime). */
  jsonMin(path, v) { this.text(path, JSON.stringify(v)); }
  png(path, img) { this.bytes(path, encodePng(img.width, img.height, img.data, this.pngLevel)); }
}

/**
 * Empaqueta los archivos en un ZIP (PNG/OGG sin recomprimir). Se escribe con CRC y
 * tamaños en la cabecera local (sin "data descriptor"): el ZIP en streaming de
 * fflate daba "Headers Error" en 7-Zip.
 */
export async function zipFiles(files) {
  const tree = {};
  const mtime = new Date();
  for (const [path, data] of files) {
    const stored = /\.(png|ogg|mp3)$/i.test(path);
    tree[path] = [data, { level: stored ? 0 : 6, mtime }];
  }
  return zipSync(tree);
}

// --- Sprites -> atlas Sparrow + datos del runtime ----------------------------------------

/**
 * Escribe las páginas del atlas como PNG + XML Sparrow. Cada fotograma distinto
 * (región + margen) es un SubTexture "f<n>" con frameX/frameY = recorte, así
 * mide lo mismo que el fotograma original de Funky Maker.
 * Devuelve los "packs" (sprites) en el formato que lee el runtime.
 */
function writeSprites(w, set, sid, bpm) {
  const subs = set.pages.map(() => []);
  const subIndex = new Map();
  const frameName = (regionIdx, fx, fy, fw, fh) => {
    const r = set.regions[regionIdx];
    const k = r.k;
    const key = regionIdx + ':' + fx + ':' + fy + ':' + fw + ':' + fh;
    let name = subIndex.get(key);
    if (name === undefined) {
      const list = subs[r.page];
      name = 'f' + list.length;
      list.push({
        name, x: r.x, y: r.y, w: r.w, h: r.h,
        fx: -Math.round(fx * k), fy: -Math.round(fy * k),
        fw: Math.max(r.w, Math.round(fw * k)), fh: Math.max(r.h, Math.round(fh * k)),
      });
      subIndex.set(key, name);
    }
    return [r.page, name, k];
  };
  const packNames = Object.keys(set.sprites).sort();
  const packIndex = new Map(packNames.map((n, i) => [n, i]));
  const packs = packNames.map((name) => ({
    name,
    a: set.sprites[name].animations.map((a) => {
      const count = Math.max(1, a.frames.length);
      const fps = a.speed.mode === 'fps' ? a.speed.value : (count * bpm / 60) / Math.max(0.0001, a.speed.value);
      const frames = a.frames.map((f) => {
        if (f.region === null || f.region === undefined || set.regions[f.region] === undefined) {
          if (set.empty < 0) return [0, '', 1];
          return frameName(set.empty, 0, 0, a.frameWidth, a.frameHeight);
        }
        return frameName(f.region, f.x, f.y, a.frameWidth, a.frameHeight);
      });
      return {
        n: count, fps: round(fps, 6), loop: a.loop, sc: a.scale,
        ox: a.origin.x, oy: a.origin.y, aa: a.filter !== 'nearest',
        fw: a.frameWidth, fh: a.frameHeight, f: frames,
      };
    }),
  }));
  const pagePaths = [];
  for (let p = 0; p < set.pages.length; p++) {
    const page = set.pages[p];
    w.bytes(`images/fm/${sid}/${p}.png`, page.png);
    const lines = subs[p].map((s) =>
      `  <SubTexture name="${s.name}" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" frameX="${s.fx}" frameY="${s.fy}" frameWidth="${s.fw}" frameHeight="${s.fh}"/>`);
    w.text(`images/fm/${sid}/${p}.xml`,
      `<?xml version="1.0" encoding="utf-8"?>\n<TextureAtlas imagePath="${p}.png">\n${lines.join('\n')}\n</TextureAtlas>\n`);
    pagePaths.push(`fm/${sid}/${p}`);
  }
  return { packs, packIndex, pagePaths };
}

/** Dibuja un fotograma de un sprite (tamaño original del fotograma) a partir del atlas. */
function renderFrame(set, pageCache, spriteName, anim, frame) {
  const s = set.sprites[spriteName];
  if (!s || !s.animations[anim]) return null;
  const a = s.animations[anim];
  const f = a.frames[Math.min(frame, a.frames.length - 1)];
  const out = createImage(a.frameWidth, a.frameHeight);
  if (!f || f.region === null || f.region === undefined) return out;
  const r = set.regions[f.region];
  if (!r) return out;
  if (!pageCache.has(r.page)) pageCache.set(r.page, decodePng(set.pages[r.page].png));
  const piece = crop(pageCache.get(r.page), r.x, r.y, r.w, r.h);
  // Las regiones reducidas (k < 1) se pintan a su tamaño reducido escaladas de vuelta.
  if (r.k !== 1) {
    const big = resizeNearest(piece, Math.max(1, Math.round(r.w / r.k)), Math.max(1, Math.round(r.h / r.k)));
    blit(out, big, f.x, f.y);
  } else {
    blit(out, piece, f.x, f.y);
  }
  return out;
}

// --- Eventos y action packs -----------------------------------------------------------

function makeTransitionSpeed(bpm) {
  return (p, timeKey = 'transitionTime', unitKey = 'transitionTimeUnit') => {
    const t = num(p[timeKey], 0);
    // "beats" = beats reales (60/bpm s = 3600/bpm frames), formato de nivel 5
    const unit = String(p[unitKey] ?? 'seconds') === 'seconds' ? 60 : 3600 / Math.max(1, bpm);
    return 1 / Math.max(0.0001, unit * t);
  };
}

const PH_OPS = { add: 0, remove: 1, set: 2 };

/** Traduce una acción de Funky Maker al formato compacto del runtime (null = se ignora). */
function encodeAction(action, ctx) {
  const p = action && typeof action.props === 'object' && action.props ? action.props : {};
  const ts = ctx.transitionSpeed;
  const obj = Math.trunc(num(p.object, -1));
  switch (String(action?.type ?? '')) {
    case 'ScreenFlash':
      return { y: 'F', sp: ts(p, 'duration', 'timeUnit'), a: num(p.alpha, 1), r: num(p.color_r, 255), g: num(p.color_g, 255), b: num(p.color_b, 255) };
    case 'CameraShake':
      return {
        y: 'S', tu: String(p.timeUnit ?? 'seconds') === 'seconds' ? 1 / 60 : Math.max(1, ctx.bpm) / 3600,
        st: num(p.strength, 0), n: num(p.shakes, 0), d: num(p.delay, 0),
      };
    case 'CameraSet':
      return { y: 'C', m: p.mode === 'focus' ? 1 : 0, tg: Math.trunc(num(p.target, 0)), e: ctx.curve(p.easingType), sp: ts(p) };
    case 'BarIconChange': {
      const pk = ctx.pack(p.sprite);
      if (pk < 0) return null; // Funky Maker lo ignora si el sprite no existe
      return { y: 'I', tg: Math.trunc(num(p.target, 0)), p: pk };
    }
    case 'ObjectSpriteSet':
      return { y: 'SS', o: obj, p: ctx.pack(p.sprite) };
    case 'ObjectChartChange':
      return { y: 'CC', o: obj, s: Math.trunc(num(p.strumLine, -1)) };
    case 'ObjectAnimationSet':
      return { y: 'AN', o: obj, an: Math.trunc(num(p.anim, 0)) };
    case 'ObjectVisibilitySet':
      return { y: 'VI', o: obj, v: p.value === undefined ? true : !!p.value };
    case 'ObjectOpacitySet':
      return { y: 'OP', o: obj, v: num(p.value, 1), tt: num(p.transitionTime, 0), sp: ts(p) };
    case 'PlayerHealth': {
      const op = PH_OPS[String(p.operation ?? '')];
      return { y: 'PH', op: op === undefined ? 3 : op, v: num(p.value, 0), mh: num(p.minHealth, 0) };
    }
    case 'RunActionPack':
      return { y: 'RP', pk: Math.trunc(num(p.actionPack, -1)) };
    case 'GUI': {
      const g = upgradeGuiProps(p);
      const on = (v) => (v === undefined || !!v ? 1 : 0);
      return {
        y: 'GUI', t: [on(g.playerArrows), on(g.enemyArrows), on(g.healthBar)],
        tt: num(g.transitionTime, 0), sp: ts(g), e: ctx.curve(g.easingType),
      };
    }
    case 'ObjectSwapPosesSet':
      return { y: 'SW', o: obj, v: p.value === undefined ? true : !!p.value };
    case 'ObjectBlendColor':
      return { y: 'BC', o: obj, r: num(p.color_r, 255), g: num(p.color_g, 255), b: num(p.color_b, 255) };
    case 'CameraZoom':
      return { y: 'CZ', v: num(p.value, 1), tt: num(p.transitionTime, 0), sp: ts(p), e: ctx.curve(p.easingType) };
    case 'ObjectPositionSet':
      return { y: 'PS', o: obj, tr: Math.trunc(num(p.transform, 0)), tt: num(p.transitionTime, 0), sp: ts(p), e: ctx.curve(p.easingType) };
    default:
      ctx.warn(t('core.badAction', { type: action?.type }));
      return null;
  }
}

/** [regeneración, puntuación, cambia la vida, quita vida] de cada action pack (GameplayEvents). */
function packFlags(actions) {
  let regen = true, score = true, has = false, dmg = false;
  for (const a of actions) {
    if (a?.type !== 'PlayerHealth') continue;
    const p = a.props || {};
    has = true;
    regen = false;
    const op = String(p.operation ?? '');
    if (op === 'remove') score = false;
    if (op === 'remove' || (op === 'set' && num(p.value, 1) === 0)) dmg = true;
  }
  return [regen, score, has, dmg];
}

// --- Un nivel -----------------------------------------------------------------------------

async function convertLevel(input, w, opts, env, modId, report) {
  const log = (m, kind) => env.log?.(`[${input.name}] ${m}`, kind);
  const warn = (m) => {
    report.warnings.push(`${input.name}: ${m}`);
    env.warn?.(`[${input.name}] ${m}`);
  };
  const stepProgress = (a, b) => (t) => env.progress?.(input.index, a + (b - a) * t);

  log(t('core.open'));
  const fs = openArchive(input.bytes);
  const steps = await upgradeLevel(fs, env);
  if (steps.length) log(t('core.upgraded', { steps: steps.join(', ') }));
  const dv = Number(fs.json('data.json')?.version ?? 0);
  if (dv > DATA_VERSION) warn(t('core.newer', { v: dv }));
  const level = readLevel(fs);
  const meta = level.meta || {};
  const title = String(input.title || meta.name || input.name.replace(/\.[^.]+$/, '')).trim() || t('core.untitled');
  const sid = 'fm' + shortHash(fs.get('data.json'), fs.get('events.json'), fs.get('scene.json'), title) + '-' + slugify(title);
  const opponent = sid + '-o';
  const bpm = level.bpm;
  report.songs.push({ id: sid, title });

  // Sprites
  log(t('core.sprites'));
  const set = await buildSpriteSet(fs, level, { ...env, warn: (m) => warn(m), pngLevel: opts.pngLevel }, stepProgress(0.05, 0.6));
  const { packs, packIndex, pagePaths } = writeSprites(w, set, sid, bpm);
  const packOf = (name) => {
    const i = packIndex.get(String(name ?? '').toLowerCase());
    return i === undefined ? -1 : i;
  };

  // Escena
  const sc = level.scene;
  const objs = (sc.objects || []).map((o, i) => {
    const trs = Array.isArray(o.transform) && o.transform.length ? o.transform : [{}];
    const c = o.color || {};
    const p = packOf(o.spr);
    if (p < 0 && o.spr) warn(t('core.badSprite', { i, spr: o.spr }));
    return {
      tr: trs.map((t) => [
        num(t?.position?.x), num(t?.position?.y),
        num(t?.scale?.x, 1), num(t?.scale?.y, 1),
        num(t?.scrollFactor?.x, 1), num(t?.scrollFactor?.y, 1),
      ]),
      s: Math.trunc(num(o.strumLine, -1)),
      v: o.visible === undefined ? true : !!o.visible,
      o: num(o.opacity, 1),
      fx: !!o.fixed,
      sw: !!o.swap_poses_lr,
      ah: !!o.aboveHUD,
      c: [Math.trunc(num(c.r, 255)), Math.trunc(num(c.g, 255)), Math.trunc(num(c.b, 255))],
      p,
    };
  });
  const cams = (sc.cameras || []).map((c) => [num(c?.position?.x, 540), num(c?.position?.y, 960), num(c?.scale, 1)]);
  const iconNames = Array.isArray(sc.icons) ? sc.icons : [];
  const icons = [packOf(iconNames[0]), packOf(iconNames[1])];

  // Curvas
  const curveNames = Object.keys(env.curves);
  const curveIndex = new Map(curveNames.map((n, i) => [n, i]));
  const ctx = {
    bpm,
    warn,
    transitionSpeed: makeTransitionSpeed(bpm),
    pack: packOf,
    curve: (name) => curveIndex.get(String(name ?? 'default')) ?? curveIndex.get('default') ?? 0,
  };

  // Eventos
  const actionPacks = (level.events.action_packs || []).map((ap) => (Array.isArray(ap?.actions) ? ap.actions : []));
  const ap = actionPacks.map((list) => list.map((a) => encodeAction(a, ctx)).filter(Boolean));
  const pf = actionPacks.map(packFlags);
  const ev = (level.events.events || [])
    .map((e) => ({ t: num(e?.time, 0), a: (Array.isArray(e?.actions) ? e.actions : []).map((a) => encodeAction(a, ctx)).filter(Boolean) }))
    .filter((e) => e.a.length)
    .sort((a, b) => a.t - b.t);

  // Notas: todas las líneas para el runtime; la 0 (jugador) y la 1 (rival) también a FNF.
  const usedSkins = new Set();
  const lines = level.strumLines.length ? level.strumLines : [[[], [], [], []], [[], [], [], []]];
  const notes = [];
  const chartNotes = [];
  for (let s = 0; s < lines.length; s++) {
    const line = [];
    for (let c = 0; c < 4; c++) {
      const col = (Array.isArray(lines[s]?.[c]) ? lines[s][c] : [])
        .map((n) => ({
          start: num(n?.start, 0), dur: Math.max(0, num(n?.duration, 0)),
          press: Math.trunc(num(n?.props?.onPressEvent, -1)), miss: Math.trunc(num(n?.props?.onMissEvent, -1)),
          skin: Math.trunc(num(n?.props?.skin, 0)),
        }))
        .sort((a, b) => a.start - b.start);
      line.push(col.map((n) => [round(n.start, 6), round(n.dur, 6), n.press, n.miss]));
      if (s <= 1) {
        col.forEach((n, k) => {
          const note = { t: round(n.start * 1000, 3), d: c + (s === 1 ? 4 : 0) };
          if (n.dur > 0) note.l = round(n.dur * 1000, 3);
          const skin = n.skin >= 0 && n.skin <= 3 ? n.skin : 0;
          if (skin > 0 || opts.arrowStyle === 'fm') {
            note.k = `${modId}-skin${skin}`;
            usedSkins.add(skin);
          }
          note.p = [{ n: 'fm', v: k }];
          chartNotes.push(note);
        });
      }
    }
    notes.push(line);
  }
  chartNotes.sort((a, b) => a.t - b.t || a.d - b.d);
  if (lines.length > 2) log(t('core.extraLines', { n: lines.length - 2 }));

  w.jsonMin(`data/fm/${sid}.json`, {
    v: 1, bpm, landscape: !!sc.landscape,
    curves: curveNames.map((n) => env.curves[n]),
    pages: pagePaths, packs: packs.map((p) => ({ a: p.a })),
    objs, cams, icons, notes, ev, ap, pf,
  });

  // Música
  env.progress?.(input.index, 0.65);
  let songLength = 0;
  if (level.music) {
    if (level.musicExt === 'ogg' && isOggVorbis(level.music)) {
      w.bytes(`songs/${sid}/Inst.ogg`, level.music);
      songLength = oggDuration(level.music);
    } else {
      log(t('core.music', { ext: level.musicExt }));
      if (!env.encodeOgg) throw new Error(t('core.noEncoder', { ext: level.musicExt }));
      const res = await env.encodeOgg(level.music, level.musicExt, stepProgress(0.65, 0.95));
      w.bytes(`songs/${sid}/Inst.ogg`, res.ogg);
      songLength = res.duration || 0;
    }
  } else {
    warn(t('core.noMusic'));
  }

  // Metadatos y chart
  const stars = Number.isFinite(input.stars) ? Math.max(0, Math.min(15, Math.round(input.stars))) : starsFromLines(lines);
  const lastNote = chartNotes.reduce((m, n) => Math.max(m, n.t + (n.l || 0)), 0);
  const previewStart = Math.max(0, Math.round(Math.min(lastNote, (songLength || 30) * 1000) * 0.25));
  w.json(`data/songs/${sid}/${sid}-metadata.json`, {
    version: '2.2.4',
    songName: title,
    artist: String(input.artist || opts.author || 'Funky Maker'),
    charter: String(input.charter || opts.author || 'Funky Maker'),
    looped: false,
    offsets: { instrumental: 0, altInstrumentals: {}, vocals: {} },
    playData: {
      album: '',
      previewStart,
      previewEnd: previewStart + 15000,
      songVariations: [],
      difficulties: [opts.difficulty],
      characters: {
        player: 'bf', girlfriend: '', opponent,
        instrumental: '', altInstrumentals: [], opponentVocals: [], playerVocals: [],
      },
      stage: sid,
      noteStyle: 'funkin',
      ratings: { [opts.difficulty]: stars },
    },
    timeFormat: 'ms',
    timeChanges: [{ t: 0, bpm, n: 4, d: 4, bt: [4, 4, 4, 4] }],
    generatedBy: GENERATED_BY,
  });
  w.json(`data/songs/${sid}/${sid}-chart.json`, {
    version: '2.0.0',
    scrollSpeed: { [opts.difficulty]: Number(input.scrollSpeed) || Number(opts.scrollSpeed) || DEFAULT_OPTIONS.scrollSpeed },
    events: [],
    notes: { [opts.difficulty]: chartNotes },
    generatedBy: GENERATED_BY,
  });

  // Escenario + script
  w.json(`data/stages/${sid}.json`, {
    version: '1.0.2',
    name: title,
    cameraZoom: 1,
    props: [],
    characters: {
      bf: { zIndex: 300, position: [989.5, 885], cameraOffsets: [0, 0] },
      dad: { zIndex: 200, position: [335, 885], cameraOffsets: [0, 0] },
      gf: { zIndex: 100, position: [751.5, 787], cameraOffsets: [0, 0] },
    },
  });
  const className = 'FunkyMakerStage_' + sid.replace(/[^a-zA-Z0-9]/g, '_');
  w.text(`scripts/stages/${sid}.hxc`, makeStageScript({
    className, stageId: sid, dataPath: `fm/${sid}`, pillarbox: !!opts.pillarbox,
    intro: opts.intro ? 'fm/intro' : '',
  }));

  // Rival invisible con el icono del nivel
  w.json(`data/characters/${opponent}.json`, {
    version: '1.0.2',
    name: title,
    renderType: 'sparrow',
    assetPath: `fm/${sid}/char`,
    singTime: 8,
    startingAnimation: 'idle',
    healthIcon: { id: opponent, scale: 1, flipX: false, isPixel: false, offsets: [0, 0] },
    offsets: [0, 0],
    cameraOffsets: [0, 0],
    animations: ['idle', 'singLEFT', 'singDOWN', 'singUP', 'singRIGHT'].map((name) => ({ name, prefix: 'blank' })),
  });
  const blank = createImage(1, 1);
  w.png(`images/fm/${sid}/char.png`, blank);
  w.text(`images/fm/${sid}/char.xml`,
    '<?xml version="1.0" encoding="utf-8"?>\n<TextureAtlas imagePath="char.png">\n  <SubTexture name="blank0000" x="0" y="0" width="1" height="1"/>\n</TextureAtlas>\n');

  // Iconos
  const pageCache = new Map();
  const enemyIcon = iconNames[0] ? String(iconNames[0]).toLowerCase() : '';
  const playerIcon = iconNames[1] ? String(iconNames[1]).toLowerCase() : '';
  const iconImg = (name, anim) => {
    const im = renderFrame(set, pageCache, name, anim, 0) || renderFrame(set, pageCache, name, 0, 0);
    return im ? fitInto(im, 150, 150) : null;
  };
  const e0 = iconImg(enemyIcon, 0);
  if (e0) {
    const e1 = iconImg(enemyIcon, 1) || e0;
    const strip = createImage(300, 150);
    blit(strip, e0, 0, 0);
    blit(strip, e1, 150, 0);
    w.png(`images/icons/icon-${opponent}.png`, strip);
    const raw = renderFrame(set, pageCache, enemyIcon, 0, 0);
    w.png(`images/freeplay/icons/${opponent}pixel.png`, fitInto(raw, 32, 32, false));
  }
  if (!report.icon) {
    const pi = iconImg(playerIcon, 0) || e0;
    if (pi) report.icon = pi;
  }
  pageCache.clear();
  report.usedSkins = new Set([...(report.usedSkins || []), ...usedSkins]);
  env.progress?.(input.index, 1);
  log(t('core.levelDone', { objs: objs.length, cams: cams.length, ev: ev.length, notes: chartNotes.length, pages: set.pages.length }), 'done');
}

// --- Flechas de Funky Maker ----------------------------------------------------------------

async function writeNoteSkins(w, modId, skins, env) {
  if (!skins.size) return;
  const kinds = [];
  const size = 260;
  for (const skin of [...skins].sort()) {
    const base = await decodeImage(await env.loadAsset(`fm/spr_default_arrows_${skin}.png`), env);
    const sheet = createImage(size * 4, size);
    const subs = [];
    for (let c = 0; c < 4; c++) {
      const [r, g, b] = hexColor(ARROW_COLORS[c]);
      const img = tintRotate(base, r, g, b, ARROW_TURNS[c]);
      blit(sheet, img, c * size, 0);
      subs.push(`  <SubTexture name="note${DIRS[c]}0000" x="${c * size}" y="0" width="${size}" height="${size}"/>`);
    }
    const style = `${modId}-skin${skin}`;
    w.png(`images/fm/notes/${style}.png`, sheet);
    w.text(`images/fm/notes/${style}.xml`,
      `<?xml version="1.0" encoding="utf-8"?>\n<TextureAtlas imagePath="${style}.png">\n${subs.join('\n')}\n</TextureAtlas>\n`);
    w.json(`data/notestyles/${style}.json`, {
      version: '1.1.0',
      name: `Funky Maker (${SKIN_NAMES[skin]})`,
      author: 'Funky Maker',
      fallback: 'funkin',
      assets: {
        note: {
          assetPath: `fm/notes/${style}`,
          scale: round(110 / size, 4),
          data: {
            left: { prefix: 'noteLeft' }, down: { prefix: 'noteDown' },
            up: { prefix: 'noteUp' }, right: { prefix: 'noteRight' },
          },
        },
      },
    });
    kinds.push({ skin, kind: style, style, description: `Funky Maker: flecha ${SKIN_NAMES[skin]}` });
  }
  const prefix = 'FunkyMaker_' + modId.replace(/[^a-zA-Z0-9]/g, '_');
  w.text(`scripts/notekinds/${modId}.hxc`, makeNoteKindScript({ classPrefix: prefix, kinds }));
}

// --- Título de la semana ------------------------------------------------------------------

async function titleImage(text, env, color) {
  if (env.renderTitle) {
    const img = await env.renderTitle(text, color);
    if (img) return img;
  }
  return createImage(1, 1);
}

/** Nombre y estrellas del nivel sin descomprimir el resto del archivo (stars = 0 si no se sabe). */
export function peekLevel(bytes) {
  const out = { name: '', stars: 0 };
  try {
    const files = unzipSync(bytes, { filter: (f) => /(^|\/)(meta|data)\.json$/.test(f.name) && !f.name.includes('__MACOSX') });
    const read = (name) => {
      const key = Object.keys(files).filter((k) => k.split('/').pop() === name).sort((a, b) => a.length - b.length)[0];
      if (!key) return null;
      try {
        return JSON.parse(strFromU8(files[key]).replace(/^\uFEFF/, ''));
      } catch (e) {
        return null;
      }
    };
    out.name = String(read('meta.json')?.name ?? '').trim();
    out.stars = starsFromLines(read('data.json')?.strumLines);
  } catch (e) { /* no es un zip: ya fallará al convertir */ }
  return out;
}

// --- Aspecto en los menús ------------------------------------------------------------------

/** Completa opts.art con lo generado a partir del primer nivel. */
async function resolveArt(inputs, opts, modTitle, env, report) {
  const art = { ...opts.art };
  const week = opts.mode !== 'freeplay';
  let accent = '#ffffff';
  if ((week && (!art.bg || !art.props || !art.title)) || !art.icon) {
    try {
      const scene = await openScene(inputs[0].bytes, env);
      if (week) {
        const bg = art.bg || await scene.background();
        if (bg && typeof bg !== 'string') accent = accentColor(bg);
        art.bg = bg;
        art.props = art.props || await scene.layout(await scene.defaultChars());
      }
      art.icon = art.icon || await scene.icon();
    } catch (e) {
      // El aspecto es un extra: nunca debe impedir que salga el mod.
      report.warnings.push(t('core.artFail', { e: e.message }));
      env.warn?.(t('core.artFail', { e: e.message }));
    }
  }
  art.bg = art.bg || DEFAULT_COLOR;
  art.props = art.props || [];
  if (week && !art.title) art.title = await titleImage(modTitle, env, accent);
  return art;
}

/** Fondo y personajes de la semana. Devuelve { background, props } para data/levels. */
function writeStory(w, modId, art) {
  let background = art.bg;
  if (typeof background !== 'string') {
    background = `storymenu/backgrounds/${modId}`;
    w.png(`images/${background}.png`, extendBackground(art.bg));
  }
  const props = art.props.map((p, i) => {
    const file = `${modId}-${i}`;
    const sheet = propSheet(p, file);
    w.png(`images/storymenu/props/${file}.png`, sheet.image);
    w.text(`images/storymenu/props/${file}.xml`, sheet.xml);
    return propData(p, i, `storymenu/props/${file}`);
  });
  if (!props.length) {
    // Con la lista vacía, FNF deja en pantalla los personajes de la semana anterior.
    w.png(`images/storymenu/props/${modId}-none.png`, createImage(1, 1));
    props.push({ assetPath: `storymenu/props/${modId}-none`, animations: [] });
  }
  return { background, props };
}

// --- Entrada principal ---------------------------------------------------------------------

/**
 * @param {{name:string, bytes:Uint8Array, title?:string, artist?:string}[]} inputs niveles
 * @param {object} options ver DEFAULT_OPTIONS
 * @param {object} env {
 *   loadAsset(path) -> Promise<Uint8Array>   archivos de assets/
 *   curves: {nombre: number[]}               curvas de suavizado (assets/fm/curves.json)
 *   decodeImage?(bytes) -> {width,height,data}   imágenes que no son PNG
 *   encodeOgg?(bytes, ext, progress) -> {ogg, duration}
 *   renderTitle?(text) -> imagen
 *   log?, warn?, progress?(levelIndex, 0..1), yield?()
 * }
 * @returns {Promise<{zip:Uint8Array, modId:string, fileName:string, report:object}>}
 */
export async function convertToMod(inputs, options, env) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  if (!inputs.length) throw new Error(t('err.noLevels'));
  if (!DIFFICULTIES.includes(opts.difficulty)) throw new Error(t('err.diff', { d: opts.difficulty }));
  if (opts.mode !== 'freeplay' && !STORY_DIFFICULTIES.includes(opts.difficulty)) throw new Error(t('err.diffWeek', { d: opts.difficulty }));
  const firstName = inputs[0].title || peekLevel(inputs[0].bytes).name || inputs[0].name.replace(/\.[^.]+$/, '');
  const modTitle = String(opts.title || (inputs.length === 1 ? firstName : 'Funky Maker Mod')).trim();
  const modId = 'fm-' + slugify(modTitle, 'mod') + '-' + shortHash(...inputs.map((i) => i.name + ':' + i.bytes.length), modTitle);
  const w = new ModWriter(modId, opts.pngLevel);
  const report = { songs: [], warnings: [], icon: null, usedSkins: new Set() };

  for (let i = 0; i < inputs.length; i++) {
    await convertLevel({ ...inputs[i], index: i }, w, opts, env, modId, report);
    if (env.yield) await env.yield();
  }

  await writeNoteSkins(w, modId, report.usedSkins, env);

  // Pantalla de muerte común a todos los niveles (sin personaje concreto)
  w.text(`scripts/modules/${modId}.hxc`, makeGameOverScript({
    className: 'FunkyMakerGameOver_' + modId.replace(/[^a-zA-Z0-9]/g, '_'), moduleId: modId + '-gameover', stageIds: report.songs.map((s) => s.id),
  }));
  for (const n of ['left', 'right', 'text', 'retry']) w.bytes(`images/fm/gameover-${n}.png`, await env.loadAsset(`fm/gameover-${n}.png`));

  const week = opts.mode !== 'freeplay';
  const art = await resolveArt(inputs, opts, modTitle.toUpperCase(), env, report);
  const story = week ? writeStory(w, modId, art) : { props: [], background: DEFAULT_COLOR };

  // Semana con todas las canciones (FNF lista en Freeplay las canciones de las semanas)
  w.json(`data/levels/${modId}.json`, {
    version: '1.0.2',
    name: modTitle.toUpperCase(),
    titleAsset: `storymenu/titles/${modId}`,
    ...story,
    songs: report.songs.map((s) => s.id),
    // Solo Freeplay: la semana existe (Freeplay lista las canciones de las semanas) pero no se ve en el Modo Historia.
    visible: week,
  });
  w.png(`images/storymenu/titles/${modId}.png`, art.title || createImage(1, 1));

  w.json('_polymod_meta.json', {
    title: modTitle,
    description: opts.description || t('mod.desc', { songs: report.songs.map((s) => s.title).join(', ') }),
    contributors: [{ name: opts.author || 'Funky Maker', role: t('mod.author') }],
    homepage: '',
    api_version: '0.8.0',
    mod_version: '1.0.0',
    license: 'CC BY 4.0',
  });
  const icon = art.icon || report.icon;
  if (icon) w.png('_polymod_icon.png', icon);
  else w.bytes('_polymod_icon.png', await env.loadAsset('web/icon.png'));
  if (opts.intro) w.bytes('images/fm/intro.png', await env.loadAsset('fm/intro.png'));

  w.text(t('mod.readmeFile'), [
    t('mod.readmeHead', { title: modTitle, v: CONVERTER_VERSION }),
    '',
    t('mod.readmeInstall', { id: modId }) + ' ' + t(opts.mode === 'freeplay' ? 'mod.whereFreeplay' : 'mod.whereWeek'),
    '',
    t('mod.diff', { d: t(`diff.${opts.difficulty}Name`) }),
    '',
    t('mod.songs'),
    ...report.songs.map((s) => `  - ${s.title} (${s.id})`),
    '',
  ].join('\n'));

  const zip = await zipFiles(w.files);
  delete report.icon;
  report.usedSkins = [...report.usedSkins];
  return { zip, modId, fileName: modId + '.zip', report, files: [...w.files.keys()] };
}
