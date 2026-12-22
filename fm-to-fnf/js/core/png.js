// Decodificador y codificador PNG en JavaScript puro (sin canvas).
// Se usa JS puro para que los píxeles sean EXACTOS: el canvas del navegador
// premultiplica el alfa y altera los píxeles casi transparentes.
import { t } from './i18n.js';
import { unzlibSync, zlibSync } from '../../vendor/fflate.js';

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

/** true si los bytes empiezan por la firma PNG. */
export function isPng(bytes) {
  if (!bytes || bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIG[i]) return false;
  return true;
}

/** Ancho y alto de un PNG leyendo solo la cabecera. */
export function pngSize(bytes) {
  if (!isPng(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodifica un PNG a RGBA de 8 bits.
 * @returns {{width:number,height:number,data:Uint8Array}}
 */
export function decodePng(bytes) {
  if (!isPng(bytes)) throw new Error(t('err.notPng'));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0, height = 0, depth = 8, ctype = 6, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  let idatLen = 0;
  while (pos + 8 <= bytes.length) {
    const len = dv.getUint32(pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const start = pos + 8;
    const chunk = bytes.subarray(start, start + len);
    if (type === 'IHDR') {
      width = dv.getUint32(start);
      height = dv.getUint32(start + 4);
      depth = bytes[start + 8];
      ctype = bytes[start + 9];
      interlace = bytes[start + 12];
    } else if (type === 'PLTE') {
      palette = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idat.push(chunk);
      idatLen += len;
    } else if (type === 'IEND') {
      break;
    }
    pos = start + len + 4;
  }
  if (!width || !height) throw new Error(t('err.pngHeader'));
  let comp;
  if (idat.length === 1) comp = idat[0];
  else {
    comp = new Uint8Array(idatLen);
    let o = 0;
    for (const c of idat) { comp.set(c, o); o += c.length; }
  }
  const raw = unzlibSync(comp);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!channels) throw new Error(t('err.pngColor', { c: ctype }));
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes por píxel (mín. 1) para el filtro
  const out = new Uint8Array(width * height * 4);

  // Valores de transparencia (tRNS) para gris / RGB
  let trGray = -1, trR = -1, trG = -1, trB = -1;
  if (trns && ctype === 0 && trns.length >= 2) trGray = (trns[0] << 8) | trns[1];
  if (trns && ctype === 2 && trns.length >= 6) {
    trR = (trns[0] << 8) | trns[1];
    trG = (trns[2] << 8) | trns[3];
    trB = (trns[4] << 8) | trns[5];
  }

  const passes = interlace
    ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
    : [[0, 0, 1, 1]];
  let rp = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * channels * depth) / 8);
    let prev = new Uint8Array(stride);
    let cur = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[rp++];
      const line = raw.subarray(rp, rp + stride);
      rp += stride;
      switch (f) {
        case 0: cur.set(line); break;
        case 1:
          for (let i = 0; i < stride; i++) cur[i] = (line[i] + (i >= bpp ? cur[i - bpp] : 0)) & 255;
          break;
        case 2:
          for (let i = 0; i < stride; i++) cur[i] = (line[i] + prev[i]) & 255;
          break;
        case 3:
          for (let i = 0; i < stride; i++) cur[i] = (line[i] + (((i >= bpp ? cur[i - bpp] : 0) + prev[i]) >> 1)) & 255;
          break;
        case 4:
          for (let i = 0; i < stride; i++) {
            const a = i >= bpp ? cur[i - bpp] : 0;
            const c = i >= bpp ? prev[i - bpp] : 0;
            cur[i] = (line[i] + paeth(a, prev[i], c)) & 255;
          }
          break;
        default: throw new Error(t('err.pngFilter', { f }));
      }
      // Convertir la línea a RGBA
      const oy = y0 + y * dy;
      for (let x = 0; x < pw; x++) {
        const ox = x0 + x * dx;
        const o = (oy * width + ox) * 4;
        let r, g, b, a = 255;
        if (depth === 8) {
          const i = x * channels;
          switch (ctype) {
            case 6: r = cur[i]; g = cur[i + 1]; b = cur[i + 2]; a = cur[i + 3]; break;
            case 2: r = cur[i]; g = cur[i + 1]; b = cur[i + 2]; if (r === trR && g === trG && b === trB) a = 0; break;
            case 0: r = g = b = cur[i]; if (r === trGray) a = 0; break;
            case 4: r = g = b = cur[i]; a = cur[i + 1]; break;
            case 3: {
              const k = cur[i];
              r = palette[k * 3]; g = palette[k * 3 + 1]; b = palette[k * 3 + 2];
              a = trns && k < trns.length ? trns[k] : 255;
              break;
            }
          }
        } else if (depth === 16) {
          const i = x * channels * 2;
          switch (ctype) {
            case 6: r = cur[i]; g = cur[i + 2]; b = cur[i + 4]; a = cur[i + 6]; break;
            case 2: {
              r = cur[i]; g = cur[i + 2]; b = cur[i + 4];
              const R = (cur[i] << 8) | cur[i + 1], G = (cur[i + 2] << 8) | cur[i + 3], B = (cur[i + 4] << 8) | cur[i + 5];
              if (R === trR && G === trG && B === trB) a = 0;
              break;
            }
            case 0: { r = g = b = cur[i]; const v = (cur[i] << 8) | cur[i + 1]; if (v === trGray) a = 0; break; }
            case 4: r = g = b = cur[i]; a = cur[i + 2]; break;
          }
        } else {
          // 1, 2 o 4 bits (gris o paleta)
          const bit = x * depth;
          const v = (cur[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          if (ctype === 3) {
            r = palette[v * 3]; g = palette[v * 3 + 1]; b = palette[v * 3 + 2];
            a = trns && v < trns.length ? trns[v] : 255;
          } else {
            const g8 = Math.round((v * 255) / ((1 << depth) - 1));
            r = g = b = g8;
            if (v === trGray) a = 0;
          }
        }
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = a;
      }
      const t = prev; prev = cur; cur = t;
    }
  }
  return { width, height, data: out };
}

// --- Codificador ----------------------------------------------------------------

let CRC_TABLE = null;
function crc32(buf, start, end) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Codifica RGBA 8 bits a PNG (filtros adaptativos, deflate de fflate).
 * @param {Uint8Array} data RGBA
 * @param {number} level nivel de compresión 0..9
 */
export function encodePng(width, height, data, level = 6) {
  const stride = width * 4;
  const filtered = new Uint8Array((stride + 1) * height);
  const zero = new Uint8Array(stride);
  const cand = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
  for (let y = 0; y < height; y++) {
    const cur = data.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? data.subarray((y - 1) * stride, y * stride) : zero;
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const c = cand[f];
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 4 ? cur[i - 4] : 0;
        const b = prev[i];
        const cc = i >= 4 ? prev[i - 4] : 0;
        let v;
        switch (f) {
          case 0: v = cur[i]; break;
          case 1: v = cur[i] - a; break;
          case 2: v = cur[i] - b; break;
          case 3: v = cur[i] - ((a + b) >> 1); break;
          default: v = cur[i] - paeth(a, b, cc);
        }
        v &= 255;
        c[i] = v;
        sum += v < 128 ? v : 256 - v;
        if (sum >= bestSum) break;
      }
      if (sum < bestSum) { bestSum = sum; best = f; }
    }
    // recalcular el elegido entero (el bucle pudo cortar)
    const c = cand[best];
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? cur[i - 4] : 0;
      const b = prev[i];
      const cc = i >= 4 ? prev[i - 4] : 0;
      let v;
      switch (best) {
        case 0: v = cur[i]; break;
        case 1: v = cur[i] - a; break;
        case 2: v = cur[i] - b; break;
        case 3: v = cur[i] - ((a + b) >> 1); break;
        default: v = cur[i] - paeth(a, b, cc);
      }
      c[i] = v & 255;
    }
    const o = y * (stride + 1);
    filtered[o] = best;
    filtered.set(c, o + 1);
  }
  const comp = zlibSync(filtered, { level });
  const out = new Uint8Array(8 + 25 + 12 + comp.length + 12);
  const dv = new DataView(out.buffer);
  out.set(SIG, 0);
  let p = 8;
  const chunk = (type, payload) => {
    dv.setUint32(p, payload.length);
    for (let i = 0; i < 4; i++) out[p + 4 + i] = type.charCodeAt(i);
    out.set(payload, p + 8);
    dv.setUint32(p + 8 + payload.length, crc32(out, p + 4, p + 8 + payload.length));
    p += 12 + payload.length;
  };
  const ihdr = new Uint8Array(13);
  const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunk('IHDR', ihdr);
  chunk('IDAT', comp);
  chunk('IEND', new Uint8Array(0));
  return out.subarray(0, p);
}
