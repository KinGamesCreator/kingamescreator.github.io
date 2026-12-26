// Aspecto del mod en los menús de FNF, generado a partir del nivel: fondo y
// personajes de la semana (Modo Historia), icono del mod y estrellas de dificultad.
// Lo usan la vista previa de la web y build.js, así lo que se ve es lo que sale.
import { openArchive, upgradeLevel, readLevel } from './level.js';
import { createImage, crop, blit, decodeImage, resizeArea, resizeNearest, usedRect, fitInto } from './image.js';

/** Franja de color/imagen del Modo Historia (px de FNF a 1280x720). */
export const STORY_W = 1280;
export const STORY_H = 400;
/** En móviles anchos (20:9) FNF mide hasta 1600 px: la imagen se alarga en espejo. */
const STORY_W_MAX = 1600;
/** Borde superior de la franja en pantalla. */
export const STORY_Y = 56;
/** Suelo de los personajes (y en pantalla). */
export const STORY_FLOOR = 452;
export const MAX_PROPS = 3;
const PROP_W = 380, PROP_H = 350, PROP_FRAMES = 20;
/** Centro (x) de cada personaje según cuántos haya. */
const PROP_X = [[], [640], [400, 880], [235, 640, 1045]];
export const DEFAULT_COLOR = '#7B3FE4';

const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);

// --- Estrellas ---------------------------------------------------------------------------

/**
 * Estrellas de Freeplay (1..15) a partir de los tiempos (s) de las notas del jugador.
 * Ajustado con las canciones oficiales de FNF: notas por segundo de media (solo los
 * segundos con notas) y en los 4 s más cargados.
 */
export function starsFromTimes(times) {
  const ts = times.filter(Number.isFinite).sort((a, b) => a - b);
  if (!ts.length) return 0;
  const avg = ts.length / new Set(ts.map((x) => Math.floor(x))).size;
  let peak = 0;
  for (let a = 0, b = 0; b < ts.length; b++) {
    while (ts[b] - ts[a] > 4) a++;
    peak = Math.max(peak, (b - a + 1) / 4);
  }
  return Math.max(1, Math.min(15, Math.round(0.573 * avg + 0.21 * peak - 0.61)));
}

/** Estrellas de un nivel ya leído (línea 0 = jugador). */
export function starsFromLines(strumLines) {
  const line = Array.isArray(strumLines) ? strumLines[0] : null;
  if (!Array.isArray(line)) return 0;
  return starsFromTimes(line.flatMap((c) => (Array.isArray(c) ? c.map((n) => Number(n?.start)) : [])));
}

// --- Fotogramas ----------------------------------------------------------------------------

/** Acceso a fotogramas sueltos de los sprites, sin montar el atlas entero. */
class FrameSource {
  constructor(fs, level, env) {
    this.fs = fs;
    this.level = level;
    this.env = env;
    this.cache = new Map();
  }
  release() { this.cache.clear(); }

  async load(file) {
    if (!this.cache.has(file)) {
      let img = null;
      try {
        const bytes = this.fs.get(file);
        if (bytes) img = await decodeImage(bytes, this.env);
      } catch (e) { /* imagen dañada: como si no existiera */ }
      this.cache.set(file, img);
    }
    return this.cache.get(file);
  }

  /** Animación [i] del sprite, o null. */
  async anim(name, i) {
    const key = String(name ?? '').toLowerCase();
    const sp = this.level.sprites;
    const speed = (mode, value, count) => (mode === 'fps' ? value : (count * this.level.bpm / 60) / Math.max(0.0001, value));
    if (sp.kind === 'fml') {
      const found = Object.keys(sp.json.sprites).find((k) => k.toLowerCase() === key);
      const a = found && sp.json.sprites[found].animations?.[i];
      if (!a) return null;
      const frames = a.frames || [];
      const count = Math.max(1, frames.length);
      const fw = Math.max(1, Math.trunc(num(a.frameWidth, 1))), fh = Math.max(1, Math.trunc(num(a.frameHeight, 1)));
      return {
        count, fw, fh, scale: num(a.scale, 1), ox: num(a.origin?.x), oy: num(a.origin?.y), nearest: a.filter === 'nearest',
        fps: speed(a.speed?.mode, num(a.speed?.value, 1), count),
        frame: async (k) => {
          const out = createImage(fw, fh);
          const f = frames[k];
          const r = f && f.region !== null && f.region !== undefined ? sp.json.regions[Number(f.region)] : null;
          const pg = r && sp.json.atlas.pages[Number(r.page)];
          const page = pg && await this.load('sprites/' + String(pg.file ?? r.page + '.png'));
          if (page) blit(out, crop(page, num(r.x), num(r.y), num(r.width), num(r.height)), num(f.x), num(f.y));
          return out;
        },
      };
    }
    const job = sp.groups.find((g) => g.key === key)?.anims[i];
    if (!job) return null;
    const strip = await this.load(job.file);
    if (!strip) return null;
    const info = job.info || {};
    const count = Math.max(1, Math.trunc(num(info.num, 1)));
    const fw = Math.max(1, Math.floor(strip.width / count));
    return {
      count, fw, fh: strip.height, scale: num(info.scale, 1), ox: num(info.offset?.x), oy: num(info.offset?.y),
      nearest: info.bilinear !== undefined && !info.bilinear,
      fps: speed(info.spd_fps ? 'fps' : 'beats', num(info.spd, 1), count),
      frame: async (k) => crop(strip, k * fw, 0, fw, strip.height),
    };
  }
}

