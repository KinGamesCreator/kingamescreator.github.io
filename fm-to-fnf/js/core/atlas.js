// Construye el conjunto de sprites del nivel como atlas (páginas PNG + regiones),
// igual que el formato .fml de Funky Maker (ver FORMATO_FML.md):
//   - .fml: se reutilizan sus páginas tal cual (sin pérdida, sin recomprimir).
//   - .fmp/.fnmm: se separan las tiras en fotogramas, se recorta el borde
//     transparente dejando 1 px, se quitan duplicados y se empaquetan (skyline).
// Luego build.js escribe cada página con su XML Sparrow para FNF.
import { t } from './i18n.js';
import { deflateSync, inflateSync } from '../../vendor/fflate.js';
import { decodeImage, crop, usedRect, hashImage, createImage, blit, resizeBilinear } from './image.js';
import { encodePng, pngSize, isPng, decodePng } from './png.js';

export const MAX_PAGE = 4096;
export const PADDING = 2;
export const TRIM_BORDER = 1;
/** Lado máximo de una textura: 4096 para que funcione en móviles (FNF móvil / GPUs de gama baja). Lo que pase de ahí se reduce. */
export const MAX_TEXTURE = 4096;

/** Animación en el formato de sprites.json (.fml) a partir de sprite.json (.fmp). */
function animFromSpriteJson(info) {
  const off = info && typeof info.offset === 'object' && info.offset ? info.offset : {};
  return {
    origin: { x: Number(off.x ?? 0), y: Number(off.y ?? 0) },
    scale: Number(info.scale ?? 1),
    speed: { mode: info.spd_fps ? 'fps' : 'beats', value: Number(info.spd ?? 1) },
    loop: info.loop === undefined ? true : !!info.loop,
    filter: info.bilinear === undefined || info.bilinear ? 'linear' : 'nearest',
  };
}

/**
 * Resultado:
 * {
 *   pages: [{ width, height, png: Uint8Array }],
 *   regions: [{ page, x, y, w, h, k }],    // k = escala de la región (<1 si se redujo)
 *   sprites: { nombre: { animations: [{ origin, scale, speed, loop, filter, frameWidth, frameHeight, frames: [{region|null, x, y}] }] } },
 *   empty: índice de una región transparente de 1x1 (para fotogramas vacíos)
 * }
 */
export async function buildSpriteSet(fs, level, env, progress = () => {}) {
  if (level.sprites.kind === 'fml') return fromFml(fs, level.sprites.json, env, progress);
  return fromFmp(fs, level.sprites.groups, env, progress);
}

// --- Desde .fml ----------------------------------------------------------------------

async function fromFml(fs, json, env, progress) {
  const srcPages = json.atlas.pages || [];
  const quality = Number(json.atlas.quality ?? 1) || 1;
  const pages = [];
  const regions = [];
  const pageMap = []; // página de origen -> { page destino, k }
  const regionMap = new Map();
  // Regiones por página para saber si hay que reducir alguna
  for (let i = 0; i < srcPages.length; i++) {
    const p = srcPages[i];
    const file = 'sprites/' + String(p.file ?? i + '.png');
    const bytes = fs.get(file);
    if (!bytes) throw new Error(t('err.atlas', { file }));
    let size = pngSize(bytes);
    if (!size) {
      // Página que no es PNG: se decodifica y se vuelve a guardar como PNG
      const img = await decodeImage(bytes, env);
      size = { width: img.width, height: img.height };
      pages.push({ width: img.width, height: img.height, png: encodePng(img.width, img.height, img.data, 6) });
    } else if (size.width > MAX_TEXTURE || size.height > MAX_TEXTURE) {
      const img = decodePng(bytes);
      const k = Math.min(MAX_TEXTURE / img.width, MAX_TEXTURE / img.height);
      const small = resizeBilinear(img, Math.max(1, Math.floor(img.width * k)), Math.max(1, Math.floor(img.height * k)));
      pageMap[i] = { page: pages.length, k };
      pages.push({ width: small.width, height: small.height, png: encodePng(small.width, small.height, small.data, 6) });
      progress((i + 1) / srcPages.length);
      continue;
    } else {
      pages.push({ width: size.width, height: size.height, png: bytes });
    }
    pageMap[i] = { page: pages.length - 1, k: 1 };
    progress((i + 1) / srcPages.length);
  }
  for (let i = 0; i < json.regions.length; i++) {
    const r = json.regions[i];
    const pm = pageMap[Number(r.page)];
    if (!pm) continue;
    const k = pm.k;
    regionMap.set(i, regions.length);
    regions.push({
      page: pm.page,
      x: Math.floor(Number(r.x) * k), y: Math.floor(Number(r.y) * k),
      w: Math.max(1, Math.floor(Number(r.width) * k)), h: Math.max(1, Math.floor(Number(r.height) * k)),
      k,
    });
  }
  // Región vacía: el borde de la primera página es transparente (padding del empaquetador)
  let empty = -1;
  if (pages.length) {
    empty = regions.length;
    regions.push({ page: 0, x: 0, y: 0, w: 1, h: 1, k: 1 });
  }
  const sprites = {};
  for (const key of Object.keys(json.sprites)) {
    const out = { animations: [] };
    for (const a of json.sprites[key].animations || []) {
      const anim = {
        origin: { x: Number(a.origin?.x ?? 0), y: Number(a.origin?.y ?? 0) },
        scale: Number(a.scale ?? 1),
        speed: { mode: a.speed?.mode === 'fps' ? 'fps' : 'beats', value: Number(a.speed?.value ?? 1) },
        loop: a.loop === undefined ? true : !!a.loop,
        filter: a.filter === 'nearest' ? 'nearest' : 'linear',
        frameWidth: Math.max(1, Math.trunc(Number(a.frameWidth ?? 1))),
        frameHeight: Math.max(1, Math.trunc(Number(a.frameHeight ?? 1))),
        frames: [],
      };
      for (const f of a.frames || []) {
        const ri = f && f.region !== null && f.region !== undefined ? regionMap.get(Number(f.region)) : undefined;
        if (ri === undefined) anim.frames.push({ region: null });
        else anim.frames.push({ region: ri, x: Number(f.x ?? 0), y: Number(f.y ?? 0) });
      }
      if (!anim.frames.length) anim.frames.push({ region: null });
      out.animations.push(anim);
    }
    sprites[key.toLowerCase()] = out;
  }
  return { pages, regions, sprites, empty, quality };
}

