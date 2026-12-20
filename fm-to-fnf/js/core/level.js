// Lectura de niveles de Funky Maker (.fnmm / .fmp / .fml / .zip) en memoria y
// actualización de formatos antiguos (port de LevelStorage.outdated_status y
// LevelUpgrader del juego).
import { unzipSync, strFromU8, strToU8 } from '../../vendor/fflate.js';
import { decodeImage, crop, createImage, blit, imageFileSize } from './image.js';
import { encodePng } from './png.js';

/** Formato de data.json de Funky Maker 1.12.9 (LevelStorage.DATA_VERSION). */
export const DATA_VERSION = 5;

/** Sistema de archivos virtual: Map ruta -> Uint8Array. */
export class LevelFS {
  constructor(files) {
    this.files = files;
  }
  has(p) { return this.files.has(p); }
  get(p) { return this.files.get(p); }
  set(p, bytes) { this.files.set(p, bytes); }
  remove(p) { this.files.delete(p); }
  json(p) {
    const b = this.files.get(p);
    if (!b) return null;
    try {
      return JSON.parse(strFromU8(b).replace(/^﻿/, ''));
    } catch (e) {
      return null;
    }
  }
  setJson(p, v) { this.files.set(p, strToU8(JSON.stringify(v))); }
  /** Subcarpetas directas de [dir] (ordenadas). */
  dirs(dir) {
    const pre = dir.endsWith('/') ? dir : dir + '/';
    const out = new Set();
    for (const k of this.files.keys()) {
      if (k.startsWith(pre)) {
        const rest = k.slice(pre.length);
        const i = rest.indexOf('/');
        if (i > 0) out.add(rest.slice(0, i));
      }
    }
    return [...out].sort();
  }
  dirExists(dir) {
    const pre = dir.endsWith('/') ? dir : dir + '/';
    for (const k of this.files.keys()) if (k.startsWith(pre)) return true;
    return false;
  }
  move(from, to) {
    if (this.files.has(from)) {
      this.files.set(to, this.files.get(from));
      this.files.delete(from);
    }
  }
}

function safeEntry(name) {
  const parts = [];
  for (const p of name.replace(/\\/g, '/').replace(/^\/+/, '').split('/')) {
    if (!p || p === '.') continue;
    if (p === '..' || p === '__MACOSX') return '';
    parts.push(p);
  }
  if (!parts.length) return '';
  const last = parts[parts.length - 1];
  if (last === '.DS_Store' || last.startsWith('._')) return '';
  return parts.join('/');
}

/** Descomprime el zip del nivel y devuelve un LevelFS con la raíz en la carpeta de data.json. */
export function openArchive(bytes) {
  const raw = unzipSync(bytes);
  const files = new Map();
  for (const name of Object.keys(raw)) {
    if (name.endsWith('/') || name.endsWith('\\')) continue;
    const rel = safeEntry(name);
    if (rel) files.set(rel, raw[name]);
  }
  // Raíz: donde esté data.json (normalmente la raíz del zip)
  if (!files.has('data.json')) {
    let best = null;
    for (const k of files.keys()) {
      if (k.endsWith('/data.json') && (best === null || k.length < best.length)) best = k;
    }
    if (best) {
      const pre = best.slice(0, -'data.json'.length);
      const moved = new Map();
      for (const [k, v] of files) if (k.startsWith(pre)) moved.set(k.slice(pre.length), v);
      return new LevelFS(moved);
    }
  }
  return new LevelFS(files);
}

// --- Actualizador de formatos antiguos ----------------------------------------------