// --- Dibujo --------------------------------------------------------------------------------

function flipX(img) {
  const out = createImage(img.width, img.height);
  const s = new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height);
  const o = new Uint32Array(out.data.buffer);
  for (let y = 0; y < img.height; y++) {
    const r = y * img.width;
    for (let x = 0; x < img.width; x++) o[r + x] = s[r + img.width - 1 - x];
  }
  return out;
}

function flipY(img) {
  const out = createImage(img.width, img.height);
  const w = img.width * 4;
  for (let y = 0; y < img.height; y++) out.data.set(img.data.subarray(y * w, (y + 1) * w), (img.height - 1 - y) * w);
  return out;
}

const scaleTo = (img, w, h, nearest) => (nearest && w >= img.width ? resizeNearest(img, w, h) : resizeArea(img, w, h));

/** Mezcla [src] sobre [dst] en (dx, dy) con opacidad y tinte (0..255). */
function blend(dst, src, dx, dy, alpha = 1, tint = [255, 255, 255]) {
  const d = dst.data, s = src.data;
  for (let y = Math.max(0, -dy); y < src.height && y + dy < dst.height; y++) {
    for (let x = Math.max(0, -dx); x < src.width && x + dx < dst.width; x++) {
      const i = (y * src.width + x) * 4, j = ((y + dy) * dst.width + x + dx) * 4;
      const a = s[i + 3] / 255 * alpha;
      if (a <= 0) continue;
      const b = d[j + 3] / 255, o = a + b * (1 - a);
      for (let k = 0; k < 3; k++) d[j + k] = Math.round((s[i + k] * tint[k] / 255 * a + d[j + k] * b * (1 - a)) / o);
      d[j + 3] = Math.round(o * 255);
    }
  }
}

/** ¿Es una capa lisa y opaca que lo tapa todo (fundidos a negro, destellos...)? */
function isFlatCover(img, w, h) {
  if (img.width < w * 0.95 || img.height < h * 0.95) return false;
  const d = img.data;
  const lo = [255, 255, 255], hi = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4 * 37) {
    if (d[i + 3] < 200) return false;
    for (let k = 0; k < 3; k++) {
      if (d[i + k] < lo[k]) lo[k] = d[i + k];
      if (d[i + k] > hi[k]) hi[k] = d[i + k];
    }
  }
  return hi.every((v, k) => v - lo[k] < 14);
}

/** Recorta y escala para llenar (w, h); (fx, fy) 0..1 = qué parte se ve. */
export function coverImage(img, w, h, fx = 0.5, fy = 0.5) {
  const k = Math.max(w / img.width, h / img.height);
  const cw = Math.max(1, Math.min(img.width, Math.round(w / k))), ch = Math.max(1, Math.min(img.height, Math.round(h / k)));
  return resizeArea(crop(img, Math.round((img.width - cw) * fx), Math.round((img.height - ch) * fy), cw, ch), w, h);
}

