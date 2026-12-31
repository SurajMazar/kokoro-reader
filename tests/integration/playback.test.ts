/**
 * The reading pipeline end to end with a fake inference provider and a fake
 * <audio> element: sentence order, prefetching, navigation, voice changes,
 * cancellation of stale synthesis, errors, and backend fallback.
 * (Real inference is covered by tests/e2e/inference.spec.ts.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaybackController } from '@/audio/playback-controller';
import type { KokoroProvider } from '@/engine/kokoro/kokoro-provider';
import { ModelManager } from '@/models/model-manager';
import { getVariant, pinnedFile, variantFiles } from '@/models/registry';
import { AppError } from '@/shared/errors';
import type { EngineConfig } from '@/shared/messages/contract';
import { buildDoc } from '@/shared/text/doc';
import type { PlaybackState } from '@/shared/types';

class FakeAudio extends EventTarget {
  src = '';
  playbackRate = 1;
  volume = 1;
  paused = true;
  ended = false;
  preservesPitch = false;
  preload = '';
  error = null;
  async play() {
    this.paused = false;
    this.ended = false;
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
  removeAttribute() {
    this.src = '';
  }
  load() {}
  finish() {
    this.ended = true;
    this.paused = true;
    this.dispatchEvent(new Event('ended'));
  }
}

function fakeProvider(log: string[], delay = 0, fail?: (text: string) => boolean) {
  return {
    ready: { backend: 'wasm', crossOriginIsolated: true, threads: 4, initMs: 1 },
    async initialize(this: { ready: unknown }) {
      return this.ready;
    },
    async synthesize(text: string, { voice, signal }: { voice: string; signal?: AbortSignal }) {
      log.push(`${voice}:${text}`);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (signal?.aborted) throw new AppError('E_CANCELLED');
      if (fail?.(text)) throw new AppError('E_SYNTHESIS', 'boom');
      return { kind: 'pcm' as const, samples: new Float32Array(2400), sampleRate: 24_000, inferenceMs: 5 };
    },
    async cancel() {},
    async dispose() {},
  } as unknown as KokoroProvider;
}

const config: EngineConfig = { engine: 'kokoro', voice: 'af_heart', nepaliVoice: 'ne_chitwan', browserVoice: null, rate: 1.5, volume: 0.8, variantId: 'q8', backend: 'wasm', prefetchSentences: 2, startBufferSentences: 1 };
const doc = buildDoc({
  title: 'Story',
  source: 'custom',
  blocks: [
    { kind: 'paragraph', text: 'One is first. Two is second.' },
    { kind: 'paragraph', text: 'Three starts here. Four ends it.' },
  ],
});

function setup(options: { delay?: number; fail?: (text: string) => boolean } = {}) {
  const log: string[] = [];
  const states: PlaybackState[] = [];
  const ended: [string, boolean][] = [];
  const audio = new FakeAudio();
  const provider = fakeProvider(log, options.delay, options.fail);
  const models = {
    ensureReady: vi.fn(async () => provider),
    providerFor: vi.fn(async () => provider),
    ensureVoice: vi.fn(async () => undefined),
    getState: () => ({ activeBackend: 'wasm' }),
  } as unknown as ModelManager;
  let created = 0;
  const controller = new PlaybackController({
    models,
    browser: { cancel: async () => undefined } as never,
    emitState: (state) => states.push(state),
    onEnded: (id, completed) => ended.push([id, completed]),
    createAudio: () => (created++ === 0 ? audio : new FakeAudio()) as unknown as HTMLAudioElement,
  });
  const last = () => states.at(-1)!;
  const until = async (predicate: (s: PlaybackState) => boolean) => {
    for (let i = 0; i < 200; i++) {
      if (states.length && predicate(last())) return last();
      await new Promise((r) => setTimeout(r, 2));
    }
    throw new Error(`timeout; last ${JSON.stringify(last())}`);
  };
  return { controller, audio, log, states, ended, last, until, models };
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${Math.random()}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('PlaybackController', () => {
  it('plays every sentence in order, prefetches ahead and reports completion', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 0, config);
    const first = await t.until((s) => s.status === 'playing');
    expect(first.sentenceText).toBe('One is first.');
    expect(t.audio.playbackRate).toBe(1.5);
    expect(t.audio.volume).toBe(0.8);
    await t.until(() => t.log.length >= 3); // current + 2 prefetched
    for (let i = 0; i < 4; i++) {
      await t.until((s) => s.sentenceIndex === i && s.status === 'playing');
      t.audio.finish();
    }
    await t.until((s) => s.status === 'ended');
    expect(t.ended).toEqual([['s1', true]]);
    expect(t.log.map((l) => l.split(':')[1])).toEqual(['One is first.', 'Two is second.', 'Three starts here.', 'Four ends it.']);
  });

  it('fast-starts a long sentence: plays its first clause, then the rest, then moves on', async () => {
    const t = setup();
    const long = buildDoc({
      title: 'Long',
      source: 'custom',
      blocks: [{ kind: 'paragraph', text: 'Tomato seedlings need steady warmth, before they can be moved outdoors into the long summer beds. Done.' }],
    });
    await t.controller.load('s1', long, 0, config);
    await t.until((s) => s.status === 'playing');
    expect(t.log[0]).toBe('af_heart:Tomato seedlings need steady warmth,');
    t.audio.finish(); // head ends → tail plays, same sentence stays highlighted
    await t.until(() => t.log.includes('af_heart:before they can be moved outdoors into the long summer beds.'));
    await new Promise((r) => setTimeout(r, 5));
    expect(t.last().sentenceIndex).toBe(0);
    t.audio.finish(); // tail ends → next sentence
    await t.until((s) => s.sentenceIndex === 1 && s.status === 'playing');
    // Going back replays the joined sentence from cache, with no new inference.
    const before = t.log.length;
    await t.controller.control('previous');
    await t.until((s) => s.sentenceIndex === 0 && s.status === 'playing');
    expect(t.log.length).toBe(before);
  });

  describe('start buffer', () => {
    const buffered = { ...config, prefetchSentences: 1, startBufferSentences: 3 };

    it('starts only once the chosen number of sentences is ready', async () => {
      const t = setup({ delay: 10 });
      await t.controller.load('s1', doc, 0, buffered);
      await t.until((s) => s.status === 'buffering');
      expect(t.audio.paused).toBe(true);
      await t.until((s) => s.status === 'playing');
      expect(t.log).toEqual(['af_heart:One is first.', 'af_heart:Two is second.', 'af_heart:Three starts here.']);
      // The buffered sentences then play without waiting.
      const from = t.states.length;
      t.audio.finish();
      await t.until((s) => s.sentenceIndex === 1 && s.status === 'playing');
      expect(t.states.slice(from).some((s) => s.status === 'buffering')).toBe(false);
    });

    it('starts with what is left near the end of the text', async () => {
      const t = setup();
      await t.controller.load('s1', doc, 3, { ...buffered, startBufferSentences: 8 });
      await t.until((s) => s.status === 'playing');
      expect(t.log).toEqual(['af_heart:Four ends it.']);
    });

    it('still starts when a later buffered sentence fails', async () => {
      const t = setup({ fail: (text) => text.startsWith('Three') });
      await t.controller.load('s1', doc, 0, buffered);
      expect((await t.until((s) => s.status === 'playing')).sentenceIndex).toBe(0);
    });

    it('stays paused when paused while filling, and Play uses what was generated', async () => {
      const t = setup({ delay: 10 });
      await t.controller.load('s1', doc, 0, buffered);
      await t.until((s) => s.status === 'buffering');
      await t.until(() => t.log.length === 2); // the first sentence is ready, the second is running
      await t.controller.control('pause');
      const resumed = t.states.length;
      await t.controller.control('play');
      expect(t.states.slice(resumed).map((s) => s.status)).toEqual(['buffering', 'playing']);
      expect(t.log).toHaveLength(3); // the whole buffer, and nothing generated twice

      const other = setup({ delay: 10 });
      await other.controller.load('s2', doc, 0, buffered);
      await other.until((s) => s.status === 'buffering');
      await other.controller.control('pause');
      await new Promise((r) => setTimeout(r, 80));
      expect(other.last().status).toBe('paused');
      expect(other.audio.paused).toBe(true);
    });
  });

  it('stays paused when paused while the engine is loading', async () => {
    const t = setup();
    let ready = () => {};
    const provider = await t.models.providerFor('af_heart', 'q8', 'wasm');
    vi.mocked(t.models.providerFor).mockImplementationOnce(() => new Promise((r) => (ready = () => r(provider))));
    const loading = t.controller.load('s1', doc, 0, config);
    await t.controller.control('pause');
    ready();
    await loading;
    await new Promise((r) => setTimeout(r, 20));
    expect(t.last().status).toBe('paused');
    await t.controller.control('play');
    await t.until((s) => s.status === 'playing');
  });

  it('navigates by sentence and paragraph, and seeks', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 0, config);
    await t.until((s) => s.status === 'playing');
    await t.controller.control('next-block');
    expect((await t.until((s) => s.status === 'playing' && s.sentenceIndex === 2)).blockId).toBe(1);
    await t.controller.control('previous');
    await t.until((s) => s.sentenceIndex === 1 && s.status === 'playing');
    await t.controller.control('seek', 3);
    await t.until((s) => s.sentenceIndex === 3 && s.status === 'playing');
    await t.controller.control('previous-block');
    await t.until((s) => s.sentenceIndex === 2);
  });

  it('pauses, resumes and changes speed without regenerating audio', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 0, config);
    await t.until((s) => s.status === 'playing');
    await t.controller.control('toggle');
    expect(t.last().status).toBe('paused');
    expect(t.audio.paused).toBe(true);
    const synthesized = t.log.length;
    await t.controller.set({ rate: 2 });
    expect(t.audio.playbackRate).toBe(2);
    await t.controller.control('play');
    expect(t.last().status).toBe('playing');
    expect(t.log.length).toBe(synthesized);
  });

  it('after a voice change while paused, Play re-synthesizes the current sentence in the new voice', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 1, config);
    await t.until((s) => s.status === 'playing' && s.sentenceIndex === 1);
    await t.controller.control('pause');
    const staleSrc = t.audio.src;
    await t.controller.set({ voice: 'bf_emma' });
    expect(t.last().status).toBe('paused');
    expect(t.audio.src).toBe('');
    await t.controller.control('play');
    const state = await t.until((s) => s.status === 'playing');
    expect(state.voice).toBe('bf_emma');
    expect(state.sentenceIndex).toBe(1);
    expect(t.log).toContain('bf_emma:Two is second.');
    expect(t.audio.src).not.toBe(staleSrc);
  });

  it('a finished reading can be replayed, also after changing the voice', async () => {
    const t = setup();
    const one = buildDoc({ title: 'One', source: 'selection', blocks: [{ kind: 'paragraph', text: 'Watch the generation loop.' }] });
    await t.controller.load('s1', one, 0, config);
    await t.until((s) => s.status === 'playing');
    t.audio.finish();
    await t.until((s) => s.status === 'ended');
    await t.controller.control('play');
    await t.until((s) => s.status === 'playing' && s.sentenceIndex === 0);
    t.audio.finish();
    await t.until((s) => s.status === 'ended');
    await t.controller.set({ voice: 'bm_lewis' });
    await t.controller.control('play');
    const replay = await t.until((s) => s.status === 'playing');
    expect(replay.voice).toBe('bm_lewis');
    expect(t.log).toContain('bm_lewis:Watch the generation loop.');
  });

  it('regenerates from the current sentence when the voice changes', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 1, config);
    await t.until((s) => s.status === 'playing' && s.sentenceIndex === 1);
    await t.controller.set({ voice: 'bf_emma' });
    await t.until((s) => s.status === 'playing' && s.voice === 'bf_emma');
    expect(t.log).toContain('bf_emma:Two is second.');
  });

  it('a new session cancels the old one; stale audio never plays', async () => {
    const t = setup({ delay: 15 });
    void t.controller.load('old', doc, 0, config);
    await new Promise((r) => setTimeout(r, 3));
    const other = buildDoc({ title: 'New', source: 'selection', blocks: [{ kind: 'paragraph', text: 'Fresh words only.' }] });
    await t.controller.load('new', other, 0, config);
    const state = await t.until((s) => s.status === 'playing');
    expect(state.sessionId).toBe('new');
    expect(state.sentenceText).toBe('Fresh words only.');
    expect(t.states.filter((s) => s.sessionId === 'old' && s.status === 'playing')).toHaveLength(0);
  });

  it('surfaces synthesis errors and recovers on retry', async () => {
    let failing = true;
    const t = setup({ fail: () => failing });
    await t.controller.load('s1', doc, 0, config);
    const failed = await t.until((s) => s.status === 'error');
    expect(failed.error?.code).toBe('E_SYNTHESIS');
    failing = false;
    await t.controller.control('play');
    await t.until((s) => s.status === 'playing');
  });

  it('rejects text Kokoro cannot pronounce instead of reading garbage', async () => {
    const t = setup();
    const japanese = buildDoc({ title: 'JP', source: 'selection', blocks: [{ kind: 'paragraph', text: 'これは日本語の文章です。音声合成のテストです。' }] });
    await t.controller.load('s1', japanese, 0, config);
    expect((await t.until((s) => s.status === 'error')).error?.code).toBe('E_UNSUPPORTED_LANGUAGE');
  });

  it('pausing while play() is still starting is not reported as a playback failure', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 0, config);
    await t.until((s) => s.status === 'playing');
    // The next play() is interrupted by pause() before it starts, as browsers do.
    t.audio.play = () => Promise.reject(new DOMException('The play() request was interrupted by a call to pause().', 'AbortError'));
    await t.controller.control('pause');
    await t.controller.control('restart');
    await new Promise((r) => setTimeout(r, 10));
    expect(t.states.some((s) => s.status === 'error')).toBe(false);
  });

  it('stop clears the session', async () => {
    const t = setup();
    await t.controller.load('s1', doc, 0, config);
    await t.until((s) => s.status === 'playing');
    t.controller.stop();
    expect(t.last().status).toBe('idle');
    expect(t.ended).toEqual([['s1', false]]);
    expect(t.controller.sessionId).toBeNull();
  });

  it('reads Devanagari sentences with the Nepali voice and the rest with the main voice', async () => {
    const t = setup();
    const mixed = buildDoc({
      title: 'Mixed',
      source: 'custom',
      blocks: [{ kind: 'paragraph', text: 'Hello there. नमस्ते, तपाईंलाई कस्तो छ? Goodbye now.' }],
    });
    await t.controller.load('s1', mixed, 0, config);
    const speaking: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
      speaking.push((await t.until((s) => s.sentenceIndex === i && s.status === 'playing')).speakingVoice);
      t.audio.finish();
    }
    // The player names the voice actually reading, while the main voice stays selected.
    expect(speaking).toEqual(['af_heart', 'ne_chitwan', 'af_heart']);
    expect(t.last().voice).toBe('af_heart');
    await t.until((s) => s.status === 'ended');
    expect(t.log).toEqual(['af_heart:Hello there.', 'ne_chitwan:नमस्ते, तपाईंलाई कस्तो छ?', 'af_heart:Goodbye now.']);
    // Each sentence asked for the engine of its own voice.
    const asked = (t.models.providerFor as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0]);
    expect(new Set(asked)).toEqual(new Set(['af_heart', 'ne_chitwan']));
  });

  it('a Nepali page starts on the Nepali engine without loading Kokoro first', async () => {
    const t = setup();
    const nepali = buildDoc({ title: 'नेपाल', source: 'custom', blocks: [{ kind: 'paragraph', text: 'नेपाल एउटा सुन्दर देश हो। यहाँ हिमाल छन्।' }] });
    await t.controller.load('s1', nepali, 0, config);
    await t.until((s) => s.status === 'playing');
    expect((t.models.providerFor as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe('ne_chitwan');
    expect(t.models.ensureReady).not.toHaveBeenCalled();
  });

  it('picking a Nepali voice mid-session changes the Nepali voice, not the main voice', async () => {
    const t = setup();
    const mixed = buildDoc({ title: 'Mixed', source: 'custom', blocks: [{ kind: 'paragraph', text: 'नमस्ते साथी। Hello friend, how are you today?' }] });
    await t.controller.load('s1', mixed, 0, config);
    await t.until((s) => s.status === 'playing');
    await t.controller.set({ voice: 'ne_google_03' });
    await t.until(() => t.log.includes('ne_google_03:नमस्ते साथी।'));
    expect(t.last().voice).toBe('af_heart');
    t.audio.finish();
    await t.until(() => t.log.includes('af_heart:Hello friend, how are you today?'));
  });

  it('exports a mixed document as one 24 kHz file', async () => {
    const t = setup();
    const piper = {
      async synthesize(text: string, { voice }: { voice: string }) {
        t.log.push(`${voice}:${text}`);
        return { kind: 'pcm' as const, samples: new Float32Array(2205), sampleRate: 22_050, inferenceMs: 1 };
      },
    };
    const kokoro = await (t.models.ensureReady as unknown as () => Promise<unknown>)();
    (t.models.providerFor as ReturnType<typeof vi.fn>).mockImplementation(async (voice: string) => (voice.startsWith('ne_') ? piper : kokoro));
    const mixed = buildDoc({ title: 'Mixed', source: 'custom', blocks: [{ kind: 'paragraph', text: 'One. दुई। Three.' }] });
    const result = await t.controller.exportWav(mixed, 'af_heart', 1, config);
    expect(t.log).toEqual(['af_heart:One.', 'ne_chitwan:दुई।', 'af_heart:Three.']);
    // 0.1 s per sentence at 24 kHz plus two 0.12 s gaps.
    expect(result.durationSeconds).toBeCloseTo(0.5, 1);
  });

});

describe('ModelManager backend selection', () => {
  beforeEach(() => {
    // Every pinned file is "cached" with its pinned hash.
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => {
          const rest = url.split(/\/resolve\/[0-9a-f]{40}\//)[1]!;
          const path = url.includes('/rhasspy/piper-voices/') ? `piper-voices/${rest}` : rest;
          return new Response('x', { headers: { 'x-kokoro-sha256': pinnedFile(path).sha256, 'content-length': '1' } });
        },
        keys: async () => [],
      }),
    });
  });

  it('falls back to WASM when WebGPU fails its readiness inference', async () => {
    const tried: string[] = [];
    const manager = new ModelManager({
      onState: () => undefined,
      hasWebGpu: () => true,
      createProvider: (_variant, backend) =>
        ({
          ready: null,
          async initialize(this: { ready: unknown }) {
            tried.push(backend);
            if (backend === 'webgpu') throw new AppError('E_WEBGPU_UNAVAILABLE', 'adapter lost');
            this.ready = { backend: 'wasm', crossOriginIsolated: true, threads: 4, initMs: 3 };
            return this.ready;
          },
          async dispose() {},
        }) as unknown as KokoroProvider,
    });
    await manager.ensureReady('fp32', 'auto');
    expect(tried).toEqual(['webgpu', 'wasm']);
    const state = manager.getState();
    expect(state.status).toBe('ready');
    expect(state.activeBackend).toBe('wasm');
    expect(state.error?.code).toBe('E_WEBGPU_UNAVAILABLE');
  });

  describe('GPUs that distort speech', () => {
    const APPLE = { vendor: 'apple', architecture: 'metal-3' };
    const INTEL = { vendor: 'intel', architecture: 'gen-12lp' };

    function managerOn(gpu: { vendor: string; architecture: string }, distorts = false) {
      const tried: string[] = [];
      const manager = new ModelManager({
        onState: () => undefined,
        hasWebGpu: () => true,
        detectGpu: async () => gpu,
        createProvider: (_variant, backend, checkSpeech) =>
          ({
            ready: null,
            async initialize(this: { ready: unknown }) {
              tried.push(checkSpeech ? `${backend}+check` : backend);
              if (checkSpeech && distorts) throw new AppError('E_WEBGPU_DISTORTED');
              this.ready = { backend, crossOriginIsolated: true, threads: 4, initMs: 3 };
              return this.ready;
            },
            async dispose() {},
          }) as unknown as KokoroProvider,
      });
      return { manager, tried };
    }

    beforeEach(() => {
      const items = new Map<string, string>();
      vi.stubGlobal('localStorage', { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) });
    });

    it('checks the speech of a GPU once, then trusts it', async () => {
      const first = managerOn(APPLE);
      await first.manager.ensureReady('fp32', 'auto');
      const second = managerOn(APPLE);
      await second.manager.ensureReady('fp32', 'auto');
      expect([...first.tried, ...second.tried]).toEqual(['webgpu+check', 'webgpu']);
      expect(second.manager.getState().error).toBeNull();
    });

    it('checks again when the GPU changes', async () => {
      await managerOn(APPLE).manager.ensureReady('fp32', 'auto');
      const other = managerOn({ vendor: 'amd', architecture: 'rdna-3' });
      await other.manager.ensureReady('fp32', 'auto');
      expect(other.tried).toEqual(['webgpu+check']);
    });

    it('uses the CPU when the GPU distorts speech, says why, and remembers it', async () => {
      const first = managerOn(APPLE, true);
      await first.manager.ensureReady('fp32', 'auto');
      expect(first.tried).toEqual(['webgpu+check', 'wasm']);
      expect(first.manager.getState()).toMatchObject({ status: 'ready', activeBackend: 'wasm', error: { code: 'E_WEBGPU_DISTORTED' } });

      const second = managerOn(APPLE, true);
      await second.manager.ensureReady('fp32', 'webgpu');
      expect(second.tried).toEqual(['wasm']);
      expect(second.manager.getState().error?.code).toBe('E_WEBGPU_DISTORTED');
    });

    it('avoids Intel GPUs on Auto, and checks them when WebGPU is chosen', async () => {
      const { manager, tried } = managerOn(INTEL);
      await manager.ensureReady('fp32', 'auto');
      expect(tried).toEqual(['wasm']);
      expect(manager.getState().error?.code).toBe('E_WEBGPU_UNRELIABLE');
      await manager.ensureReady('fp32', 'webgpu');
      expect(tried).toEqual(['wasm', 'webgpu+check']);
      expect(manager.getState()).toMatchObject({ activeBackend: 'webgpu', error: null });
    });

    it('applies a changed backend without waiting for the engine to unload', async () => {
      const { manager, tried } = managerOn(APPLE);
      await manager.ensureReady('fp32', 'auto');
      await manager.ensureReady('fp32', 'webgpu');
      expect(tried).toEqual(['webgpu+check']);
      await manager.ensureReady('fp32', 'wasm');
      expect(tried).toEqual(['webgpu+check', 'wasm']);
      expect(manager.getState().activeBackend).toBe('wasm');
    });
  });

  it('validation finishes in a settled state (never stuck on "verifying")', async () => {
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => {
          const rest = url.split(/\/resolve\/[0-9a-f]{40}\//)[1]!;
          const path = url.includes('/rhasspy/piper-voices/') ? `piper-voices/${rest}` : rest;
          return new Response('x', { headers: { 'x-kokoro-sha256': pinnedFile(path).sha256, 'content-length': '1' } });
        },
        keys: async () => [],
        delete: async () => true,
      }),
    });
    const modelStore = await import('@/models/model-store');
    vi.spyOn(modelStore, 'validateCached').mockResolvedValue(true);
    const manager = new ModelManager({ onState: () => undefined, hasWebGpu: () => false });
    await manager.validate('q8');
    expect(manager.getState().status).toBe('downloaded');
  });

  it('never claims WebGPU just because navigator.gpu exists', () => {
    const manager = new ModelManager({ onState: () => undefined, hasWebGpu: () => true });
    expect(manager.backendOrder(getVariant('q8'), 'auto')).toEqual(['wasm']);
    expect(manager.backendOrder(getVariant('fp32'), 'auto')).toEqual(['webgpu', 'wasm']);
    expect(manager.backendOrder(getVariant('fp32'), 'wasm')).toEqual(['wasm']);
    // q8 and fp16 produced garbled speech on WebGPU, so even an explicit WebGPU preference keeps them on WASM.
    expect(manager.backendOrder(getVariant('q8'), 'webgpu')).toEqual(['wasm']);
    expect(manager.backendOrder(getVariant('fp16'), 'webgpu')).toEqual(['wasm']);
    expect(new ModelManager({ onState: () => undefined, hasWebGpu: () => false }).backendOrder(getVariant('fp32'), 'webgpu')).toEqual(['wasm']);
  });

  it('shares one initialization between concurrent callers', async () => {
    let inits = 0;
    const manager = new ModelManager({
      onState: () => undefined,
      hasWebGpu: () => false,
      createProvider: () =>
        ({
          ready: null,
          async initialize(this: { ready: unknown }) {
            inits++;
            await new Promise((r) => setTimeout(r, 5));
            this.ready = { backend: 'wasm', crossOriginIsolated: false, threads: 1, initMs: 5 };
            return this.ready;
          },
          async dispose() {},
        }) as unknown as KokoroProvider,
    });
    const [a, b] = await Promise.all([manager.ensureReady('q8', 'auto'), manager.ensureReady('q8', 'auto')]);
    expect(a).toBe(b);
    expect(inits).toBe(1);
    expect(variantFiles(getVariant('q8')).map((f) => f.path)).toContain('onnx/model_quantized.onnx');
  });

  it('serves Nepali voices from the Piper engine once their pack is cached, and keeps Kokoro unloaded', async () => {
    const cached = new Set<string>();
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (url: string) => {
          if (!cached.has(url)) return undefined;
          const rest = url.split(/\/resolve\/[0-9a-f]{40}\//)[1]!;
          return new Response('x', { headers: { 'x-kokoro-sha256': pinnedFile(`piper-voices/${rest}`).sha256, 'content-length': '1' } });
        },
        keys: async () => [],
        delete: async (url: string) => cached.delete(url),
      }),
    });
    const { packFiles, getPack } = await import('@/engine/piper/voices');
    const { fileUrl } = await import('@/models/registry');
    for (const file of packFiles(getPack('ne-chitwan'))) cached.add(fileUrl(file.path));
    let piperInits = 0;
    const piper = {
      ready: null as unknown,
      async initialize() {
        piperInits++;
        this.ready = { backend: 'wasm', crossOriginIsolated: true, threads: 2, initMs: 1 };
        return this.ready;
      },
      async dispose() {},
    };
    const createProvider = vi.fn();
    const manager = new ModelManager({ onState: () => undefined, hasWebGpu: () => false, createProvider, createPiper: () => piper as never });
    const state = await manager.refresh('q8');
    expect(state.packs['ne-chitwan']!.status).toBe('downloaded');
    expect(state.packs['ne-google']!.status).toBe('not-downloaded');
    expect(await manager.providerFor('ne_chitwan', 'q8', 'auto')).toBe(piper);
    expect(await manager.providerFor('ne_chitwan', 'q8', 'auto')).toBe(piper);
    expect(piperInits).toBe(1);
    expect(createProvider).not.toHaveBeenCalled();
    await manager.deletePack('ne-chitwan');
    expect(manager.getState().packs['ne-chitwan']!.status).toBe('not-downloaded');
    expect(cached.size).toBe(0);
  });

  it('a status refresh racing a finishing download never reverts it to "downloading"', async () => {
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async () => {
          await new Promise((r) => setTimeout(r, 2));
          return undefined;
        },
        keys: async () => [],
      }),
    });
    const manager = new ModelManager({ onState: () => undefined, hasWebGpu: () => false });
    const internal = manager as unknown as { set: (patch: object) => void };
    internal.set({ status: 'downloading' });
    const refreshing = manager.refresh('q8');
    // The download completes while refresh is still reading the cache.
    await new Promise((r) => setTimeout(r, 3));
    internal.set({ status: 'downloaded' });
    await refreshing;
    expect(manager.getState().status).toBe('downloaded');
  });
});
