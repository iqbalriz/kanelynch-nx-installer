// kanelynch-nx-installer (2026-12-05): what the port read through a NAME.opcm (its opus_pcm_dump: each read written at
// its offset, zeros where nothing was read) against a model of the reader: each stream's own Opus packets decoded by
// ffmpeg (an Ogg file made here), the pre-skip dropped, resampled back by lib/opcm.js's filter, rounded to 16 bits.
// A right reader matches the model to about 50 dB (rr6-nx: 52.5 dB; ffmpeg's newer libopus on x86 against
// devkitPro's 1.3 on AArch64); a wrong channel order, byte order or offset falls to a few dB. Also every stored byte
// the game read equals NAME's.
//   node test/opcm_model_check.mjs ORIGINAL DUMP OPCM [--max 20]
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resample } from '../lib/opcm.js';
import { FFMPEG } from './opus_node.mjs';

const [orig, dumpPath, opcmPath, ...rest] = process.argv.slice(2);
const max = rest[0] === '--max' ? Number(rest[1]) : 20;
const o = fs.readFileSync(opcmPath);
const fd = fs.openSync(orig, 'r');
const dump = fs.readFileSync(dumpPath);
const le64 = (b, p) => Number(b.readBigUInt64LE(p));

// ---- Ogg (RFC 3533 / 7845): one packet a page
const CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  CRC[i] = r >>> 0;
}
function page(packet, granule, seq, flags) {
  const segs = [];
  let n = packet.length;
  while (n >= 255) { segs.push(255); n -= 255; }
  segs.push(n);
  const h = Buffer.alloc(27 + segs.length);
  h.write('OggS', 0, 'latin1');
  h[5] = flags;
  h.writeBigInt64LE(BigInt(granule), 6);
  h.writeUInt32LE(1, 14);
  h.writeUInt32LE(seq, 18);
  h[26] = segs.length;
  segs.forEach((s, i) => { h[27 + i] = s; });
  const p = Buffer.concat([h, packet]);
  let crc = 0;
  for (const b of p) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ b) & 0xff]) >>> 0;
  p.writeUInt32LE(crc, 22);
  return p;
}
function decode(packets, channels, preSkip) {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1; head[9] = channels; head.writeUInt16LE(preSkip, 10); head.writeUInt32LE(48000, 12);
  const tags = Buffer.concat([Buffer.from('OpusTags', 'latin1'), Buffer.from([0, 0, 0, 0, 0, 0, 0, 0])]);
  const pages = [page(head, 0, 0, 2), page(tags, 0, 1, 0)];
  let g = 0;
  packets.forEach((p, i) => { g += 960; pages.push(page(p, g, i + 2, i === packets.length - 1 ? 4 : 0)); });
  // -ss none: ffmpeg drops the pre-skip itself (OpusHead), so sample 0 is the reader's m = 0
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'ogg', '-i', 'pipe:0', '-f', 'f32le', '-ac',
    String(channels), '-ar', '48000', 'pipe:1'], { input: Buffer.concat(pages), maxBuffer: 1 << 30 });
  if (r.status) throw new Error(String(r.stderr));
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
}

// ---- the .opcm
const nStreams = o.readUInt32LE(12), nSeg = o.readUInt32LE(24);
const segOff = le64(o, 32), strOff = le64(o, 40), storedOff = le64(o, 48);
const streams = [];
for (let i = 0; i < nStreams; i++) {
  const p = strOff + 48 * i;
  const ch = o.readUInt16LE(p), rate = o.readUInt32LE(p + 4), big = o.readUInt32LE(p + 8) & 1;
  const preSkip = o.readUInt32LE(p + 12), frames = le64(o, p + 16), count = o.readUInt32LE(p + 24);
  streams.push({ ch, rate, big, preSkip, frames, count, sizes: le64(o, p + 32), packets: le64(o, p + 40) });
}
const segs = [];
for (let i = 0; i < nSeg; i++) {
  const p = segOff + 32 * i;
  segs.push({ off: le64(o, p), len: le64(o, p + 8), kind: o.readUInt32LE(p + 16), stream: o.readUInt32LE(p + 20), src: le64(o, p + 24) });
}
let storedBad = 0, storedRead = 0;
const results = [];
const live = (b) => { for (const x of b) if (x) return true; return false; };
for (const s of segs) {
  const got = dump.subarray(s.off, Math.min(dump.length, s.off + s.len));
  if (!live(got)) continue;
  if (s.kind === 0) {
    const want = Buffer.alloc(got.length);
    fs.readSync(fd, want, 0, got.length, s.off);
    for (let i = 0; i < got.length; i++) if (got[i] && got[i] !== want[i]) { storedBad++; break; }
    storedRead++;
    continue;
  }
  const st = streams[s.stream];
  const pairs = st.ch > 2 ? st.ch / 2 : 1, sub = st.ch > 2 ? 2 : st.ch;
  if (!st.model) {
    const all = [];
    let at = st.packets;
    for (let k = 0; k < st.count * pairs; k++) {
      const n = o.readUInt16LE(st.sizes + 2 * k);
      all.push(o.subarray(at, at + n));
      at += n;
    }
    const dec = [];
    for (let p = 0; p < pairs; p++) dec.push(decode(all.filter((_, k) => k % pairs === p), sub, st.preSkip));
    const n48 = Math.min(...dec.map((d) => d.length / sub));
    const y = new Float32Array(n48 * st.ch);
    for (let f = 0; f < n48; f++) for (let p = 0; p < pairs; p++) for (let c = 0; c < sub; c++) y[f * st.ch + p * sub + c] = dec[p][f * sub + c];
    const back = resample(y, st.ch, 48000, st.rate);
    st.model = new Int16Array(st.frames * st.ch);
    for (let i = 0; i < st.model.length && i < back.length; i++) st.model[i] = Math.max(-32768, Math.min(32767, Math.round(back[i] * 32768)));
  }
  // samples of the segment the game read (a sample whose two dumped bytes are both zero counts as not read)
  let e = 0, sig = 0, n = 0;
  for (let i = 0; i + 1 < got.length; i += 2) {
    const k = (s.src + i) / 2;
    if (!Number.isInteger(k) || k >= st.model.length) continue;
    if (!got[i] && !got[i + 1]) continue;
    const v = st.big ? got.readInt16BE(i) : got.readInt16LE(i);
    const m = st.model[k];
    e += (v - m) ** 2; sig += m * m; n++;
  }
  if (n < 256) continue;
  results.push({ off: s.off, ch: st.ch, rate: st.rate, n, snr: e === 0 ? 99 : 10 * Math.log10(Math.max(sig, 1) / e) });
}
results.sort((a, b) => a.snr - b.snr);
const med = results.length ? results[results.length >> 1].snr : 0;
console.log(`${opcmPath}: stored segments read ${storedRead}, with a byte that differs ${storedBad}; PCM segments ` +
            `read ${results.length}, against the model: median ${med.toFixed(1)} dB, worst ` +
            `${results.length ? results[0].snr.toFixed(1) : '-'} dB; channels read ${[...new Set(results.map((r) => r.ch))]}`);
for (const r of results.slice(0, max)) console.log(`  @0x${r.off.toString(16)} ${r.ch} ch ${r.rate} Hz, ${r.n} samples: ${r.snr.toFixed(1)} dB`);
