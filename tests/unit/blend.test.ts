import { describe, expect, it } from 'vitest';
import { blendId, blendInfo, isBlend, mixStyles, parseBlend, voiceFilePaths, voiceParts } from '@/engine/kokoro/blend';
import { phonemizerLanguage } from '@/engine/kokoro/voices';
import { isNepaliVoice } from '@/engine/piper/voices';
import { normalizeSettings } from '@/shared/settings';

describe('voice blends', () => {
  it('puts the larger share first, whichever way the mix is entered', () => {
    expect(blendId('af_heart', 'bf_emma', 60)).toBe('af_heart(60)+bf_emma(40)');
    expect(blendId('bf_emma', 'af_heart', 40)).toBe('af_heart(60)+bf_emma(40)');
    expect(blendId('bf_emma', 'af_heart', 50)).toBe('bf_emma(50)+af_heart(50)');
  });

  it('round-trips ids and rejects malformed or unknown ones', () => {
    expect(parseBlend('af_heart(60)+bf_emma(40)')).toEqual([
      { id: 'af_heart', share: 60 },
      { id: 'bf_emma', share: 40 },
    ]);
    for (const id of [
      'af_heart',
      'af_heart(60)+bf_emma(30)', // not 100 %
      'bf_emma(40)+af_heart(60)', // smaller share first
      'af_heart(50)+af_heart(50)',
      'af_heart(99)+bf_nobody(1)',
      'af_heart(60)+ne_chitwan(40)',
      '../af_heart(60)+bf_emma(40)',
      null,
      3,
    ]) {
      expect(isBlend(id), String(id)).toBe(false);
    }
  });

  it('is pronounced like its main voice and is not a Nepali voice', () => {
    expect(phonemizerLanguage(blendId('af_heart', 'bf_emma', 60))).toBe('en-us');
    expect(phonemizerLanguage(blendId('af_heart', 'bf_emma', 40))).toBe('en');
    expect(isNepaliVoice(blendId('af_heart', 'bf_emma', 60))).toBe(false);
  });

  it('needs the files of both voices; a plain voice needs its own', () => {
    expect(voiceFilePaths('af_heart(60)+bf_emma(40)')).toEqual(['voices/af_heart.bin', 'voices/bf_emma.bin']);
    expect(voiceFilePaths('af_sky')).toEqual(['voices/af_sky.bin']);
    expect(voiceParts('af_sky')).toEqual([{ id: 'af_sky', share: 100 }]);
  });

  it('describes a blend for voice lists', () => {
    expect(blendInfo('af_heart(60)+bf_emma(40)')).toMatchObject({ name: 'Heart 60 + Emma 40', language: 'en-US', engine: 'kokoro' });
    expect(blendInfo('af_heart')).toBeNull();
  });

  it('mixes style tables by weight without changing the originals', () => {
    const a = new Float32Array([1, 0, -1]);
    const b = new Float32Array([0, 1, 1]);
    expect([...mixStyles([{ data: a, share: 75 }, { data: b, share: 25 }])]).toEqual([0.75, 0.25, -0.5]);
    expect([...a]).toEqual([1, 0, -1]);
    expect(() => mixStyles([{ data: a, share: 50 }, { data: new Float32Array(2), share: 50 }])).toThrow();
  });

  it('settings keep valid saved blends only, once each', () => {
    const blend = 'af_heart(60)+bf_emma(40)';
    expect(normalizeSettings({ voiceBlends: [blend, 'nonsense', 7, blend] }).voiceBlends).toEqual([blend]);
    expect(normalizeSettings({ voiceBlends: 'x' }).voiceBlends).toEqual([]);
  });
});