/** Igual que LevelStorage.outdated_status. */
export function outdatedStatus(fs) {
  const data = fs.json('data.json');
  if (data && typeof data === 'object' && 'version' in data) {
    const v = Number(data.version);
    if (v < 2) return 'editor rework';
    if (v < DATA_VERSION) return 'version ' + Math.round(v);
    return 'updated';
  }
  if (!fs.has('data.json')) return 'empty';
  if (!fs.dirExists('sprites')) return fs.has('pfaces.png') ? 'objects' : 'icons';
  if (fs.has('pfaces.png')) return 'icons 2';
  if (fs.has('sprites.json')) return 'sprites fix';
  const dirs = fs.dirs('sprites');
  if (dirs.length > 0 && fs.has('sprites/' + dirs[0] + '/sprite.json')) {
    const spr = fs.json('sprites/' + dirs[0] + '/sprite.json');
    if (spr && Array.isArray(spr.data) && spr.data.length > 0) {
      const first = spr.data[0];
      for (const k of ['spd', 'spd_fps', 'loop', 'bilinear']) if (!(k in first)) return 'sprite data';
    }
  }
  const scene = fs.json('scene.json');
  if (scene && typeof scene === 'object') {
    if (!('cameras' in scene) || !('landscape' in scene)) return 'scene data';
    const objs = scene.objects || [];
    if (objs.length > 0 && !('visible' in objs[0])) return 'scene data';
  }
  if (!data || !('version' in data) || Number(data.version) < 2) return 'editor rework';
  return 'updated';
}

/** Actualiza el nivel paso a paso hasta el formato actual. Devuelve la lista de pasos aplicados. */
export async function upgradeLevel(fs, env) {
  const steps = [];
  for (let guard = 0; guard < 20; guard++) {
    const st = outdatedStatus(fs);
    if (st === 'updated' || st === 'empty') break;
    steps.push(st);
    switch (st) {
      case 'icons': await upIcons(fs, env); break;
      case 'objects': await upObjects(fs); break;
      case 'sprites fix': fs.remove('sprites.json'); break;
      case 'icons 2': await upIconsSprites(fs, env); break;
      case 'sprite data': upSpriteData(fs); break;
      case 'scene data': upSceneData(fs); break;
      case 'editor rework': upEditorRework(fs); break;
      case 'version 2': upVersion2(fs); break;
      case 'version 3': upVersion3(fs); break;
      case 'version 4': upVersion4(fs); break;
      default: throw new Error('Estado de nivel desconocido: ' + st);
    }
  }
  return steps;
}

async function saveStrip(fs, frames, file, env) {
  const imgs = [];
  for (const f of frames) imgs.push(await decodeImage(await env.loadAsset(f), env));
  const w = imgs[0].width, h = imgs[0].height;
  const out = createImage(w * imgs.length, h);
  imgs.forEach((im, i) => blit(out, crop(im, 0, 0, w, h), w * i, 0));
  fs.set(file, encodePng(out.width, out.height, out.data, 6));
}

async function upIcons(fs, env) {
  await saveStrip(fs, ['fm/spr_e_face_none_0.png', 'fm/spr_e_face_none_1.png'], 'efaces.png', env);
  await saveStrip(fs, ['fm/spr_p_face_none_0.png', 'fm/spr_p_face_none_1.png'], 'pfaces.png', env);
}

function spriteEntry(num) {
  return { num, offset: { x: 0, y: 0 }, scale: 1, spd: 1, spd_fps: false };
}

async function upObjects(fs) {
  for (let i = 0; i < 6; i++) fs.move(`p${i}.png`, `sprites/player/${i}.png`);
  for (let i = 0; i < 5; i++) fs.move(`e${i}.png`, `sprites/enemy/${i}.png`);
  fs.move('bg.png', 'sprites/bg/0.png');
  const bgSize = (fs.has('sprites/bg/0.png') && imageFileSize(fs.get('sprites/bg/0.png'))) || { width: 0, height: 0 };
  const spr = fs.json('sprites.json') || {};
  fs.remove('sprites.json');
  const bgScale = Math.max(2160 / Math.max(1, bgSize.width), 1920 / Math.max(1, bgSize.height));
  const player = spr.player || { x: 0, y: 0, scale: { x: 1, y: 1 }, images: [] };
  const enemy = spr.enemy || { x: 0, y: 0, scale: { x: 1, y: 1 }, images: [] };
  fs.setJson('scene.json', {
    objects: [
      { x: 0, y: 0, spr: 'bg', type: 0, scale: { x: bgScale, y: bgScale }, visible: true },
      { x: player.x, y: player.y, type: 1, spr: 'player', scale: player.scale, visible: true },
      { x: enemy.x, y: enemy.y, type: 2, spr: 'enemy', scale: enemy.scale, visible: true },
    ],
  });
  fs.setJson('sprites/player/sprite.json', { data: (player.images || []).map((n) => spriteEntry(Math.trunc(Number(n)))), type: 1 });
  fs.setJson('sprites/enemy/sprite.json', { data: (enemy.images || []).map((n) => spriteEntry(Math.trunc(Number(n)))), type: 1 });
  fs.setJson('sprites/bg/sprite.json', { data: [spriteEntry(1)], type: 2 });
}