/** Color vivo que representa la imagen (para el título); blanco si es muy gris. */
export function accentColor(img) {
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  const d = img.data;
  let total = 0;
  for (let i = 0; i < d.length; i += 4 * 7) {
    if (d[i + 3] < 128) continue;
    total++;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), c = mx - Math.min(r, g, b);
    if (c < 40) continue;
    const hue = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    const bin = bins[Math.floor(hue * 4) % 24];
    const w = c / 255;
    bin[0] += r * w; bin[1] += g * w; bin[2] += b * w; bin[3] += w;
  }
  const best = bins.reduce((a, b) => (b[3] > a[3] ? b : a));
  if (!total || best[3] / total < 0.03) return '#ffffff';
  // Se aclara hasta que se lea bien sobre negro
  let rgb = best.slice(0, 3).map((v) => v / best[3]);
  const top = Math.max(...rgb);
  rgb = rgb.map((v) => Math.min(255, v * 255 / top));
  const lum = (0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]) / 255;
  const mix = Math.max(0.12, Math.min(0.6, 0.62 - lum));
  return '#' + rgb.map((v) => Math.round(v + (255 - v) * mix).toString(16).padStart(2, '0')).join('');
}

// --- Momento de la canción ---------------------------------------------------------------

/**
 * Muchos niveles empiezan con todo oculto y enseñan cada escena con eventos. Recorre los
 * eventos (sin las transiciones) y devuelve los momentos más completos: con escenario,
 * jugador y rival a la vista; a igualdad, el primero. Cada uno: { objects, cam }.
 */
function bestMoments(level) {
  const objs = (level.scene.objects || []).map((o) => ({ ...o, tr: 0 }));
  let cam = -1; // cámara fijada por un evento; -1 = la automática (rival/jugador)
  const packs = level.events.action_packs || [];
  const run = (list, depth) => {
    for (const a of Array.isArray(list) ? list : []) {
      const p = a?.props || {};
      const o = objs[Math.trunc(num(p.object, -1))];
      switch (a?.type) {
        case 'ObjectVisibilitySet': if (o) o.visible = p.value === undefined ? true : !!p.value; break;
        case 'ObjectOpacitySet': if (o) o.opacity = num(p.value, 1); break;
        case 'ObjectSpriteSet': if (o && p.sprite) o.spr = p.sprite; break;
        case 'ObjectChartChange': if (o) o.strumLine = num(p.strumLine, -1); break;
        case 'ObjectBlendColor': if (o) o.color = { r: p.color_r, g: p.color_g, b: p.color_b }; break;
        case 'ObjectPositionSet': if (o && o.transform?.[Math.trunc(num(p.transform))]) o.tr = Math.trunc(num(p.transform)); break;
        case 'CameraSet': cam = p.mode === 'focus' ? Math.trunc(num(p.target)) : -1; break;
        case 'RunActionPack': if (depth < 4) run(packs[Math.trunc(num(p.actionPack, -1))]?.actions, depth + 1); break;
        default:
      }
    }
  };
  const found = [];
  const snap = (time) => {
    const seen = objs.filter((o) => o.visible !== false && num(o.opacity, 1) > 0.5 && o.spr);
    const strum = (n) => seen.some((o) => Math.trunc(num(o.strumLine, -1)) === n);
    const score = (seen.some((o) => num(o.strumLine, -1) < 0 && !o.fixed && !o.aboveHUD) ? 1 : 0) + (strum(0) ? 1 : 0) + (strum(1) ? 1 : 0);
    const last = found[found.length - 1];
    if (last) last.len = time - last.time;
    found.push({ time, score, len: Infinity, cam, objects: objs.map((o) => ({ ...o, at: o.transform?.[o.tr] || {} })) });
  };
  snap(0);
  const events = [...(level.events.events || [])].sort((a, b) => num(a?.time) - num(b?.time));
  for (let i = 0; i < events.length; i++) {
    run(events[i]?.actions, 0);
    // Los eventos casi seguidos cuentan como uno
    if (i + 1 < events.length && num(events[i + 1]?.time) - num(events[i]?.time) < 0.05) continue;
    snap(num(events[i]?.time));
  }
  // Los planos de menos de 2 s son destellos o cortes: solo si no hay otra cosa
  const rank = (m) => m.score - (m.len < 2 ? 1.5 : 0);
  return found.sort((a, b) => rank(b) - rank(a) || a.time - b.time).slice(0, 6);
}

// --- Escena de un nivel ----------------------------------------------------------------------

/** Abre un nivel para sacar de él el aspecto del mod. */
export async function openScene(bytes, env) {
  const fs = openArchive(bytes);
  await upgradeLevel(fs, env);
  return new SceneArt(new FrameSource(fs, readLevel(fs), env));
}

export class SceneArt {
  constructor(src) {
    this.src = src;
    this.level = src.level;
    this.moments = bestMoments(this.level);
    this.use(this.moments[0]);
    this.bgDone = false;
    this.bg = null;
    this.chars = null;
    this.props = new Map();
  }

