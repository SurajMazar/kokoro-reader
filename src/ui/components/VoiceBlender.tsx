import { Loader2, Play } from 'lucide-react';
import { useState } from 'react';
import { blendId } from '@/engine/kokoro/blend';
import { getKokoroVoice, KOKORO_VOICES } from '@/engine/kokoro/voices';
import { Button, Select } from './primitives';

function KokoroSelect({ label, value, onChange }: { label: string; value: string; onChange: (voice: string) => void }) {
  return (
    <Select label={label} value={value} onChange={onChange} className="min-w-0 flex-1">
      {KOKORO_VOICES.map((voice) => (
        <option key={voice.id} value={voice.id}>
          {voice.name} · {voice.languageLabel.replace('English ', '')}
        </option>
      ))}
    </Select>
  );
}

/** Mixes two Kokoro voices into a new one. */
export function VoiceBlender({
  saved,
  previewing,
  onPreview,
  onSave,
}: {
  saved: string[];
  /** Id of the voice being previewed anywhere on the page. */
  previewing: string | null;
  onPreview: (id: string) => void;
  onSave: (id: string) => void;
}) {
  const [first, setFirst] = useState('af_heart');
  const [second, setSecond] = useState('bf_emma');
  const [share, setShare] = useState(50);
  const same = first === second;
  const id = blendId(first, second, share);
  const name = (voice: string) => getKokoroVoice(voice)!.name;
  const accent = getKokoroVoice(share >= 50 ? first : second)!.language === 'en-GB' ? 'UK' : 'US';
  const mix = `${share}% ${name(first)}, ${100 - share}% ${name(second)}`;

  return (
    <section aria-label="Blend voices" className="mt-3 rounded-xl border-[0.5px] border-line bg-surface p-3 shadow-card">
      <h3 className="text-[12.5px] font-semibold">Blend voices</h3>
      <p className="mt-0.5 text-[11.5px] text-muted">Mix two Kokoro voices into a new one. Pronunciation follows the larger share.</p>
      <div className="mt-2.5 flex items-center gap-2">
        <KokoroSelect label="First voice" value={first} onChange={setFirst} />
        <KokoroSelect label="Second voice" value={second} onChange={setSecond} />
      </div>
      <input
        type="range"
        min={5}
        max={95}
        step={5}
        // Dragging towards a voice gives it more of the mix: the first voice is on the left.
        value={100 - share}
        onChange={(event) => setShare(100 - Number(event.target.value))}
        disabled={same}
        aria-label="Mix"
        aria-valuetext={mix}
        className="mt-3 w-full"
      />
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-muted">{same ? 'Choose two different voices.' : `${mix} · ${accent} pronunciation`}</span>
        <span className="flex gap-2">
          <Button size="sm" onClick={() => onPreview(id)} disabled={same || previewing !== null}>
            {previewing === id ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} />} Preview blend
          </Button>
          <Button size="sm" variant="primary" onClick={() => onSave(id)} disabled={same || saved.includes(id)}>
            {!same && saved.includes(id) ? 'Saved' : 'Save and use'}
          </Button>
        </span>
      </div>
    </section>
  );
}
