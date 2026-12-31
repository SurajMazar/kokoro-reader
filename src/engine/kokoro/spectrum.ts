/**
 * Loudness of speech per frequency band over time, used to tell whether two
 * renders of the same sentence sound the same (see gpu-check.ts).
 */
const FRAME = 1024;
/** Band edges in FFT bins at 24 kHz (23.4 Hz per bin): 280, 700, 2000, 4500, 6000 and 12000 Hz. */
const EDGES = [12, 30, 85, 192, 256, 512];
export const BANDS = EDGES.length - 1;
/** Frames per time slice: 12 × 1024 samples ≈ 0.5 s. */
const SLICE = 12;
/** Quieter than this is inaudible next to speech, so its exact level carries no information. */
const FLOOR_DB = -50;

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let k = 0; k < size / 2; k++) {
      const wr = Math.cos((-2 * Math.PI * k) / size);
      const wi = Math.sin((-2 * Math.PI * k) / size);
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const tr = re[b]! * wr - im[b]! * wi;
        const ti = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a]! += tr;
        im[a]! += ti;
      }
    }
  }
}

/** Loudness in whole dB, one row of BANDS values per half second. */
export function spectrum(samples: Float32Array): number[][] {
  const rows: number[][] = [];
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let start = 0; start + SLICE * FRAME <= samples.length; start += SLICE * FRAME) {
    const energy = new Array<number>(BANDS).fill(0);
    for (let frame = 0; frame < SLICE; frame++) {
      for (let i = 0; i < FRAME; i++) {
        re[i] = samples[start + frame * FRAME + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
        im[i] = 0;
      }
      fft(re, im);
      for (let band = 0; band < BANDS; band++) {
        for (let bin = EDGES[band]!; bin < EDGES[band + 1]!; bin++) energy[band]! += re[bin]! ** 2 + im[bin]! ** 2;
      }
    }
    rows.push(energy.map((value) => Math.max(FLOOR_DB, Math.round(10 * Math.log10(value / (SLICE * FRAME * FRAME / 8) + 1e-12)))));
  }
  return rows;
}