async function splitTwo(fs, file, outA, outB, env) {
  if (!fs.has(file)) return;
  let img;
  try {
    img = await decodeImage(fs.get(file), env);
  } catch (e) {
    return;
  }
  const w = Math.floor(img.width / 2);
  const a = crop(img, 0, 0, w, img.height);
  const b = crop(img, w, 0, w, img.height);
  fs.set(outA, encodePng(a.width, a.height, a.data, 6));
  fs.set(outB, encodePng(b.width, b.height, b.data, 6));
}

async function upIconsSprites(fs, env) {
  await splitTwo(fs, 'efaces.png', 'sprites/icon1/0.png', 'sprites/icon1/1.png', env);
  fs.remove('efaces.png');
  await splitTwo(fs, 'pfaces.png', 'sprites/icon2/0.png', 'sprites/icon2/1.png', env);
  fs.remove('pfaces.png');
  for (const icon of ['icon1', 'icon2']) {
    fs.setJson(`sprites/${icon}/sprite.json`, { data: [spriteEntry(1), spriteEntry(1)], type: 3 });
  }
  const scene = fs.json('scene.json') || {};
  scene.icons = ['icon1', 'icon2'];
  fs.setJson('scene.json', scene);
}

function upSpriteData(fs) {
  for (const group of fs.dirs('sprites')) {
    const f = `sprites/${group}/sprite.json`;
    const d = fs.json(f);
    if (!d || typeof d !== 'object') continue;
    for (const s of d.data || []) {
      if (!('spd' in s)) s.spd = 1;
      if (!('spd_fps' in s)) s.spd_fps = false;
      if (!('loop' in s)) s.loop = true;
      if (!('bilinear' in s)) s.bilinear = true;
    }
    fs.setJson(f, d);
  }
}

function upSceneData(fs) {
  const scene = fs.json('scene.json') || {};
  if (!('cameras' in scene)) scene.cameras = [{ x: 540, y: 960, scale: 1 }, { x: 1620, y: 960, scale: 1 }];
  if (!('landscape' in scene)) scene.landscape = false;
  for (const o of scene.objects || []) if (!('visible' in o)) o.visible = true;
  fs.setJson('scene.json', scene);
}

const OLD_EVENTS = {
  flash: 'ScreenFlash', shake: 'CameraShake', camera: 'CameraSet', icon1: 'BarIconChange',
  icon2: 'BarIconChange', changesprite: 'ObjectSpriteSet', changetype: 'ObjectChartChange',
  changeanim: 'ObjectAnimationSet', visible: 'ObjectVisibilitySet',
};

