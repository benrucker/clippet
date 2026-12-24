# Clippet

> [Clip it! Clip it!](https://youtu.be/F1rleoAkiiE?t=372)

Clippet is the perfect tool for me to use to mix/trim my ShadowPlay clips.

## Why it exists

ShadowPlay/NVIDIA Instant Replay records my microphone in only the left ear, so I enabled the "Separate tracks" feature. To mix the audio back into one track, I used to rely on ffmpeg scripts on my PATH and Windows 10's video trimmer in Photos. This was a multi-step process that involves 3 copies of the same clip just to get it to a point where I can send it to my friends. And it wasn't foolproof either - if my microphone was too quiet in the mix, I'd just have to live with it.

Clippet consolidates the workflow into one app. It makes going through my clips fun again!

## Install

Download the installer from the [latest release](https://github.com/benrucker/clippet/releases/latest) and run it. It installs for your user only and adds a shortcut to the Start menu.

The installer is not yet signed, so Windows SmartScreen may appear the first time you run it. Choose "More info", then "Run anyway".

After that, Clippet updates itself: it downloads a new release in the background, and a button in the title bar restarts it into the new version.

### Note on folder structure

In order to function, Clippet expects your recordings to be divided per-game, as in one root folder contains a subfolder for each game.

## What it does

- Lists your games by newest recording
- Live audio preview
- Easy trimming
- Keyboard shortcuts for playback and trimming
- GPU rendering when available
- Supports multiple clips from one recording
- Warns you when the microphone might not be recording

Your clips get saved to a `clips` folder inside each game folder. The original recording is left where it is.

## Keyboard

| Key         | Action                               |
| ----------- | ------------------------------------ |
| K or Space  | Play or pause                        |
| J, L        | Back or forward 10 seconds           |
| Left, Right | Back or forward 5 seconds            |
| I, O        | Set the start or end at the playhead |

## Development

1. First, install `pnpm` and the Node.js version in `.nvmrc`.
2. Then, clone the repo and install dependencies:

```
git clone https://github.com/benrucker/clippet
cd clippet
pnpm install
```

3. To run Clippet from source, run `pnpm dev`
4. To install from source, run `pnpm install-app`

## Detailed behavior

Additional documentation is in `/docs`:

- [Library](docs/library.md): the games page, a game's recordings and clips, and the clip player
- [Editor](docs/editor.md): audio tracks, the timeline and trimming
- [Export](docs/export.md): rendering, and where a clip is saved
- [Audio levels](docs/audio-levels.md): how closely the export must match the preview
- [Performance](docs/performance.md): responsiveness requirements
- [Saved data](docs/saved-data.md): the app's own files and how their formats change
- [Updates](docs/updates.md): how an installed copy keeps itself up to date
- [Settings](docs/settings.md): the clips folder, the version and the update's status

## License

Copyright (C) 2026 Ben Rucker

Clippet is free software. You may share it and change it under the GNU General Public License, version 3 or any later version. It comes with no warranty. The full text is in [LICENSE](LICENSE).

The installer also holds two programs that Clippet runs. Both are builds of FFmpeg, under version 3 of the same license.

- ffmpeg 6.1.1, built by gyan.dev from [FFmpeg at commit e38092ef93](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)
- ffprobe 4.0.2, built by Zeranoe from [FFmpeg 4.0.2](https://github.com/FFmpeg/FFmpeg/tree/n4.0.2)
