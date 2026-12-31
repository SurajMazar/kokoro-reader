<p align="center"><img src="public/icons/icon-128.png" width="96" alt=""></p>

<h1 align="center">Kokoro Reader</h1>

<p align="center">Listen to any webpage with natural AI speech, generated privately on your own computer.<br>A Chrome extension powered by <a href="https://huggingface.co/hexgrad/Kokoro-82M">Kokoro-82M</a> running locally through ONNX Runtime Web, in English and Nepali.</p>

<p align="center"><a href="https://chromewebstore.google.com/detail/kokoro-reader/jjkkkegnnbehafabbhbolcdnfcjniamj"><b>Add to Chrome from the Chrome Web Store</b></a> · <a href="https://surajmazar.github.io/kokoro-reader/"><b>Explore the website</b></a></p>

<p align="center"><a href="https://chromewebstore.google.com/detail/kokoro-reader/jjkkkegnnbehafabbhbolcdnfcjniamj"><img src="https://img.shields.io/chrome-web-store/v/jjkkkegnnbehafabbhbolcdnfcjniamj?label=Chrome%20Web%20Store" alt="Chrome Web Store version"></a> <a href="https://chromewebstore.google.com/detail/kokoro-reader/jjkkkegnnbehafabbhbolcdnfcjniamj"><img src="https://img.shields.io/chrome-web-store/users/jjkkkegnnbehafabbhbolcdnfcjniamj?label=users" alt="Chrome Web Store users"></a> <a href="https://github.com/SurajMazar/kokoro-reader/actions/workflows/ci.yml"><img src="https://github.com/SurajMazar/kokoro-reader/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a></p>

<p align="center"><img src="docs/screenshots/in-page-player-light.png" width="820" alt="A web article being read aloud, with the spoken sentence highlighted and the Kokoro Reader player in the corner"></p>

Select a paragraph and click the speaker. Right-click to read a whole page. Open long articles in a clean Smart Reader and listen like an audiobook, with each sentence highlighted as it is spoken. No account, no cloud, no tracking: your text never leaves your device.

## Features