function upEditorRework(fs) {
  upSpriteData(fs);
  const data = fs.json('data.json') || {};
  const nd = { bpm: data.bpm, npb: data.npb, strumLines: [[[], [], [], []], [[], [], [], []]], version: 2 };
  const old = data.notes || [];
  for (let i = 0; i < old.length; i++) {
    for (const n of old[i] || []) {
      const strum = i < 4 ? 1 : 0;
      const row = i > 3 ? i - 4 : i;
      n.props = { onPressEvent: -1, onMissEvent: -1, skin: 0 };
      if (row < 4) nd.strumLines[strum][row].push(n);
    }
  }
  const events = { action_packs: [], events: [] };
  if (fs.has('evt.json')) {
    const evt = fs.json('evt.json') || [];
    let same = [];
    let lastTime = -1;
    for (const e of evt) {
      let props = {};
      const args = e.args || [];
      switch (String(e.type)) {
        case 'flash':
          props = { alpha: 0.4, duration: 0.2, color_r: 255, color_g: 255, color_b: 255, timeUnit: 'seconds' };
          break;
        case 'shake':
          props = { strength: 12, shakes: 2, delay: 0.1, timeUnit: 'seconds' };
          break;
        case 'camera':
          props.mode = args[0] === 'auto' ? 'auto' : 'focus';
          if (args[0] === 'left') props.target = 0;
          else if (args[0] === 'right') props.target = 1;
          else props.target = args[0] === 'auto' ? 0 : Number(args[0]);
          props.transitionTime = 0.83;
          props.transitionTimeUnit = 'seconds';
          props.easingType = 'default';
          break;
        case 'icon1': props = { target: 0, sprite: args[0] }; break;
        case 'icon2': props = { target: 1, sprite: args[0] }; break;
        case 'changesprite': props = { object: Number(args[0]), sprite: args[1] }; break;
        case 'changetype': props = { object: Number(args[0]), strumLine: Number(args[1]) - 1 }; break;
        case 'changeanim': props = { object: Number(args[0]), anim: Number(args[1]) }; break;
        case 'visible': props = { object: Number(args[0]), value: args[1] === 'yes' }; break;
      }
      const action = { type: OLD_EVENTS[String(e.type)] || String(e.type), props };
      if (Number(e.time) !== lastTime) {
        if (same.length > 0 && lastTime !== -1) events.events.push({ time: lastTime, actions: same });
        same = [action];
        lastTime = Number(e.time);
      } else {
        same.push(action);
      }
    }
    if (same.length > 0 && lastTime !== -1) events.events.push({ time: lastTime, actions: same });
    fs.remove('evt.json');
  }
  const scene = fs.json('scene.json') || {};
  for (const o of scene.objects || []) {
    o.strumLine = Number(o.type || 0) - 1;
    delete o.type;
    o.fixed = false;
  }
  fs.setJson('data.json', nd);
  fs.setJson('events.json', events);
  fs.setJson('scene.json', scene);
}

function upVersion2(fs) {
  const scene = fs.json('scene.json') || {};
  const objs = scene.objects || [];
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    const sc = o.scale || { x: 1, y: 1 };
    objs[i] = {
      fixed: o.fixed ?? false,
      transform: [{ position: { x: o.x, y: o.y }, scale: { x: sc.x, y: sc.y } }],
      spr: String(o.spr ?? '').toLowerCase(), color: { r: 255, g: 255, b: 255 }, opacity: 1,
      visible: o.visible ?? true, strumLine: o.strumLine ?? -1,
    };
  }
  const cams = scene.cameras || [];
  for (let i = 0; i < cams.length; i++) {
    const c = cams[i];
    cams[i] = { position: { x: c.x, y: c.y }, scale: c.scale };
  }
  fs.setJson('scene.json', scene);
  const data = fs.json('data.json') || {};
  data.version = 3;
  fs.setJson('data.json', data);
}

function upVersion3(fs) {
  const scene = fs.json('scene.json') || {};
  for (const o of scene.objects || []) for (const t of o.transform || []) t.scrollFactor = { x: 1, y: 1 };
  fs.setJson('scene.json', scene);
  const data = fs.json('data.json') || {};
  data.version = 4;
  fs.setJson('data.json', data);
}

/** Opciones de interfaz del formato viejo ({visible}) -> ActionCatalog.upgrade_gui_props. */
export function upgradeGuiProps(p) {
  if (!p || !('visible' in p) || 'playerArrows' in p) return p;
  const v = !!p.visible;
  return { playerArrows: v, enemyArrows: v, healthBar: v, transitionTime: 0.75, transitionTimeUnit: 'seconds', easingType: 'circ' };
}

const snap3 = (v) => Math.floor(v / 0.001 + 0.5) * 0.001;

