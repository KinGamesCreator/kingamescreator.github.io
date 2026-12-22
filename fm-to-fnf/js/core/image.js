// Utilidades de imagen RGBA en memoria: { width, height, data: Uint8Array }.
import { t } from './i18n.js';
import { isPng, decodePng, pngSize } from './png.js';

/** Crea una imagen RGBA transparente. */
export function createImage(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/**
 * Decodifica una imagen de un nivel. PNG en JS puro (exacto); el resto
 * (JPEG/WebP/GIF/BMP) con el decodificador del entorno (canvas en el navegador).
 */
export async function decodeImage(bytes, env) {
  if (isPng(bytes)) return decodePng(bytes);
  if (env && env.decodeImage) {
    const img = await env.decodeImage(bytes);
    if (img) return img;
  }
  throw new Error(t('err.imgFormat'));
}

/** Tamaño de una imagen sin decodificarla entera (solo PNG/JPEG); null si no se sabe. */
export function imageFileSize(bytes) {
  const p = pngSize(bytes);
  if (p) return p;
  // JPEG: buscar SOFn
  if (bytes && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const m = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

/** Copia la región (x, y, w, h) de [img] a una imagen nueva. */
export function crop(img, x, y, w, h) {
  const out = createImage(w, h);
  const sw = img.width * 4;
  for (let row = 0; row < h; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= img.height) continue;
    const x0 = Math.max(0, x), x1 = Math.min(img.width, x + w);
    if (x1 <= x0) continue;
    const src = img.data.subarray(sy * sw + x0 * 4, sy * sw + x1 * 4);
    out.data.set(src, (row * w + (x0 - x)) * 4);
  }
  return out;
}

/** Pega [src] en [dst] en (dx, dy) (copia directa, sin mezclar). */
export function blit(dst, src, dx, dy) {
  const dw = dst.width * 4;
  const sw = src.width * 4;
  for (let row = 0; row < src.height; row++) {
    const y = dy + row;
    if (y < 0 || y >= dst.height) continue;
    const x0 = Math.max(0, dx), x1 = Math.min(dst.width, dx + src.width);
    if (x1 <= x0) continue;
    dst.data.set(src.data.subarray(row * sw + (x0 - dx) * 4, row * sw + (x1 - dx) * 4), y * dw + x0 * 4);
  }
}

/**
 * Rectángulo de píxeles con alfa > 0 dentro de la región (x0, y0, w, h) de [img]
 * (como Image.get_used_rect de Godot). null si está vacía.
 */
export function usedRect(img, x0, y0, w, h) {
  const d = img.data;
  const W = img.width;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    let row = ((y0 + y) * W + x0) * 4 + 3;
    let first = -1, last = -1;
    for (let x = 0; x < w; x++, row += 4) {
      if (d[row] !== 0) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first >= 0) {
      if (first < minX) minX = first;
      if (last > maxX) maxX = last;
      if (y < minY) minY = y;
      maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Hash de 64 bits (dos de 32) del contenido + tamaño, para buscar duplicados. */
export function hashImage(img) {
  let h1 = 0xdeadbeef ^ img.width, h2 = 0x41c6ce57 ^ img.height;
  const d = img.data;
  const n = d.length;
  const u32 = (d.byteOffset & 3) === 0 ? new Uint32Array(d.buffer, d.byteOffset, n >> 2) : null;
  if (u32) {
    for (let i = 0; i < u32.length; i++) {
      const v = u32[i];
      h1 = Math.imul(h1 ^ v, 2654435761);
      h2 = Math.imul(h2 ^ v, 1597334677);
    }
  } else {
    for (let i = 0; i + 3 < n; i += 4) {
      const v = d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24);
      h1 = Math.imul(h1 ^ v, 2654435761);
      h2 = Math.imul(h2 ^ v, 1597334677);
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return img.width + 'x' + img.height + ':' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}

/**
 * Redimensiona con interpolación bilineal (como Image.resize de Godot con
 * INTERPOLATE_BILINEAR: muestreo con centros de píxel).
 */
export function resizeBilinear(img, nw, nh) {
  nw = Math.max(1, nw | 0);
  nh = Math.max(1, nh | 0);
  const out = createImage(nw, nh);
  const sw = img.width, sh = img.height, s = img.data, o = out.data;
  const kx = sw / nw, ky = sh / nh;
  for (let y = 0; y < nh; y++) {
    let fy = (y + 0.5) * ky - 0.5;
    if (fy < 0) fy = 0;
    let y0 = Math.floor(fy);
    if (y0 > sh - 1) y0 = sh - 1;
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < nw; x++) {
      let fx = (x + 0.5) * kx - 0.5;
      if (fx < 0) fx = 0;
      let x0 = Math.floor(fx);
      if (x0 > sw - 1) x0 = sw - 1;
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, d = (y1 * sw + x1) * 4;
      const oi = (y * nw + x) * 4;
      for (let k = 0; k < 4; k++) {
        const top = s[a + k] + (s[b + k] - s[a + k]) * tx;
        const bot = s[c + k] + (s[d + k] - s[c + k]) * tx;
        o[oi + k] = Math.round(top + (bot - top) * ty);
      }
    }
  }
  return out;
}

/** Redimensiona con vecino más cercano. */
export function resizeNearest(img, nw, nh) {
  const out = createImage(nw, nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y * img.height) / nh));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / nw));
      const si = (sy * img.width + sx) * 4, oi = (y * nw + x) * 4;
      out.data[oi] = img.data[si]; out.data[oi + 1] = img.data[si + 1];
      out.data[oi + 2] = img.data[si + 2]; out.data[oi + 3] = img.data[si + 3];
    }
  }
  return out;
}

