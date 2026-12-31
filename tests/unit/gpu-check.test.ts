import { describe, expect, it } from 'vitest';
import { CPU_RENDER, differenceFromCpu, MAX_DIFFERENCE_DB, soundsLikeCpu } from '@/engine/kokoro/gpu-check';
import { BANDS, spectrum } from '@/engine/kokoro/spectrum';

const tone = (hz: number, amplitude: number, seconds = 1.1) =>
  Float32Array.from({ length: Math.round(seconds * 24_000) }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / 24_000));

/**
 * WebGPU minus WebAssembly loudness of one sentence on an Intel Iris Xe,
 * measured from the recordings attached to microsoft/onnxruntime#29807.
 * The first five seconds are nearly right.
 */
const INTEL_ERROR = [
  [2, 2, 2, 0, -1],
  [1, 1, 3, 0, -1],
  [1, 0, 0, 0, -1],
  [0, 0, 1, 1, 3],
  [0, 0, 0, 6, -1],
  [1, -1, 3, 4, 0],
  [-1, 0, 0, 3, -1],
  [-6, -8, -5, 0, 0],
  [-7, -6, -1, -1, -1],
  [-5, -1, -2, 1, -1],
  [0, -5, 1, 11, 8],
  [-3, -1, 5, 0, -4],
  [-7, -8, 5, -5, -2],
  [-17, -20, -7, 2, 0],
  [-17, -12, -2, -9, -2],
  [-18, -7, -2, -4, -25],
];

describe('spectrum', () => {
  it('puts a tone in its frequency band and measures its level', () => {
    const rows = spectrum(tone(1000, 0.1));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveLength(BANDS);
    const [low, high] = rows[0]!;
    expect(high).toBeGreaterThan(low! + 15);
    expect(spectrum(tone(1000, 0.05))[0]![1]).toBe(high! - 6);
  });

  it('treats silence as the floor', () => {
    expect(new Set(spectrum(new Float32Array(24_000)).flat())).toEqual(new Set([-50]));
  });
});

describe('GPU speech check', () => {
  it('accepts the rounding differences of a correct GPU', () => {
    const rows = CPU_RENDER.map((row, i) => row.map((value, band) => value + ((i + band) % 3) - 1));
    expect(differenceFromCpu(rows)).toBe(1);
  });

  it('rejects the distortion measured on an Intel Iris Xe', () => {
    const rows = CPU_RENDER.map((row, i) => row.map((value, band) => value + (INTEL_ERROR[i]?.[band] ?? 0)));
    expect(differenceFromCpu(rows)).toBeGreaterThan(MAX_DIFFERENCE_DB);
  });

  it('rejects speech of another length, silence and noise', () => {
    expect(soundsLikeCpu(tone(1000, 0.1))).toBe(false);
    expect(soundsLikeCpu(new Float32Array(245_400))).toBe(false);
    expect(soundsLikeCpu(Float32Array.from({ length: 245_400 }, (_, i) => Math.sin(i * i) * 0.1))).toBe(false);
  });
});
