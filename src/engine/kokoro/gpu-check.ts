/**
 * Detects GPUs that compute Kokoro incorrectly. ONNX Runtime's WebGPU backend
 * distorts speech on some GPUs without raising any error
 * (microsoft/onnxruntime#29807), typically a few seconds into a sentence, so
 * the engine renders one long sentence and compares it with the CPU's render.
 */
import { spectrum } from './spectrum';

/** Spoken by CHECK_VOICE at speed 1. Changing either requires a new CPU_RENDER. */
export const CHECK_TEXT =
  'Every evening the old lighthouse keeper climbed the narrow stairs, lit the great lamp, and wrote the weather, the tide and the names of passing ships in a heavy leather book.';
export const CHECK_VOICE = 'af_heart';

/** spectrum() of CHECK_TEXT rendered with the full-precision model on WebAssembly. */
export const CPU_RENDER: readonly (readonly number[])[] = [
  [-26, -30, -35, -50, -46],
  [-25, -41, -36, -48, -46],
  [-23, -26, -43, -50, -49],
  [-28, -26, -36, -39, -31],
  [-28, -30, -43, -50, -50],
  [-26, -31, -39, -50, -50],
  [-34, -41, -39, -33, -29],
  [-50, -50, -50, -50, -33],
  [-22, -33, -33, -49, -42],
  [-30, -32, -38, -50, -50],
  [-22, -26, -39, -50, -48],
  [-24, -26, -40, -50, -50],
  [-29, -44, -45, -34, -32],
  [-26, -22, -33, -45, -44],
  [-24, -35, -40, -39, -34],
  [-31, -27, -37, -48, -29],
  [-29, -38, -30, -34, -28],
  [-26, -29, -36, -50, -47],
  [-29, -29, -45, -50, -50],
];

/**
 * Largest acceptable difference in dB. A correct GPU (Apple M4) stays within 1;
 * distorted recordings from an Intel Iris Xe differ from their CPU render by 13 to 20.
 */
export const MAX_DIFFERENCE_DB = 5;

/** Largest loudness difference from the CPU render, or Infinity when the speech has another length. */
export function differenceFromCpu(rows: readonly (readonly number[])[]): number {
  if (rows.length !== CPU_RENDER.length) return Infinity;
  return Math.max(...rows.flatMap((row, i) => row.map((value, band) => Math.abs(value - CPU_RENDER[i]![band]!))));
}

export function soundsLikeCpu(samples: Float32Array): boolean {
  return differenceFromCpu(spectrum(samples)) <= MAX_DIFFERENCE_DB;
}