/** Multiplica los colores por un tinte (r, g, b en 0..1) y opcionalmente gira 90° n veces (horario). */
export function tintRotate(img, r, g, b, quarterTurns = 0) {
  let out = createImage(img.width, img.height);
  const s = img.data, o = out.data;
  for (let i = 0; i < s.length; i += 4) {
    o[i] = Math.round(s[i] * r);
    o[i + 1] = Math.round(s[i + 1] * g);
    o[i + 2] = Math.round(s[i + 2] * b);
    o[i + 3] = s[i + 3];
  }
  const turns = ((quarterTurns % 4) + 4) % 4;
  for (let t = 0; t < turns; t++) out = rotate90(out);
  return out;
}

/** Gira 90° en sentido horario. */
export function rotate90(img) {
  const out = createImage(img.height, img.width);
  const W = img.width, H = img.height;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const si = (y * W + x) * 4;
      const nx = H - 1 - y, ny = x;
      const oi = (ny * out.width + nx) * 4;
      out.data[oi] = img.data[si]; out.data[oi + 1] = img.data[si + 1];
      out.data[oi + 2] = img.data[si + 2]; out.data[oi + 3] = img.data[si + 3];
    }
  }
  return out;
}

/** Escala uniforme para que la imagen quepa en (maxW, maxH), centrada en un lienzo de ese tamaño. */
export function fitInto(img, boxW, boxH, nearest = false) {
  const k = Math.min(boxW / img.width, boxH / img.height);
  const nw = Math.max(1, Math.round(img.width * k));
  const nh = Math.max(1, Math.round(img.height * k));
  const scaled = nearest ? resizeNearest(img, nw, nh) : resizeArea(img, nw, nh);
  const out = createImage(boxW, boxH);
  blit(out, scaled, Math.floor((boxW - nw) / 2), Math.floor((boxH - nh) / 2));
  return out;
}

/** Reducción por promedio de área (mejor que bilineal al reducir mucho). Alfa premultiplicado para no ensuciar bordes. */
export function resizeArea(img, nw, nh) {
  if (nw >= img.width && nh >= img.height) return resizeBilinear(img, nw, nh);
  const out = createImage(nw, nh);
  const sw = img.width, sh = img.height, s = img.data;
  const kx = sw / nw, ky = sh / nh;
  for (let y = 0; y < nh; y++) {
    const ya = y * ky, yb = (y + 1) * ky;
    for (let x = 0; x < nw; x++) {
      const xa = x * kx, xb = (x + 1) * kx;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let sy = Math.floor(ya); sy < Math.min(sh, Math.ceil(yb)); sy++) {
        const wy = Math.min(yb, sy + 1) - Math.max(ya, sy);
        for (let sx = Math.floor(xa); sx < Math.min(sw, Math.ceil(xb)); sx++) {
          const w = wy * (Math.min(xb, sx + 1) - Math.max(xa, sx));
          const i = (sy * sw + sx) * 4;
          const al = s[i + 3] * w;
          r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; wsum += w;
        }
      }
      const oi = (y * nw + x) * 4;
      if (a > 0) {
        out.data[oi] = Math.round(r / a);
        out.data[oi + 1] = Math.round(g / a);
        out.data[oi + 2] = Math.round(b / a);
      }
      out.data[oi + 3] = Math.round(a / wsum);
    }
  }
  return out;
}
