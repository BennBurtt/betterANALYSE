# ibetterANALYSE

Real-time multichannel audio analyser for macOS, by Benjamin Martin ([benjaminmartin.fr](https://benjaminmartin.fr)). Version V01.1.1.

Panorama by frequency, spectrum (L/R and M/S), spectrogram, sound field (2D, 3D, layers) with correlation and balance, and ITU-R BS.1770-4 / EBU R128 loudness with true peak and delivery targets (EBU, ATSC, Netflix, Disney+, Prime Video, music). Formats from 2.0 to 9.1.6, free panel layout and presets.

## Download

Ready-made apps (Universal, Apple Silicon, Intel) are attached to each Release, or built on demand: **Actions** tab > **Build macOS apps** > **Run workflow**; the zipped apps appear at the bottom of the finished run. Publishing a Release also builds them and attaches the zips.

The apps are not notarised: on first launch, open **System Settings > Privacy & Security** and click **Open Anyway**.

## Build on a Mac

Needed once: Node.js (`brew install node`) and Apple's command line tools (`xcode-select --install`), used to compile the small native module that reads every channel of the audio interface (Chromium itself stops at two channels).

```sh
git clone https://github.com/BennBurtt/betteranalyse.git
cd betteranalyse
npm install
npm run build
npm run install-app
open /Applications/ibetterANALYSE.app
```

- `npm run build`: Apple Silicon app. `npm run build-intel`: Intel. `npm run build-universal`: one app for both. Results go to `dist/`.
- Update later: `git pull && npm install && npm run build && npm run install-app`
- Run without packaging: `npm start`

On first launch macOS asks for microphone access: allow it, it is what lets the app read the audio input.

## Analysing a DAW mix

1. Install BlackHole 16ch (Existential Audio), or use your interface's inputs.
2. Send the mix to it, for example with a multi-output device (your monitors + BlackHole) in Audio MIDI Setup, or an output bus in the DAW.
3. Pick the device in the list at the top left of ibetterANALYSE; the choice is remembered.

## Project layout

- `app/index.html`: the whole interface (one page, also opens in Chrome in stereo).
- `src/`: sources of that page: `engine.js` (FFT, loudness, true peak), `ui.js` (display), `page.html` (layout), `presets.js` (built-in presets). After a change, `npm run page` rebuilds `app/index.html`.
- `main.js`: the app window (Electron); `preload.js`: the bridge to the native module.
- `native/capture.swift`: Core Audio module that reads every channel of an input (up to 64), built by `npm run helper` for Apple Silicon and Intel.
- `tools/make_presets.py`: regenerates `src/presets.js`.
- `.github/workflows/build.yml`: builds the three apps on GitHub.

## Formats and measurement sources

- Formats 2.0 to 9.1.6; channel order ITU-R / SMPTE by default (the Dolby Atmos renderer output order), Film / Pro Tools or DTS.
- L/R downmix (Panorama, "L/R downmix" sources): Lo = L + 0.707·C + 0.707·Ls, Ro = R + 0.707·C + 0.707·Rs (ITU-R BS.775, Dolby Lo/Ro), LFE excluded; formats above 5.1 are first folded to 5.1.
- 5.1 fold-down: Ls = Lss + Lrs, Rs = Rss + Rrs (Dolby standard 7.1 to 5.1 downmix). Wides and heights: approximation (−3 dB to the same side), since the Dolby renderer re-renders spatially and publishes no fixed matrix.
- Loudness: BS.1770-4, L/R/C × 1.0, surrounds × 1.41, LFE excluded; above 5.1, loudness and true peak are measured on the 5.1 fold-down, as Atmos loudness is measured on a 5.1 re-render.
- Sound field particles: optional equal-loudness weighting (ISO 226:2003 contours averaged over 76 to 85 phon).

Known limit: integrated loudness gates on the whole programme. Netflix and Disney+ measure dialogue only (Dialogue Intelligence gating); for those deliveries, confirm with a dialogue-gated meter.
