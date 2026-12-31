/**
 * Voice blending and the start buffer with real Kokoro inference: a blend is
 * made in the settings page, read aloud, and exported next to its two voices.
 */
import { bgRequest, expect, openExtensionPage, test, waitForPlayback } from './fixtures';

const BLEND = 'af_heart(60)+bm_george(40)';
const SENTENCES = ['The garden wakes slowly.', 'Birds sing above the wall.', 'Rain falls on the roof.', 'Then the sun returns.'];

const doc = (id: string, texts: string[]) => ({
  id,
  title: id,
  source: 'custom',
  blocks: texts.map((text, i) => ({ id: i, kind: 'paragraph', text })),
  sentences: texts.map((text, i) => ({ id: i, blockId: i, start: 0, end: text.length, text })),
});

test('a blend is saved in settings, read aloud after the start buffer fills, exported and deleted', async ({ context, extensionId, serviceWorker }) => {
  test.setTimeout(600_000); // may include the model download
  const page = await openExtensionPage(context, extensionId, 'options/index.html#voices');
  await page.getByLabel('Second voice').selectOption('bm_george');
  await page.getByLabel('Mix').fill('40');
  await expect(page.getByText('60% Heart, 40% George · US pronunciation')).toBeVisible();
  await page.getByRole('button', { name: 'Save and use' }).click();
  const row = page.getByRole('list', { name: 'Voices' }).getByRole('button', { name: /^.*Heart 60 \+ George 40/ }).first();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/voice-blend.png', fullPage: true });

  await page.getByRole('button', { name: 'AI Engine' }).click();
  await page.getByLabel('Start buffer').selectOption('3');
  await page.screenshot({ path: 'test-results/start-buffer.png', fullPage: true });
  await page.evaluate(() => chrome.storage.local.remove('diagnostics'));

  await bgRequest(page, 'session/start', { doc: doc('Blend', SENTENCES) });
  const playing = await waitForPlayback(serviceWorker, (s) => s.status === 'playing', 600_000);
  expect(playing.voice).toBe(BLEND);
  expect(playing.sentenceIndex).toBe(0);
  const events = await page.evaluate(async () => ((await chrome.storage.local.get('diagnostics')).diagnostics ?? []) as { kind: string; data: { voice?: string } }[]);
  // Newest first: everything after the first-audio event was generated before audio started.
  const before = events.slice(events.findIndex((event) => event.kind === 'first-audio') + 1).filter((event) => event.kind === 'synthesis');
  expect(before.length).toBeGreaterThanOrEqual(3);
  expect(before.every((event) => event.data.voice === BLEND)).toBe(true);
  await bgRequest(page, 'session/control', { action: 'stop' });

  // The mix is a voice of its own: real speech, and different samples from either voice.
  const samples: Record<string, number[]> = {};
  for (const voice of ['af_heart', 'bm_george', BLEND]) {
    const { url } = await bgRequest<{ url: string }>(page, 'export/wav', { doc: doc('Clip', [SENTENCES[0]!]), voice });
    samples[voice] = await page.evaluate(async (blob) => {
      const audio = await new AudioContext({ sampleRate: 24_000 }).decodeAudioData(await (await fetch(blob)).arrayBuffer());
      return [...audio.getChannelData(0)];
    }, url);
  }
  const rms = (values: number[]) => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);
  for (const clip of Object.values(samples)) expect(rms(clip)).toBeGreaterThan(0.01);
  for (const voice of ['af_heart', 'bm_george']) {
    const length = Math.min(samples[voice]!.length, samples[BLEND]!.length);
    const difference = samples[BLEND]!.slice(0, length).map((value, i) => value - samples[voice]![i]!);
    expect(rms(difference)).toBeGreaterThan(0.01);
  }

  // Deleting the blend in use falls back to its main voice.
  await page.getByRole('button', { name: 'Voices', exact: true }).click();
  await page.getByRole('button', { name: 'Delete blend Heart 60 + George 40' }).click();
  await expect(row).toHaveCount(0);
  const settings = await page.evaluate(async () => (await chrome.storage.local.get('settings')).settings as { voice: string; voiceBlends: string[] });
  expect(settings).toMatchObject({ voice: 'af_heart', voiceBlends: [] });

  // Other tests share this profile.
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings as object), startBufferSentences: 1 } });
  });
  await page.close();
});