/** LevelUpgrader._fix_beats: los "beats" viejos (bpm frames) pasan a beats reales. */
function fixBeats(props, bpm) {
  const k = bpm * bpm / 3600;
  if (String(props.timeUnit ?? '') === 'beats') {
    for (const key of ['duration', 'delay']) if (key in props) props[key] = snap3(Number(props[key]) * k);
  }
  if (String(props.transitionTimeUnit ?? '') === 'beats' && 'transitionTime' in props) {
    props.transitionTime = snap3(Number(props.transitionTime) * k);
  }
}

/** Versión 4 -> 5 (LevelUpgrader._version_4): Swap L/R, Sobre el HUD, GUI nuevo y beats reales. */
function upVersion4(fs) {
  const scene = fs.json('scene.json');
  if (scene && typeof scene === 'object') {
    for (const o of scene.objects || []) {
      if (!o || typeof o !== 'object') continue;
      if (!('swap_poses_lr' in o)) o.swap_poses_lr = false;
      if (!('aboveHUD' in o)) o.aboveHUD = false;
    }
    fs.setJson('scene.json', scene);
  }
  const data = fs.json('data.json') || {};
  const bpm = Number(data.bpm ?? 100);
  const events = fs.json('events.json');
  const fix = (list) => {
    for (const a of Array.isArray(list) ? list : []) {
      if (!a || typeof a.props !== 'object' || !a.props) continue;
      if (a.type === 'GUI') a.props = upgradeGuiProps(a.props);
      fixBeats(a.props, bpm);
    }
  };
  if (events && typeof events === 'object') {
    for (const pk of events.action_packs || []) if (pk) fix(pk.actions);
    for (const ev of events.events || []) if (ev) fix(ev.actions);
    fs.setJson('events.json', events);
  }
  data.version = 5;
  fs.setJson('data.json', data);
}

// --- Lectura del nivel ya actualizado ------------------------------------------------

const MUSIC_EXTENSIONS = ['ogg', 'mp3', 'wav'];

/**
 * Lee los datos del nivel (igual que LevelData.open). No decodifica los sprites:
 * devuelve dónde están para procesarlos luego por partes.
 */
export function readLevel(fs) {
  const data = fs.json('data.json');
  if (!data || typeof data !== 'object') throw new Error('El nivel no tiene data.json válido');
  const level = {
    meta: fs.json('meta.json') || {},
    bpm: Number(data.bpm ?? 100),
    npb: Math.trunc(Number(data.npb ?? 4)),
    strumLines: Array.isArray(data.strumLines) ? data.strumLines : [],
    scene: fs.json('scene.json') || {},
    events: { events: [], action_packs: [] },
    music: null,
    musicExt: '',
    sprites: null,
  };
  if (!(level.bpm > 0)) level.bpm = 100;
  const sc = level.scene;
  if (!('cameras' in sc)) sc.cameras = [{ position: { x: 540, y: 960 }, scale: 1 }, { position: { x: 1620, y: 960 }, scale: 1 }];
  if (!('landscape' in sc)) sc.landscape = false;
  for (const o of sc.objects || []) if (!('visible' in o)) o.visible = true;
  const ev = fs.json('events.json');
  if (ev && typeof ev === 'object') level.events = { events: ev.events || [], action_packs: ev.action_packs || [] };
  for (const ext of MUSIC_EXTENSIONS) {
    if (fs.has('music.' + ext)) {
      level.music = fs.get('music.' + ext);
      level.musicExt = ext;
      break;
    }
  }
  if (fs.has('sprites/sprites.json')) {
    const json = fs.json('sprites/sprites.json');
    if (!json || json.format !== 'fml-sprites' || !json.atlas || !Array.isArray(json.regions) || !json.sprites) {
      throw new Error('sprites/sprites.json no es válido');
    }
    level.sprites = { kind: 'fml', json };
  } else {
    const groups = [];
    for (const group of fs.dirs('sprites')) {
      const sdir = 'sprites/' + group + '/';
      const json = fs.json(sdir + 'sprite.json');
      if (!json || typeof json !== 'object') continue;
      const list = Array.isArray(json.data) ? json.data : [];
      groups.push({ key: group.toLowerCase(), anims: list.map((info, i) => ({ info, file: sdir + i + '.png' })) });
    }
    level.sprites = { kind: 'fmp', groups };
  }
  return level;
}