  use(moment) {
    this.objects = moment.objects;
    this.cam = moment.cam;
  }

  /**
   * Zona del mundo (2160x1920) que enseñan las cámaras del rival y del jugador, que
   * son las dos primeras: lo que queda fuera no se ve al jugar y puede estar a medias.
   */
  view() {
    const land = !!this.level.scene.landscape;
    const all = this.level.scene.cameras || [];
    const cams = all[this.cam] ? [all[this.cam]] : all.slice(0, 2);
    let x0 = 2160, x1 = 0, y = 0;
    for (const c of cams) {
      const s = num(c?.scale, 1);
      const w = Math.min(2160, (land ? 1920 : 1080) * s), h = Math.min(1920, (land ? 1080 : 1920) * s);
      const x = Math.max(w / 2, Math.min(2160 - w / 2, num(c?.position?.x, 540)));
      x0 = Math.min(x0, x - w / 2);
      x1 = Math.max(x1, x + w / 2);
      y += Math.max(h / 2, Math.min(1920 - h / 2, num(c?.position?.y, 960))) / cams.length;
    }
    return cams.length ? { x: x0, w: x1 - x0, y } : { x: 0, w: 2160, y: 960 };
  }

  /** Dibuja el escenario sin personajes, a lo ancho. null si no hay nada que ver. */
  async background() {
    if (this.bgDone) return this.bg;
    for (const m of this.moments) {
      this.use(m);
      this.bg = await this.shot();
      if (this.bg) break;
    }
    if (!this.bg) this.use(this.moments[0]);
    this.src.release();
    this.bgDone = true;
    return this.bg;
  }

  /** Escenario en el momento actual; null si está vacío o es un color liso. */
  async shot() {
    const v = this.view();
    let img = await this.draw(v);
    // Si aún quedan bordes sin fondo, se acerca a la parte que sí lo tiene
    const [a, b] = coveredColumns(img);
    if (b - a > STORY_W * 0.35 && b - a < STORY_W) {
      const k = v.w / STORY_W;
      img = await this.draw({ x: v.x + a * k, w: (b - a) * k, y: v.y });
    }
    img = fillBehind(img);
    return img && !isFlatCover(img, STORY_W, STORY_H) ? img : null;
  }

  /** Escenario visto desde [x], con ancho [w] y centrado en [y] (coordenadas del mundo). */
  async draw({ x: rectX, w, y }) {
    const k = STORY_W / w;
    const rectY = Math.max(0, Math.min(1920 - STORY_H / k, y - STORY_H / k / 2));
    const out = createImage(STORY_W, STORY_H);
    let drawn = 0;
    for (const o of this.objects) {
      if (o.visible === false || o.fixed || o.aboveHUD || Math.trunc(num(o.strumLine, -1)) >= 0) continue;
      const opacity = num(o.opacity, 1);
      if (opacity <= 0) continue;
      const a = await this.src.anim(o.spr, 0);
      if (!a) continue;
      const tr = o.at;
      const sx = num(tr.scale?.x, 1) * a.scale * k, sy = num(tr.scale?.y, 1) * a.scale * k;
      if (!sx || !sy) continue;
      const px = (num(tr.position?.x) - rectX * num(tr.scrollFactor?.x, 1)) * k;
      const py = (num(tr.position?.y) - rectY * num(tr.scrollFactor?.y, 1)) * k;
      const xs = [px - a.ox * sx, px + (a.fw - a.ox) * sx], ys = [py - a.oy * sy, py + (a.fh - a.oy) * sy];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      // Parte visible, en píxeles de pantalla y del fotograma
      const vx0 = Math.max(0, Math.round(x0)), vx1 = Math.min(STORY_W, Math.round(x1));
      const vy0 = Math.max(0, Math.round(y0)), vy1 = Math.min(STORY_H, Math.round(y1));
      if (vx1 - vx0 < 1 || vy1 - vy0 < 1) continue;
      let img = await a.frame(0);
      if (sx < 0) img = flipX(img);
      if (sy < 0) img = flipY(img);
      const ax = Math.abs(sx), ay = Math.abs(sy);
      const cx = Math.min(img.width - 1, Math.max(0, Math.round((vx0 - x0) / ax))), cy = Math.min(img.height - 1, Math.max(0, Math.round((vy0 - y0) / ay)));
      img = crop(img, cx, cy, Math.max(1, Math.min(img.width - cx, Math.round((vx1 - vx0) / ax))), Math.max(1, Math.min(img.height - cy, Math.round((vy1 - vy0) / ay))));
      img = scaleTo(img, vx1 - vx0, vy1 - vy0, a.nearest);
      if (drawn && isFlatCover(img, STORY_W, STORY_H)) continue;
      const c = o.color || {};
      blend(out, img, vx0, vy0, Math.min(1, opacity), [num(c.r, 255), num(c.g, 255), num(c.b, 255)]);
      drawn++;
      if (this.src.env.yield) await this.src.env.yield();
    }
    return out;
  }