// --- Desde .fmp ----------------------------------------------------------------------

async function fromFmp(fs, groups, env, progress) {
  const sprites = {};
  const pieces = []; // { w, h, z: Uint8Array comprimido, k }
  const byHash = new Map();
  const addPiece = (img, k) => {
    const key = hashImage(img) + ':' + k;
    const hit = byHash.get(key);
    if (hit !== undefined) return hit;
    const idx = pieces.length;
    pieces.push({ w: img.width, h: img.height, z: deflateSync(img.data, { level: 1 }), k });
    byHash.set(key, idx);
    return idx;
  };
  // Pieza transparente para los fotogramas vacíos
  const empty = addPiece(createImage(1, 1), 1);
  const total = groups.reduce((n, g) => n + g.anims.length, 0) || 1;
  let done = 0;
  for (const g of groups) {
    const out = { animations: [] };
    sprites[g.key] = out;
    for (const job of g.anims) {
      const info = job.info || {};
      const anim = animFromSpriteJson(info);
      const count = Math.max(1, Math.trunc(Number(info.num ?? 1)));
      const bytes = fs.get(job.file);
      let strip = null;
      if (bytes) {
        try {
          strip = await decodeImage(bytes, env);
        } catch (e) {
          env.warn?.(t('core.imgFail', { file: job.file, e: e.message }));
        }
      } else {
        env.warn?.(t('core.imgMissing', { file: job.file }));
      }
      if (!strip || !strip.width || !strip.height) {
        // El juego daría error al cargar; aquí se deja una animación vacía para no romper índices.
        anim.frameWidth = 1;
        anim.frameHeight = 1;
        anim.frames = Array.from({ length: count }, () => ({ region: null }));
        out.animations.push(anim);
        done++;
        progress(done / total);
        continue;
      }
      const fw = Math.max(1, Math.floor(strip.width / count));
      const fh = strip.height;
      anim.frameWidth = fw;
      anim.frameHeight = fh;
      anim.frames = [];
      // Fotogramas enormes: se reducen (como SpritePack.safe_texture) conservando su tamaño lógico.
      for (let k = 0; k < count; k++) {
        if ((k + 1) * fw > strip.width) {
          anim.frames.push({ region: null });
          continue;
        }
        const used = usedRect(strip, k * fw, 0, fw, fh);
        if (!used) {
          anim.frames.push({ region: null });
          continue;
        }
        let x0 = Math.max(0, used.x - TRIM_BORDER), y0 = Math.max(0, used.y - TRIM_BORDER);
        let x1 = Math.min(fw, used.x + used.w + TRIM_BORDER), y1 = Math.min(fh, used.y + used.h + TRIM_BORDER);
        let piece = crop(strip, k * fw + x0, y0, x1 - x0, y1 - y0);
        let ks = 1;
        if (piece.width > MAX_TEXTURE - 2 * PADDING || piece.height > MAX_TEXTURE - 2 * PADDING) {
          ks = Math.min((MAX_TEXTURE - 2 * PADDING) / piece.width, (MAX_TEXTURE - 2 * PADDING) / piece.height);
          piece = resizeBilinear(piece, Math.max(1, Math.floor(piece.width * ks)), Math.max(1, Math.floor(piece.height * ks)));
        }
        anim.frames.push({ region: addPiece(piece, ks), x: x0, y: y0 });
      }
      out.animations.push(anim);
      strip = null;
      done++;
      progress(done / total * 0.85);
      if (env.yield) await env.yield();
    }
  }
  // Empaquetar
  const placed = packSkyline(pieces.map((p) => ({ w: p.w, h: p.h })));
  const regions = pieces.map((p, i) => ({ page: placed.pos[i].page, x: placed.pos[i].x, y: placed.pos[i].y, w: p.w, h: p.h, k: p.k }));
  const pages = [];
  for (let pi = 0; pi < placed.pages.length; pi++) {
    const pg = placed.pages[pi];
    const img = createImage(pg.w, pg.h);
    for (let i = 0; i < pieces.length; i++) {
      if (placed.pos[i].page !== pi) continue;
      const p = pieces[i];
      blit(img, { width: p.w, height: p.h, data: inflateSync(p.z) }, regions[i].x, regions[i].y);
    }
    pages.push({ width: pg.w, height: pg.h, png: encodePng(pg.w, pg.h, img.data, env.pngLevel ?? 6) });
    progress(0.85 + 0.15 * (pi + 1) / placed.pages.length);
    if (env.yield) await env.yield();
  }
  return { pages, regions, sprites, empty, quality: 1 };
}

