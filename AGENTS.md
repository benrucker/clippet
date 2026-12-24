# Working on Clippet

`README.md` is the public overview. Keep intricate detail out of it.

The spec lives in `docs/`, one file per area. Read the file for the area you are changing, and keep it accurate when behavior changes.

- `docs/library.md`: the games page, a game's recordings and clips, and the clip player
- `docs/editor.md`: audio tracks, the timeline, trimming and keyboard
- `docs/export.md`: rendering, where a clip is saved, and how it records its source
- `docs/audio-levels.md`: how closely the export must match the preview, and the test clip for it
- `docs/performance.md`: responsiveness requirements, and the full-resolution test clip
- `docs/saved-data.md`: the files in the app's data folder, their versions and how to change a format
- `docs/updates.md`: how an installed copy updates itself, and which copies do
- `docs/settings.md`: the settings dialog: the clips folder, the version and the update's status

## After finishing a feature

Install the new build on this machine so the Start menu copy is up to date:

```
pnpm install-app
```

This builds, packages and silently installs over the existing copy. If the installed app was open, it is closed and reopened. Run it once the change is verified, not after every edit.

## Cutting a release

Set `version` in `package.json`, commit, and push a tag named `v` and that version, such as `v1.0.0`. The tag must match the version, or the release stops.

A release that adds a feature takes the next minor version, as `v1.1.0` followed `v1.0.2`. One that only fixes things takes the next patch version.

`.github/workflows/release.yml` then builds the installer and publishes it as a GitHub release, public at once. Edit the release on GitHub to write its notes.

Every installed copy with a lower version number downloads the new one the next time it starts, and offers it. The workflow builds its installers with `CLIPPET_RELEASE` set. A copy built without it, as `pnpm install-app` builds one, is a local build and says so on its update button.

## Useful commands

- `pnpm dev`: run with hot reload
- `pnpm typecheck`: type-check main and renderer
- `pnpm lint`: lint with oxlint. `pnpm lint:fix` applies the safe fixes
- `pnpm fmt`: format with oxfmt. `pnpm fmt:check` only reports
- `pnpm test`: run the unit tests in `test/`. They check the mp4 reader against ffprobe, where the preview and the export place each track's audio, what the Dehum filter takes out and that the export's is the preview's, what a drag on the timeline decodes and shows, which page a click or a thumb button turns to, when letting go of a clip that was dragged out counts as a click, what playback does to the video and the mixer, how a recording's audio is streamed, what a rescan keeps, what is remembered of the mix and of each recording, the order a recording's saves and reads run in, the rules of the selection, the rules of an export's name and encoders, which folder the app keeps its own files in, which copies look for updates and which release a copy takes, what the settings say of an update and when a copy restarts to put one in, how a saved file of each version is upgraded or set aside, and how `pnpm perf` judges a run
- `pnpm test:ui`: build the app and run the UI tests in `test/ui/`. They click through the built app and check what its pages and the disk then hold
- `pnpm perf`: measure playback and timeline drags on the full-resolution test clip, and compare them with earlier runs on this machine. It shows the app's window for under a minute. Run it after a change to playback, the timeline or the editor. `docs/performance.md` has what it measures
- `pnpm perf:ui`: measure startup, page changes, scrolling and key presses on a generated library. It opens the app twice. `docs/performance.md` has what it measures
- `pnpm validate:levels`: check that preview and export audio levels match within 0.1 dB per track, ignoring moments that clip
- `pnpm icon`: regenerate `build/icon.png`

## UI tests

`pnpm test:ui` runs the built app under Playwright. Each test starts the app on its own copy of a small generated library and its own data folder, so it never touches the real clips or `%APPDATA%\clippet`, and it can run while the installed app is open.

- The app's window stays off the screen, and its sound is muted. `pnpm test:ui --headed` shows the window.
- `pnpm test:ui export` runs only the files whose name has "export" in it.
- A test that fails keeps its folder in `test-results/`, with its library, its data folder and a trace. `pnpm exec playwright show-trace <trace.zip>` replays the trace.

A test checks something `docs/` promises, and each file names the part it covers. When a change adds or alters such a promise, add or change the test with it.

- `test/ui/app.ts` starts the app. It also holds how a test finds the things on a page.
- `test/ui/library.ts` describes the library and the files in it.
- Find a control the way a user does: by its role and name, its label or its text.
- The native folder picker and "Show in folder" are answered by the test and never open. Nor does a drag out of the window ever start: the test is told which file it would have carried.
- Of playback, only "Play from start" is tested: that the playhead goes to the start and moves on from it.

## Code style

A pre-commit hook formats and lints the staged files. CI runs the same checks.

ffmpeg argument lists keep each flag on the same line as its value, so they carry `// oxfmt-ignore`. Write new ones the same way.

A label in capitals is centered by its capitals, not by its line. The rule above `.btn` in `app.css` does it, and it needs an element to act on: put the text of a `.btn` in a `<span>`, and add any other new label to that rule.

An indexed read is typed as possibly missing (`noUncheckedIndexedAccess`). Guard it, or give it a default. Use `!` only where the bounds are certain: the per-sample audio loops, and reads the loop condition already bounds.

Code that runs outside render (timers, the animation loop, pointer handlers) reads the latest props through a ref. Write that ref in a `useLayoutEffect`, never during render.

A decision that depends on what happened before is made in a `*State.ts` file. Its functions change nothing: they take what is known and what happened, and return what is known now and what to do. The file beside it keeps the one value that changes and only carries the decisions out. Put a new decision in the `*State.ts` file, with a test.

- `dragWorkerState.ts` and `dragPictureState.ts` decide what a drag on the timeline decodes and shows. `dragWorker.ts` and `dragPicture.ts` carry it out.
- `dragOutState.ts` decides whether a click on a control that a file can be dragged out of is one, or the end of a drag. `useDragOut.ts` carries it out.
- `routeState.ts` decides which page the app is on and what Back and Forward step to. `useRoute.ts` carries it out.
- `transportState.ts` decides what playback, a seek and a drag do to the video, the mixer and the drag picture, frame by frame. `useTransport.ts` tells it what the video and the mixer are doing and carries it out.
- `trimsState.ts` decides what is remembered of a recording when its selection or its mix changes. `trims.ts` keeps it and saves it.
- `mixerLoadState.ts` decides how a recording's audio comes in: whether it fits in memory, when a stream starts around the playhead, how far ahead it reads, and whether the audio at the playhead is ready. `mixer.ts` reads the tracks and feeds the worklet as it decides.

A source file that a unit test loads runs under Node as it is. It may import from `@shared/`, which `test/shared.ts` resolves, and types from anywhere. Any other import needs the file's `.ts` extension, which the renderer's own files do not use, so keep such a file free of them.

A change to the shape of `config.json` or `trims.json` needs a new version and an upgrade step. Never edit a step that has shipped: installed copies have already run it. `test/versioned.test.ts` loads a file of each version that has shipped, so add one for the version being left behind. `docs/saved-data.md` has the rules.

## Safety

An export never changes a recording. It adds a file to the game's `clips` folder, and that file is a real clip from then on.

Test against a throwaway library, not the real one. Start the built app with `--user-data-dir=<folder>` and put a `config.json` in that folder whose `clipsDir` is the throwaway library. The app's settings, trims and caches then stay out of `%APPDATA%\clippet` too.
