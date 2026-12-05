// kanelynch-nx-installer (2026-12-05): makes Kane & Lynch's NAME.opcm files on a PC with the page's own writer
// (lib/opcm.js, lib/ioi.js) and ffmpeg's libopus in place of the browser's AudioEncoder (test/opus_node.mjs), so the PC
// tool and the page write the same bytes given the same Opus packets. Then checks every stored byte against the
// original. For tests only: nothing it writes is to be shared (the game's data).
//   node test/opcm_ioi_node.mjs OUT [--jobs 8] [--root GAME] FILE...   (FILE: an XBox2_*.str, or a scene's .WAV beside
//   its .WHD; with --root, OUT/<FILE's path under GAME>.opcm, else OUT/<FILE's name>.opcm)
import fs from 'node:fs';
import path from 'node:path';
import { makeOpcm, OPUS_APPLICATION } from '../lib/opcm.js';
import { encodeOpusFfmpeg } from './opus_node.mjs';

const args = process.argv.slice(2);
let jobs = 8, root = null;
const files = [];
const out = args.shift();
while (args.length) {
  const a = args.shift();
  if (a === '--jobs') jobs = Number(args.shift());
  else if (a === '--root') root = args.shift();
  else files.push(a);
}
fs.mkdirSync(out, { recursive: true });
const encode = async (pcm48, channels, bitrate) => {
  const r = await encodeOpusFfmpeg(pcm48, channels, 48000, bitrate, OPUS_APPLICATION);  // CELT only, as the page
  return { packets: r.packets, preSkip: r.preSkip48 };
};

const le32 = (b, o) => b.readUInt32LE(o);
const le64 = (b, o) => Number(b.readBigUInt64LE(o));

// Every byte of NAME the .opcm keeps (kind 0) is NAME's; the segments cover NAME in order.
function checkStored(opcm, orig) {
  if (opcm.toString('latin1', 0, 8) !== 'RXOPCM01') throw new Error('not RXOPCM01');
  const size = le64(opcm, 16), segs = le32(opcm, 24), segOff = le64(opcm, 32), storedOff = le64(opcm, 48);
  if (size !== orig.length) throw new Error(`size ${size} != ${orig.length}`);
  let at = 0, pcm = 0, stored = 0;
  for (let i = 0; i < segs; i++) {
    const o = segOff + 32 * i;
    const off = le64(opcm, o), len = le64(opcm, o + 8), kind = le32(opcm, o + 16), src = le64(opcm, o + 24);
    if (off !== at) throw new Error(`segment ${i} at ${off}, expected ${at}`);
    if (kind === 0) {
      if (Buffer.compare(opcm.subarray(storedOff + src, storedOff + src + len), orig.subarray(off, off + len)))
        throw new Error(`segment ${i}: stored bytes differ`);
      stored += len;
    } else pcm += len;
    at += len;
  }
  if (at !== size) throw new Error('segments end early');
  return { pcm, stored };
}

let before = 0, after = 0;
for (const f of files) {
  const t0 = Date.now();
  const d = fs.readFileSync(f);
  const whdPath = f.replace(/\.wav$/i, (m) => (m === '.WAV' ? '.WHD' : '.whd'));
  const extra = { jobs };
  if (/\.wav$/i.test(f) && fs.existsSync(whdPath)) extra.whd = fs.readFileSync(whdPath);
  let last = 0;
  const r = await makeOpcm(d, 128000, (k, n) => {
    if (Date.now() - last > 15000) { last = Date.now(); console.log(`  ${path.basename(f)}: ${k}/${n}`); }
  }, encode, extra);
  if (!r.opcm) { console.log(`${f}: kept (${r.why})`); continue; }
  const bytes = Buffer.from(await r.opcm.arrayBuffer());
  const name = path.join(out, (root ? path.relative(root, f) : path.basename(f)) + '.opcm');
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, bytes);
  const c = checkStored(bytes, d);
  before += d.length; after += bytes.length;
  console.log(`${f}: ${(d.length / 1e6).toFixed(1)} MB -> ${(bytes.length / 1e6).toFixed(1)} MB (${r.streams} sounds as Opus, ` +
              `${r.failed} failed, ${r.unsure} of unclear byte order kept; PCM ${(c.pcm / 1e6).toFixed(1)} MB, stored ` +
              `${(c.stored / 1e6).toFixed(1)} MB, every stored byte checked) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
console.log(`all: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
