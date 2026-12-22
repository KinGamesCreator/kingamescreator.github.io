// Audio: FNF solo carga Ogg Vorbis. Los Ogg Vorbis se copian sin tocar; MP3/WAV
// (y Ogg Opus) se decodifican (WebAudio en el navegador, WAV en JS) y se
// codifican a Vorbis con wasm-media-encoders (libvorbis en WebAssembly).

import { t } from './i18n.js';

/** Duración en segundos de un Ogg Vorbis (última posición de granulo / frecuencia). */
export function oggDuration(bytes) {
  if (!bytes || bytes.length < 64) return 0;
  // Cabecera de identificación de Vorbis: frecuencia en el byte 40 (LE)
  let rate = 0;
  for (let i = 0; i < Math.min(bytes.length - 16, 200); i++) {
    if (bytes[i] === 1 && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x6f && bytes[i + 3] === 0x72) {
      rate = bytes[i + 12] | (bytes[i + 13] << 8) | (bytes[i + 14] << 16) | (bytes[i + 15] << 24);
      break;
    }
  }
  if (!(rate > 0)) return 0;
  // Última página "OggS"
  for (let i = bytes.length - 14; i >= 0; i--) {
    if (bytes[i] === 0x4f && bytes[i + 1] === 0x67 && bytes[i + 2] === 0x67 && bytes[i + 3] === 0x53) {
      let g = 0;
      for (let k = 7; k >= 0; k--) g = g * 256 + bytes[i + 6 + k];
      return g / rate;
    }
  }
  return 0;
}

/** Decodifica un WAV PCM (8/16/24/32 bits o float 32). */
export function decodeWav(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(t('err.notWav'));
  let p = 12, fmt = null, data = null;
  while (p + 8 <= bytes.length) {
    const id = tag(p), len = dv.getUint32(p + 4, true);
    if (id === 'fmt ') {
      fmt = {
        format: dv.getUint16(p + 8, true), channels: dv.getUint16(p + 10, true),
        rate: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true),
      };
      if (fmt.format === 0xfffe && len >= 26) fmt.format = dv.getUint16(p + 32, true);
    } else if (id === 'data') {
      data = { start: p + 8, len: Math.min(len, bytes.length - p - 8) };
    }
    p += 8 + len + (len & 1);
  }
  if (!fmt || !data) throw new Error(t('err.wavCut'));
  const bps = fmt.bits / 8;
  const frames = Math.floor(data.len / (bps * fmt.channels));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
  let o = data.start;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.channels; c++, o += bps) {
      let v;
      if (fmt.format === 3 && fmt.bits === 32) v = dv.getFloat32(o, true);
      else if (fmt.format === 3 && fmt.bits === 64) v = dv.getFloat64(o, true);
      else if (fmt.bits === 8) v = (bytes[o] - 128) / 128;
      else if (fmt.bits === 16) v = dv.getInt16(o, true) / 32768;
      else if (fmt.bits === 24) v = (((bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16)) << 8) >> 8) / 8388608;
      else if (fmt.bits === 32) v = dv.getInt32(o, true) / 2147483648;
      else throw new Error(t('err.wavBits', { bits: fmt.bits }));
      channels[c][i] = v;
    }
  }
  return { sampleRate: fmt.rate, channels };
}

/**
 * Codifica PCM a Ogg Vorbis.
 * @param {Function} createEncoder WasmMediaEncoder.createEncoder
 * @param {string|Uint8Array} wasm URL o bytes de ogg.wasm
 * @param {{sampleRate:number, channels:Float32Array[]}} pcm
 */
export async function encodeOggVorbis(createEncoder, wasm, pcm, progress = () => {}, yieldFn = null) {
  const enc = await createEncoder('audio/ogg', wasm);
  const chans = pcm.channels.length >= 2 ? [pcm.channels[0], pcm.channels[1]] : [pcm.channels[0]];
  enc.configure({ sampleRate: pcm.sampleRate, channels: chans.length, vbrQuality: 6 });
  const parts = [];
  let total = 0;
  const push = (b) => {
    if (b && b.length) {
      const copy = b.slice();
      parts.push(copy);
      total += copy.length;
    }
  };
  const n = chans[0].length;
  const block = pcm.sampleRate * 2;
  for (let i = 0; i < n; i += block) {
    push(enc.encode(chans.map((c) => c.subarray(i, Math.min(n, i + block)))));
    progress(Math.min(1, (i + block) / n));
    if (yieldFn) await yieldFn();
  }
  push(enc.finalize());
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return { ogg: out, duration: n / pcm.sampleRate };
}
