# Clippet

Mix and trim clips.

Clippet is a Windows app for ShadowPlay captures. Open a recording, pick the part worth keeping, balance the game audio against your microphone, and export it as a clip.

## Install

Download the installer from the [latest release](https://github.com/benrucker/clippet/releases/latest) and run it. It installs for your Windows user only and adds Clippet to the Start menu.

The installer is not signed, so Windows SmartScreen warns the first time you run it. Choose "More info", then "Run anyway".

## What it expects

- You record with NVIDIA ShadowPlay.
- Your recordings live under one root folder, with a subfolder for each game.
- Each recording has two audio tracks, one for system audio and one for the microphone.

## What it does

- Lists your games by most recent recording, and each game's recordings and clips newest first, with thumbnails.
- Warns you when the microphone might not be recording, and tags recordings whose microphone track is silent.
- Plays the recording with a fader and a mono switch for every audio track. You hear changes as you make them.
- Trims with handles on a timeline, buttons, or the keyboard.
- Exports the part you picked with your mix, on the GPU when one is available. The clip's audio levels match what you heard in the preview.
- Cuts as many clips from one recording as you like, and shows which recordings have none yet.
- Plays a clip back, and opens the recording it was cut from.
- Renders in the background, with progress in the title bar, so you can open the next recording meanwhile.

A clip is saved in a `clips` folder inside its game's folder. Clippet never changes, moves or deletes a recording.

## Keyboard

| Key         | Action                               |
| ----------- | ------------------------------------ |
| K or Space  | Play or pause                        |
| J, L        | Back or forward 10 seconds           |
| Left, Right | Back or forward 5 seconds            |
| I, O        | Set the start or end at the playhead |

## Development

You need pnpm and the Node.js version in `.nvmrc`. `package.json` pins the pnpm version, and pnpm switches to it by itself. ffmpeg comes with the dependencies.

```
pnpm install
pnpm dev
```

`pnpm install-app` builds the Windows installer and installs it on this machine.

## Detailed behaviour

The exact rules live in `docs/`, one file per area.

- [Library](docs/library.md): the games page, a game's recordings and clips, and the clip player
- [Editor](docs/editor.md): audio tracks, the timeline and trimming
- [Export](docs/export.md): rendering, and where a clip is saved
- [Audio levels](docs/audio-levels.md): how closely the export must match the preview
- [Performance](docs/performance.md): responsiveness requirements
- [Saved data](docs/saved-data.md): the app's own files and how their formats change

## Licence

Copyright (C) 2026 Ben Rucker

Clippet is free software. You may share it and change it under the GNU General Public License, version 3 or any later version. It comes with no warranty. The full text is in [LICENSE](LICENSE).

The installer also holds two programs that Clippet runs. Both are builds of FFmpeg, under version 3 of the same licence.

- ffmpeg 6.1.1, built by gyan.dev from [FFmpeg at commit e38092ef93](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)
- ffprobe 4.0.2, built by Zeranoe from [FFmpeg 4.0.2](https://github.com/FFmpeg/FFmpeg/tree/n4.0.2)