- **Select and listen.** A speaker button appears next to any text selection (Shadow-DOM isolated, follows scrolling, RTL-aware), or right-click → *Read with Kokoro*.
- **Read pages.** Main-content extraction in DOM order that skips navigation, ads, cookie banners and hidden text; start from the top, from the selected paragraph, from a heading, or where you left off.
- **Smart Reader.** Mozilla Readability extraction into a distraction-free view with contents, progress and time remaining.
- **Follow along.** Sentence and paragraph highlighting through the CSS Custom Highlight API (the page's DOM is never modified), with auto-scroll that yields when you scroll.
- **Player everywhere.** In-page player (mini, compact, expanded), popup, and side panel: play/pause, previous/next sentence and paragraph, seek, volume, speed 0.5–3× with natural pitch, voice switching.
- **28 English Kokoro voices** (US and UK) with previews, favorites, recents and voice profiles (docs, news, novels, casual).
- **Voice blending.** Mix two Kokoro voices into one of your own and use it anywhere a voice can be chosen.
- **Nepali.** 19 Nepali voices (Piper). Nepali text is detected sentence by sentence and read by your Nepali voice automatically, so pages that mix Nepali and English just work. Each voice pack (60 or 73 MB) downloads on first use.
- **Listen Later** queue that plays back to back, bookmarks, and optional local history with resume.
- **Your own text.** Paste, type or import `.txt`/`.md`/`.html`, then export a WAV file.
- **Keeps playing** when you switch tabs or close the popup; restores itself if Chrome unloads the audio engine.
- **Keyboard shortcuts**, dark mode, screen-reader labels, reduced motion, high-contrast highlighting.

## How it works

The model runs in a Web Worker inside an MV3 offscreen document. Nepali sentences go to a second worker running a Piper voice (VITS) with a Nepali espeak-ng build. Text is split into sentences, normalized, converted to phonemes with eSpeak NG (WebAssembly), and synthesized one sentence at a time while the previous one plays. Model files come from a pinned Hugging Face revision and are verified by SHA-256 before use. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and the decision record.

| | 8-bit model on CPU (default) | Full-precision model on WebGPU |
| --- | --- | --- |
| Download | 92 MB | 326 MB |
| First audio (engine warm) | 1.5 s | 0.5 s |
| Real-time factor (lower is faster) | 0.95 idle · 1.15 under heavy CPU load | 0.22 |
| Speech intelligibility (Whisper WER) | 0 % | 0 % |

Measured on an Apple M4; details and method in [docs/performance](docs/performance/README.md).

## Install

### From the Chrome Web Store (recommended)

Install [Kokoro Reader from the Chrome Web Store](https://chromewebstore.google.com/detail/kokoro-reader/jjkkkegnnbehafabbhbolcdnfcjniamj). Chrome keeps it up to date automatically.

### From a release ZIP

1. Download `kokoro-reader-<version>.zip` from [Releases](https://github.com/SurajMazar/kokoro-reader/releases) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the unzipped folder.
3. The welcome page opens. Optionally turn on the speaker button for text selections (this asks for access to all sites) and download the model (92 MB, once).

Chrome never updates an unpacked extension. When a newer build exists, Kokoro Reader shows a notice in its popup and under **Settings → About**. To update, unzip the new ZIP into the same folder, replacing the files, then click **Reload** there (or in `chrome://extensions`). Do not remove the extension to update it: removing it also deletes the downloaded voices and your settings.

### Uploading to the Chrome Web Store

The published listing is [Kokoro Reader on the Chrome Web Store](https://chromewebstore.google.com/detail/kokoro-reader/jjkkkegnnbehafabbhbolcdnfcjniamj). To publish a new version, upload `kokoro-reader-<version>.zip` from [Releases](https://github.com/SurajMazar/kokoro-reader/releases) (or `release/` after `npm run package`) as it is. Its `manifest.json` is at the root. Do not unzip and re-compress it: macOS's *Compress* puts everything inside a folder, which the store rejects with "No manifest found in package".

### From source

Requirements: Node.js 20.19+ (tested with 24), npm, Chrome or Chromium 116+.

```bash
git clone https://github.com/SurajMazar/kokoro-reader.git
```

```bash
cd kokoro-reader && npm ci
```

```bash
npm run build
```

Then load the `dist/` folder with **Load unpacked** as above. Model weights are never committed or bundled; the extension downloads them on first use.

## Walkthrough video

[docs/walkthrough/kokoro-reader-walkthrough.mp4](docs/walkthrough/kokoro-reader-walkthrough.mp4) (3:11, 19 chapters, captions) shows the real extension end to end, narrated by Kokoro itself. How it was recorded: [docs/walkthrough/README.md](docs/walkthrough/README.md).

## Continuous integration and delivery

- Every pull request and every push to `main` runs typecheck, lint, unit tests, the production build with manifest validation, a dependency audit, packaging, and the end-to-end suite in real Chromium ([ci.yml](.github/workflows/ci.yml)).
- Every push to `main` also publishes the built extension as the rolling **[latest](https://github.com/SurajMazar/kokoro-reader/releases/tag/latest)** pre-release (`kokoro-reader-latest.zip`), so there is always an installable build of `main`.
- Pushing a `vX.Y.Z` tag (matching `package.json`) builds and publishes a versioned release ([release.yml](.github/workflows/release.yml)).

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Rebuilds `dist/` on change (reload the extension in `chrome://extensions`) |
| `npm run build` | Typecheck, production build, content-script build, manifest validation |
| `npm run typecheck` / `npm run lint` | TypeScript strict / ESLint |
| `npm test` | Unit and integration tests (Vitest, jsdom, React Testing Library) |
| `npm run build:e2e && npm run test:e2e` | End-to-end tests in real Chromium with the built extension and the real model |
| `npm run benchmark` | Measures download, init, time to first audio, real-time factor, underruns and memory |
| `npm run verify:speech` | Exports speech with every supported variant/backend and transcribes it with Whisper (needs `pip install faster-whisper`) |
| `npm run screenshots` | Regenerates `docs/screenshots/` from the running extension |
| `npm run package` | Zips `dist/` into `release/kokoro-reader-<version>.zip` |
| `npm run pin-model` | Regenerates the pinned model manifest (revision, sizes, SHA-256) |

The E2E build (`dist-e2e/`) declares the all-sites host permission up front, because automated browsers cannot click Chrome's permission prompt. Release builds keep it optional.

### Project layout

```
src/
  background/   service worker: router, session coordinator, menus, commands, permissions, offscreen lifecycle
  content/      content script: selection detector, floating button and player (Shadow DOM), page extraction, highlighting
  offscreen/    offscreen document hosting the engine and audio
  workers/      Kokoro inference worker (transformers.js + ONNX Runtime Web), Piper worker (Nepali)
  engine/       TTS provider contract, Kokoro and Piper providers, phonemizers, voices, speech normalizer, browser-speech fallback
  audio/        playback controller, synthesis queue, fast start, WAV encoding
  models/       pinned manifest, registry, verified model store, model manager
  shared/       message contract and validation, settings, storage, text pipeline, extraction, errors
  popup/ options/ reader/ sidepanel/ welcome/ ui/   React pages and shared UI
tests/          unit, integration, e2e, fixture websites
scripts/        manifest, validation, packaging, model pinning, espeak-ng WebAssembly build, icons, speech verification, walkthrough
vendor/         espeak-ng (Nepali) compiled to WebAssembly by scripts/espeak/build.sh
site/           the project website (Three.js), published to GitHub Pages by .github/workflows/pages.yml
```

## Tests

- **131 unit and integration tests**: text segmentation and normalization, article detection on real news-site layouts, Nepali detection and voice routing, update checks, phonemes checked against native espeak-ng and phoneme ids against piper-tts itself, per-sentence voice routing, message validation, settings, errors, WAV encoding, the GPU speech check, the synthesis queue, DOM extraction against the fixture sites, verified downloads with resume and corruption recovery, and the full playback pipeline with a fake engine.
- **15 end-to-end tests** in real Chromium with real inference: select-and-click playback, a mixed Nepali and English page with real Piper inference and Nepali WAV export, page reading with highlighting, every player control, cross-tab playback, session replacement without stale audio, recovery after the audio engine is unloaded, dynamic/SPA/RTL pages, floating-button placement in nested scroll containers, the Smart Reader, WAV export validity (header, duration, non-silent), and model cache persistence across a browser restart with corruption recovery.
- **Speech verification**: Whisper transcribes exported audio for each supported configuration (0 % word error rate).

## Known limitations

- **English and Nepali only.** Kokoro v1.0 has voices for other languages, but they need language-specific phonemizers that were not validated here. Hindi and other Devanagari text is read by the Nepali voice; text in other non-Latin scripts is refused with a clear message instead of being read badly.
- **Nepali voices** are Piper's "medium" quality: clear, but plainer than Kokoro. English words inside Nepali sentences are pronounced by espeak-ng's English rules, as in the voices' training.
- **WebGPU** is used only with the full-precision model; the 8-bit and fp16 models produced garbled audio on WebGPU in testing, so they always run on the CPU. Some GPUs distort the voices ([onnxruntime#29807](https://github.com/microsoft/onnxruntime/issues/29807)), so a GPU must first match a CPU render of a test sentence, and Auto does not use Intel GPUs. If voices still sound distorted, choose *Settings → AI Engine → Execution backend → WebAssembly*.
- **Pages Chrome protects** (chrome:// pages, the Web Store, other extensions) cannot be read. The built-in PDF viewer cannot be scripted, but *Read with Kokoro* on a selection there still works (without highlighting).
- **Cross-origin iframes and closed shadow roots** on a page are not extracted; select the text to read it.
- **CPU speed.** On WebAssembly, Kokoro synthesizes at roughly real time (real-time factor 0.95 on an idle Apple M4, 1.15 under heavy CPU load), so busy machines may pause briefly between sentences; *Settings → AI Engine → Start playing after* builds up a few sentences first. The WebGPU model is about 4× faster.
- **Highlighting** follows sentences, not individual words.
- **Speed changes** apply instantly through pitch-preserving playback rate; very high speeds may sound processed.
- **Import** supports plain text, Markdown and HTML. PDF and Word files must be converted to text first.
- **Context menu and keyboard shortcuts** are implemented but not exercised by the automated tests (Playwright cannot open native menus or trigger Chrome commands); their code paths are shared with tested ones.
- The **browser speech** fallback depends on the operating system's voices and is not covered by automated tests.
- Store updates go through Google's review, so a release reaches Web Store users a few days after it appears on GitHub. Listing materials are in [docs/STORE_LISTING.md](docs/STORE_LISTING.md).

## Privacy and security

Text is processed locally and never transmitted. The only network traffic is the one-time download of the model and any Nepali voice pack from Hugging Face, verified by SHA-256, and, for unpacked installs only, a daily check of the latest version number on GitHub. See [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md) and [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

## License and credits

Kokoro Reader is licensed under the **GNU GPL v3.0 or later** ([LICENSE](LICENSE)), because it bundles eSpeak NG (GPL-3.0-or-later) through the `phonemizer` package. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- Kokoro-82M by hexgrad (Apache-2.0); ONNX export by onnx-community.
- kokoro-js by hexgrad and Xenova (Apache-2.0): voice metadata and the text normalization/phonemization logic ported here.
- transformers.js (Apache-2.0) and ONNX Runtime Web (MIT).
- eSpeak NG (GPL-3.0-or-later) via phonemizer, and built from source for Nepali.
- Nepali voices from [Piper](https://github.com/OHF-Voice/piper1-gpl) (`rhasspy/piper-voices`): *chitwan* (CC0, Chitwan dataset) and *google* (CC-BY-SA-4.0, trained on [OpenSLR 43](https://www.openslr.org/43/) by Google). Piper phoneme handling ported from piper1-gpl (GPL-3.0).
- Mozilla Readability (Apache-2.0), React (MIT), Motion (MIT), Lucide icons (ISC), Tailwind CSS (MIT).