/**
 * Empaquetador skyline (de más altas a más bajas), páginas de hasta MAX_PAGE con
 * PADDING entre regiones y en el borde. Una región que no cabe va sola en su página.
 */
export function packSkyline(sizes) {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].h - sizes[a].h || sizes[b].w - sizes[a].w || a - b);
  const pages = []; // { w, h, sky: [{x, y, w}], fixed }
  const pos = new Array(sizes.length);
  const inner = MAX_PAGE - PADDING;
  const tryPlace = (page, w, h) => {
    // Devuelve la mejor posición (menor y, luego menor x) o null
    const sky = page.sky;
    let best = null;
    for (let i = 0; i < sky.length; i++) {
      const x = sky[i].x;
      if (x + w > inner) break;
      let y = 0, width = 0, j = i;
      while (width < w && j < sky.length) {
        y = Math.max(y, sky[j].y);
        width += sky[j].w;
        j++;
      }
      if (width < w) continue;
      if (y + h > inner) continue;
      if (!best || y < best.y || (y === best.y && x < best.x)) best = { x, y, i };
    }
    return best;
  };
  const addToSky = (page, x, y, w, h) => {
    const sky = page.sky;
    const top = y + h;
    const nw = [];
    for (const s of sky) {
      const s0 = s.x, s1 = s.x + s.w;
      if (s1 <= x || s0 >= x + w) {
        nw.push(s);
        continue;
      }
      if (s0 < x) nw.push({ x: s0, y: s.y, w: x - s0 });
      if (s1 > x + w) nw.push({ x: x + w, y: s.y, w: s1 - (x + w) });
    }
    nw.push({ x, y: top, w });
    nw.sort((a, b) => a.x - b.x);
    // fusionar tramos contiguos a la misma altura
    const merged = [];
    for (const s of nw) {
      const last = merged[merged.length - 1];
      if (last && last.y === s.y && last.x + last.w === s.x) last.w += s.w;
      else merged.push({ ...s });
    }
    page.sky = merged;
    page.w = Math.max(page.w, x + w - PADDING + PADDING * 2);
    page.h = Math.max(page.h, y + h - PADDING + PADDING * 2);
  };
  for (const i of order) {
    const w = sizes[i].w + PADDING, h = sizes[i].h + PADDING;
    if (w > inner || h > inner) {
      pos[i] = { page: pages.length, x: PADDING, y: PADDING };
      pages.push({ w: sizes[i].w + PADDING * 2, h: sizes[i].h + PADDING * 2, sky: [], fixed: true });
      continue;
    }
    let done = false;
    for (let p = 0; p < pages.length && !done; p++) {
      if (pages[p].fixed) continue;
      const b = tryPlace(pages[p], w, h);
      if (b) {
        pos[i] = { page: p, x: b.x, y: b.y };
        addToSky(pages[p], b.x, b.y, w, h);
        done = true;
      }
    }
    if (!done) {
      const page = { w: 0, h: 0, sky: [{ x: PADDING, y: PADDING, w: inner - PADDING }], fixed: false };
      pages.push(page);
      const b = tryPlace(page, w, h);
      pos[i] = { page: pages.length - 1, x: b.x, y: b.y };
      addToSky(page, b.x, b.y, w, h);
    }
  }
  for (const p of pages) {
    p.w = Math.max(1, Math.min(p.fixed ? p.w : MAX_PAGE, p.w));
    p.h = Math.max(1, Math.min(p.fixed ? p.h : MAX_PAGE, p.h));
  }
  return { pages, pos };
}