  /** Personajes del nivel (objetos que siguen las notas): [{ id, strum, thumb }]. */
  async characters() {
    if (this.chars) return this.chars;
    await this.background(); // fija el momento de la canción
    const list = [];
    for (let id = 0; id < this.objects.length && list.length < 8; id++) {
      const o = this.objects[id];
      const strum = Math.trunc(num(o.strumLine, -1));
      if (strum < 0 || o.visible === false || num(o.opacity, 1) <= 0) continue;
      const a = await this.src.anim(o.spr, 0);
      if (!a) continue;
      const img = await a.frame(0);
      const r = usedRect(img, 0, 0, img.width, img.height);
      if (!r) continue;
      const tr = o.at;
      const thumb = fitInto(crop(img, r.x, r.y, r.w, r.h), 96, 96);
      list.push({
        id, strum, x: num(tr.position?.x), size: r.h * Math.abs(num(tr.scale?.y, 1)) * a.scale,
        thumb: num(tr.scale?.x, 1) < 0 ? flipX(thumb) : thumb,
      });
    }
    this.src.release();
    this.chars = list;
    return list;
  }

  /** Personajes por defecto: el rival y el jugador (el más grande de cada línea). */
  async defaultChars() {
    const list = await this.characters();
    const best = (s) => list.filter((c) => c.strum === s).sort((a, b) => b.size - a.size)[0];
    return [best(1), best(0)].filter(Boolean).map((c) => c.id);
  }

  /** Animación de reposo de un personaje, recortada: { frames, fps, w, h, size, nearest }. */
  async prop(id) {
    if (this.props.has(id)) return this.props.get(id);
    const o = this.objects[id];
    const a = o && await this.src.anim(o.spr, 0);
    if (!a) return null;
    const step = Math.max(1, Math.ceil(a.count / PROP_FRAMES));
    const raw = [];
    let box = null;
    for (let k = 0; k < a.count; k += step) {
      const img = await a.frame(k);
      const r = usedRect(img, 0, 0, img.width, img.height);
      if (r) {
        box = box ? [Math.min(box[0], r.x), Math.min(box[1], r.y), Math.max(box[2], r.x + r.w), Math.max(box[3], r.y + r.h)] : [r.x, r.y, r.x + r.w, r.y + r.h];
      }
      raw.push(img);
    }
    this.src.release();
    if (!box) return null;
    const bw = box[2] - box[0], bh = box[3] - box[1];
    const tr = o.at;
    const f = Math.min(PROP_W / bw, PROP_H / bh);
    const w = Math.max(1, Math.round(bw * f)), h = Math.max(1, Math.round(bh * f));
    const c = o.color || {};
    const tint = [num(c.r, 255), num(c.g, 255), num(c.b, 255)];
    const frames = raw.map((img) => {
      let p = scaleTo(crop(img, box[0], box[1], bw, bh), w, h, a.nearest);
      if (num(tr.scale?.x, 1) < 0) p = flipX(p);
      // Los personajes en silueta (teñidos de casi negro) se enseñan con su color
      if (tint.some((v) => v !== 255) && Math.max(...tint) > 60) {
        const q = createImage(w, h);
        blend(q, p, 0, 0, 1, tint);
        p = q;
      }
      return p;
    });
    const res = { frames, fps: Math.max(1, Math.min(60, Math.round(a.fps / step))), w, h, size: bh * Math.abs(num(tr.scale?.y, 1)) * a.scale, nearest: a.nearest };
    this.props.set(id, res);
    return res;
  }

  /** Icono del jugador (o del rival) de la barra de vida; null si el nivel no tiene. */
  async icon() {
    const icons = Array.isArray(this.level.scene.icons) ? this.level.scene.icons : [];
    for (const name of [icons[1], icons[0]]) {
      const a = name ? await this.src.anim(name, 0) : null;
      if (!a) continue;
      const img = await a.frame(0);
      this.src.release();
      if (usedRect(img, 0, 0, img.width, img.height)) return fitInto(img, 150, 150);
    }
    return null;
  }

