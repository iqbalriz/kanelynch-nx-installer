// kanelynch-nx-installer (2026-12-05, the request's step 8: "H.265 movies, Opus audio, LZ4/ZXC packing"): the 16-bit
// PCM sounds of Kane & Lynch: Dead Men (IO Interactive's Glacier engine), for lib/opcm.js (NAME.opcm, the base's
// sdk/include/rex/filesystem/opus_pcm.h; this port's SDK reads 4, 6 and 8 channels as stereo pairs, below).
//
// Two kinds of file hold them (measured on the disc, 2026-12-05; kanelynch-nx docs/kanelynch-notes.md "Media"):
//
// XBox2_<Lang>.str, "IOISNDSTREAM" (little-endian): the streamed sounds, 2,847 MB in the six files.
//   header: "IOISNDSTREAM", u32 9, u32 time, u32 0, u32 the table's offset, u32 entry count, u32 0x800 (alignment), ...
//   table, 72 bytes an entry, at the end of the file:
//     u64 id, u64 offset, u64 size, u64 the format's offset, u32 the format's size (28 or 32), u32 hash,
//     u64 the name's length, u64 the name's offset, u32, u32
//   format (u32 each): kind (20 or 26: 16-bit PCM; 21: XMA, kept as it is), u32 length, channels, rate, bits (16), ...;
//   for kind 26 with 2 channels, word 7 is the number of stereo stems interleaved sample by sample (the level music:
//   4, 6 or 8 channels; checked by the step between neighbouring samples, which is smallest at that channel count).
//   A dialogue line starts with a "LIP " chunk (the lip-sync keys: "LIP ", u32 L, u32 5, u32 0, then about L bytes);
//   its bytes are kept, and the PCM is from 32 bytes past 16 + L to the entry's end. The samples are big-endian, from
//   an even byte of the entry (4,504 of the 6,739 entries of XBox2_Def.str read clearly that way, 9 others).
//   Entries share bytes (the same sound under two names): each range is taken once.
//
// scenes/**/NAME.WAV with NAME.WHD (big-endian): a scene's resident sounds. The WHD's records of 64 bytes from byte
// 0x18: u32 flags, u32 rate, u32 bits, u32 size, u32 size, u32 channels, u32 offset, u32 samples, u32 kind, ...; a
// record with flags 0x10000 lies in NAME.WAV (the others in the .str files, read there); 248 of the 386 MB of WAV.

const OPUS_RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000];
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le64 = (b, o) => le32(b, o) + le32(b, o + 4) * 0x100000000;
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));

// The sound's own rate varies a little from line to line (32,003-32,181 Hz: the game's pitch); its samples are the same
// whatever rate the .opcm says, so the nearest standard rate is given (one resampling filter for all of them).
export function nominalRate(rate) {
  let best = OPUS_RATES[0];
  for (const r of OPUS_RATES) if (Math.abs(r - rate) < Math.abs(best - rate)) best = r;
  return best;
}

// The bit rates (the request: "optimized as much as possible because it will be running on switch"): a stereo pair
// 96 kbit/s (Kameo's choice over 128), mono 48 kbit/s, mono speech at 16 kHz or less 40 kbit/s.
export function bitrateFor(channels, rate) {
  if (channels >= 2) return 96000;
  return rate <= 16000 ? 40000 : 48000;  // CELT only (lib/opcm.js OPUS_APPLICATION): speech 40 rather than 32
}

// The mean step between samples `c` apart (big-endian 16-bit), over up to 2 MB.
function step(b, c) {
  const n = Math.min(b.length, 1 << 21) >> 1;
  let s = 0, k = 0;
  for (let i = c; i < n; i += 7) {
    const a = ((b[2 * i] << 8) | b[2 * i + 1]) << 16 >> 16, p = ((b[2 * (i - c)] << 8) | b[2 * (i - c) + 1]) << 16 >> 16;
    s += Math.abs(a - p);
    k++;
  }
  return k ? s / k : 0;
}

// Whether `b` reads as `ch` interleaved channels: the step at `ch` is the smallest of 1, 2, 4, 6, 8 and under half of
// the step between neighbours.
export function interleaveOk(b, ch) {
  if (ch <= 2) return true;
  const at = step(b, ch);
  for (const c of [1, 2, 4, 6, 8]) if (c !== ch && step(b, c) <= at) return false;
  return at < 0.5 * step(b, 1);
}

