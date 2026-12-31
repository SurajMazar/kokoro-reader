/**
 * Voice blends: two Kokoro voices mixed into one.
 *
 * A Kokoro voice is a table of style vectors, so a weighted average of two
 * tables is a voice in between. A blend is written as a voice id that says how
 * to make it, e.g. `af_heart(60)+bf_emma(40)`, so it can be stored, sent and
 * routed like any other voice id. The larger share always comes first; it also
 * decides the pronunciation (US or UK), which is read from the id's first letter.
 */
import type { VoiceInfo } from '@/shared/types';
import { getKokoroVoice, voiceFilePath } from './voices';

export interface VoicePart {
  id: string;
  /** Percent of the mix; the parts of a voice add up to 100. */
  share: number;
}

const BLEND = /^([a-z]{2}_[a-z]+)\((\d{1,2})\)\+([a-z]{2}_[a-z]+)\((\d{1,2})\)$/;

/** The id of a mix with `share` percent of `first` and the rest of `second`. */
export function blendId(first: string, second: string, share: number): string {
  const rest = 100 - share;
  return share >= rest ? `${first}(${share})+${second}(${rest})` : `${second}(${rest})+${first}(${share})`;
}

/** The two parts of a blend id, or null when the id is not a valid blend of Kokoro voices. */
export function parseBlend(id: unknown): [VoicePart, VoicePart] | null {
  const match = typeof id === 'string' ? BLEND.exec(id) : null;
  if (!match) return null;
  const parts: [VoicePart, VoicePart] = [
    { id: match[1]!, share: Number(match[2]) },
    { id: match[3]!, share: Number(match[4]) },
  ];
  const [a, b] = parts;
  if (a.id === b.id || a.share < b.share || b.share < 1 || a.share + b.share !== 100) return null;
  return getKokoroVoice(a.id) && getKokoroVoice(b.id) ? parts : null;
}

export function isBlend(id: unknown): id is string {
  return parseBlend(id) !== null;
}

/** The voices a voice id is made of: two for a blend, itself otherwise. */
export function voiceParts(id: string): VoicePart[] {
  return parseBlend(id) ?? [{ id, share: 100 }];
}

/** The model files a Kokoro voice or blend needs. */
export function voiceFilePaths(id: string): string[] {
  return voiceParts(id).map((part) => voiceFilePath(part.id));
}

/** Catalogue entry for a blend, e.g. "Heart 60 + Emma 40"; null for anything else. */
export function blendInfo(id: string): VoiceInfo | null {
  const parts = parseBlend(id);
  if (!parts) return null;
  const main = getKokoroVoice(parts[0].id)!;
  return {
    ...main,
    id,
    name: parts.map((part) => `${getKokoroVoice(part.id)!.name} ${part.share}`).join(' + '),
    targetQuality: '',
    overallGrade: '',
    traits: undefined,
  };
}

/** Weighted average of style tables. */
export function mixStyles(tables: { data: Float32Array; share: number }[]): Float32Array {
  const mixed = new Float32Array(tables[0]!.data.length);
  for (const { data, share } of tables) {
    if (data.length !== mixed.length) throw new Error('Voice files differ in size');
    const weight = share / 100;
    for (let i = 0; i < mixed.length; i++) mixed[i]! += data[i]! * weight;
  }
  return mixed;
}