  /** Personajes ya colocados en el menú: [{ frames, fps, x, y, w, h }]. */
  async layout(ids) {
    const list = await this.characters();
    const sorted = ids.map((id) => list.find((c) => c.id === id)).filter(Boolean).slice(0, MAX_PROPS).sort((a, b) => a.x - b.x);
    const props = [];
    for (const c of sorted) {
      const p = await this.prop(c.id);
      if (p) props.push(p);
    }
    const tallest = Math.max(1, ...props.map((p) => p.size));
    return props.map((p, i) => {
      // Se respeta la proporción entre personajes, sin que ninguno quede diminuto
      const scale = Math.max(0.6, Math.min(1, p.size / tallest));
      // FNF escala los personajes desde el centro: mejor dejar los fotogramas ya a su tamaño
      const w = Math.max(1, Math.round(p.w * scale)), h = Math.max(1, Math.round(p.h * scale));
      const frames = scale === 1 ? p.frames : p.frames.map((f) => scaleTo(f, w, h, p.nearest));
      return { frames, fps: p.fps, x: Math.round(PROP_X[props.length][i] - w / 2), y: STORY_FLOOR - h, w, h };
    });
  }
}

/** Tramo de columnas [a, b) con fondo en al menos media altura. */
function coveredColumns(img) {
  const full = [];
  for (let x = 0; x < img.width; x++) {
    let n = 0;
    for (let y = 0; y < img.height; y += 8) if (img.data[(y * img.width + x) * 4 + 3] > 127) n++;
    full.push(n * 8 >= img.height / 2);
  }
  // El tramo seguido más largo
  let best = [0, 0], start = -1;
  for (let x = 0; x <= full.length; x++) {
    if (full[x]) { if (start < 0) start = x; } else if (start >= 0) {
      if (x - start > best[1] - best[0]) best = [start, x];
      start = -1;
    }
  }
  return best;
}

/** Rellena los huecos transparentes con el color medio oscurecido. null si casi no hay nada. */
function fillBehind(img) {
  const d = img.data;
  let r = 0, g = 0, b = 0, a = 0;
  for (let i = 0; i < d.length; i += 4) {
    const al = d[i + 3] / 255;
    r += d[i] * al; g += d[i + 1] * al; b += d[i + 2] * al; a += al;
  }
  if (a < img.width * img.height * 0.05) return null;
  const m = [r / a * 0.55, g / a * 0.55, b / a * 0.55];
  for (let i = 0; i < d.length; i += 4) {
    const al = d[i + 3] / 255;
    if (al === 1) continue;
    for (let k = 0; k < 3; k++) d[i + k] = Math.round(d[i + k] * al + m[k] * (1 - al));
    d[i + 3] = 255;
  }
  return img;
}

// --- Escritura en el mod -------------------------------------------------------------------

/** Fondo de 1600x400: los 320 px de la derecha (solo en móviles anchos) son un espejo. */
export function extendBackground(img) {
  const out = createImage(STORY_W_MAX, STORY_H);
  blit(out, img, 0, 0);
  const extra = STORY_W_MAX - STORY_W;
  blit(out, flipX(crop(img, STORY_W - extra, 0, extra, STORY_H)), STORY_W, 0);
  return out;
}

/** Hoja Sparrow con la animación de un personaje: { image, xml }. */
export function propSheet(prop, file) {
  const w = prop.frames[0].width, h = prop.frames[0].height, pad = 2;
  const cols = Math.max(1, Math.min(prop.frames.length, Math.floor(4096 / (w + pad))));
  const image = createImage(cols * (w + pad), Math.ceil(prop.frames.length / cols) * (h + pad));
  const subs = prop.frames.map((f, i) => {
    const x = (i % cols) * (w + pad), y = Math.floor(i / cols) * (h + pad);
    blit(image, f, x, y);
    return `  <SubTexture name="idle${String(i).padStart(4, '0')}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  });
  return { image, xml: `<?xml version="1.0" encoding="utf-8"?>\n<TextureAtlas imagePath="${file}.png">\n${subs.join('\n')}\n</TextureAtlas>\n` };
}

/** Datos de los personajes para data/levels/<id>.json. FNF los separa 320 px (1280 / 4). */
export function propData(prop, i, assetPath) {
  return {
    assetPath, offsets: [prop.x - 320 * i, prop.y],
    animations: [{ name: 'idle', prefix: 'idle', frameRate: prop.fps }],
  };
}