// The PCM regions of an IOISNDSTREAM file: [{ name, channels, rate, ranges: [[offset, length]], bitrate }] (big is
// left to the caller: lib/opcm.js's guessBig).
export function regionsIoiStr(d) {
  if (ascii(d, 0, 12) !== 'IOISNDSTREAM') return [];
  const table = le32(d, 0x18), count = le32(d, 0x1c);
  if (table + 72 * count > d.length) return [];
  const out = [];
  const rows = [];
  for (let i = 0; i < count; i++) {
    const e = table + 72 * i;
    const off = le64(d, e + 8), size = le64(d, e + 16), fmtAt = le64(d, e + 24), fmtLen = le32(d, e + 32);
    const nameLen = le64(d, e + 40), nameAt = le64(d, e + 48);
    if (fmtLen < 28 || fmtAt + fmtLen > d.length || off + size > d.length || size < 4096) continue;
    const kind = le32(d, fmtAt), ch0 = le32(d, fmtAt + 8), rate = le32(d, fmtAt + 12), bits = le32(d, fmtAt + 16);
    if ((kind !== 20 && kind !== 26) || bits !== 16 || (ch0 !== 1 && ch0 !== 2)) continue;
    let channels = ch0;
    if (kind === 26 && ch0 === 2 && fmtLen >= 32) {
      const stems = le32(d, fmtAt + 28);
      if (stems >= 1 && stems <= 4) channels = 2 * stems;
    }
    let start = off;
    if (ascii(d, off, 4) === 'LIP ') start = off + 16 + le32(d, off + 4) + 32;
    const fb = channels * 2;
    start = off + Math.ceil((start - off) / fb) * fb;
    let len = off + size - start;
    len -= len % fb;
    if (len < 4096) continue;
    const name = nameAt + nameLen <= d.length ? ascii(d, nameAt, Math.min(nameLen, 256)).replace(/\u0000.*$/s, '') : `#${i}`;
    rows.push({ name, channels, rate, start, len });
  }
  rows.sort((a, b) => a.start - b.start || b.len - a.len);
  let end = 0;
  for (const r of rows) {
    if (r.start < end) continue;  // the same bytes under another name (or a part of them): taken once
    if (!interleaveOk(d.subarray(r.start, r.start + r.len), r.channels)) continue;
    const rate = nominalRate(r.rate);
    out.push({ name: r.name, channels: r.channels, rate, ranges: [[r.start, r.len]],
               bitrate: bitrateFor(r.channels, rate) * Math.max(1, r.channels / 2) });
    end = r.start + r.len;
  }
  return out;
}

// The PCM regions of a scene's NAME.WAV, from its NAME.WHD (`whd`).
export function regionsIoiWav(d, whd) {
  if (!whd || whd.length < 0x18 + 64 || be32(whd, 4) !== whd.length) return [];
  const rows = [];
  for (let o = 0x18; o + 64 <= whd.length; o += 4) {
    const flags = be32(whd, o), rate = be32(whd, o + 4), bits = be32(whd, o + 8), size = be32(whd, o + 12);
    const size2 = be32(whd, o + 16), channels = be32(whd, o + 20), off = be32(whd, o + 24), samples = be32(whd, o + 28);
    if (flags !== 0x10000 || bits !== 16 || size !== size2 || (channels !== 1 && channels !== 2)) continue;
    if (rate < 4000 || rate > 96000 || size < 4096 || off + size > d.length || samples * 2 * channels !== size) continue;
    rows.push({ name: `record @0x${o.toString(16)}`, channels, rate, start: off, len: size - (size % (2 * channels)) });
    o += 60;
  }
  rows.sort((a, b) => a.start - b.start || b.len - a.len);
  const out = [];
  let end = 0;
  for (const r of rows) {
    if (r.start < end || (r.start - (r.start % 2)) !== r.start) continue;
    const rate = nominalRate(r.rate);
    out.push({ name: r.name, channels: r.channels, rate, ranges: [[r.start, r.len]], bitrate: bitrateFor(r.channels, rate) });
    end = r.start + r.len;
  }
  return out;
}
