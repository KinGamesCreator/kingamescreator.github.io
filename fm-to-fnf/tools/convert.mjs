#!/usr/bin/env node
// Conversor por línea de comandos (mismo código que la web).
//   node tools/convert.mjs <nivel.fnmm|.fmp|.fml|.zip|carpeta> [más niveles...] [-o salida] [--title T] [--author A]
//        [--difficulty easy|normal|hard|erect|nightmare] [--speed 2.1] [--arrows fnf|fm] [--no-pillarbox] [--freeplay] [--no-intro] [--unzip]
// Con --unzip escribe la carpeta del mod en vez del ZIP (útil para copiarla a mods/).
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, unzipSync } from '../vendor/fflate.js';
import { createRequire } from 'node:module';
import { convertToMod } from '../js/core/build.js';
import { decodeWav, encodeOggVorbis } from '../js/core/audio.js';

const require = createRequire(import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');

const args = process.argv.slice(2);
const inputs = [];
const opts = {};
let out = null;
let unzip = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o') out = args[++i];
  else if (a === '--title') opts.title = args[++i];
  else if (a === '--author') opts.author = args[++i];
  else if (a === '--speed') opts.scrollSpeed = Number(args[++i]);
  else if (a === '--arrows') opts.arrowStyle = args[++i];
  else if (a === '--no-pillarbox') opts.pillarbox = false;
  else if (a === '--freeplay') opts.mode = 'freeplay';
  else if (a === '--difficulty') opts.difficulty = args[++i];
  else if (a === '--no-intro') opts.intro = false;
  else if (a === '--unzip') unzip = true;
  else inputs.push(a);
}
if (!inputs.length) {
  console.error('Uso: node tools/convert.mjs <nivel> [más niveles] [-o salida] [--title T] [--author A] [--difficulty D] [--speed N] [--arrows fnf|fm] [--no-pillarbox] [--freeplay] [--no-intro] [--unzip]');
  process.exit(1);
}

function readFolder(dir) {
  const files = {};
  const walk = (d, rel) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const r = rel ? rel + '/' + name : name;
      if (statSync(p).isDirectory()) walk(p, r);
      else if (!/\.(fnmm|fmp|fml)$/i.test(name) || rel) files[r] = [readFileSync(p), { level: 0 }];
    }
  };
  walk(dir, '');
  return zipSync(files);
}

const levels = inputs.map((p) => {
  const st = statSync(p);
  return { name: basename(resolve(p)), bytes: st.isDirectory() ? readFolder(p) : new Uint8Array(readFileSync(p)) };
});

const t0 = Date.now();
const env = {
  loadAsset: async (path) => new Uint8Array(readFileSync(join(assets, path))),
  curves: JSON.parse(readFileSync(join(assets, 'fm', 'curves.json'), 'utf8')),
  log: (m) => console.log(m),
  warn: (m) => console.warn('AVISO: ' + m),
  progress: () => {},
  // En Node solo se decodifica WAV (MP3/Opus necesitan WebAudio: usa la web).
  encodeOgg: async (bytes, ext) => {
    if (ext !== 'wav') throw new Error(`La música es ${ext}: conviértela en la web o pásala a Ogg Vorbis/WAV`);
    const { createEncoder } = require('../vendor/WasmMediaEncoder.min.js');
    return encodeOggVorbis(createEncoder, new Uint8Array(readFileSync(join(here, '..', 'vendor', 'ogg.wasm'))), decodeWav(bytes));
  },
};
const res = await convertToMod(levels, opts, env);
const target = out || res.fileName;
if (unzip) {
  const files = unzipSync(res.zip);
  for (const [name, data] of Object.entries(files)) {
    const p = join(target, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
  }
} else {
  writeFileSync(target, res.zip);
}
console.log(`\nMod "${res.modId}" -> ${target} (${(res.zip.length / 1048576).toFixed(1)} MB, ${res.files.length} archivos, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
if (res.report.warnings.length) console.log(`${res.report.warnings.length} aviso(s)`);
