# Todo

## Check the title bar change in the app

The title bar now lies over the page, so the red burst on the games page shows whole. Nobody has looked at this in the app yet. It was checked only in an offscreen copy of the pages, built from the real stylesheet with stand-in cards. The rules are `.bar`, `.view` and `.scroll` in `src/renderer/src/styles/app.css`.

Run the app and check that:

- at the top of the games page, the burst is whole and runs up behind the title bar
- on a scrolled games or clips page, the title bar's lower edge cuts the page off, and nothing shows behind the logo or the breadcrumbs
- over the first 12px of scroll, the paper behind the title bar comes in without a visible jump
- the scrollbar starts below the window's buttons
- during a page turn in either direction, the title bar stays on top of the tear
- the editor and the setup page look as they did
- scrolling a full library is as smooth as before

Delete this section once that is done.

## Queue exports

Only one export runs at a time. While a clip renders, the Export button is off in every other clip's editor.

Let the user hit Export on a second clip and have it wait its turn:

- the main process keeps a queue in `src/main/exporter.ts`, where `exportClip` now refuses a second job
- the title bar readout says how many are waiting, and Cancel says which one it stops
- every queued clip is marked on the clips page and stays closed, as the rendering one does now
- a failure does not stop the exports behind it

## Release to friends with auto-update

Five steps, in order.

The history stays as it is. The old test clip remains in commit `9ddca1c` and in the open pull requests, and the commits keep their author address. Both are fine to publish.

### 1. Curate a new test clip

`scripts/fixtures/just-volleyball.mp4` works, but it was never picked to be the project's public example. Choose a better one.

The new clip should be:

- a real ShadowPlay capture, about 60 seconds long
- two audio tracks, system audio first and microphone second, both with sound
- loud enough in places that a mix clips, because `pnpm validate:levels` tests the clipping exemption on it
- something worth showing as the official test video

Keep the original audio and scale the video down to 640x360, as the current fixture does. That keeps the file near 5 MB.

Then:

- update the file name in `scripts/validate-levels.ts`, `docs/audio-levels.md` and `docs/performance.md`
- swap the full-resolution copy that `docs/performance.md` describes, which git ignores
- run `pnpm validate:levels`

### 2. Tidy the other lines of work

Everything here becomes visible, or goes stale, once the repo is public.

- Four T3 worktrees and the local `tauri-*` branches sit beside `main`. Merge, rebase or delete each one.
- Pull requests 1, 2 and 3 are open. Merge or close them.
- Delete the stale remote branch `claude/init-electron-video-editor-7cBMr`.

### 3. Make the repo public

- Choose a licence and add a `LICENSE` file.
- Add ffmpeg's licence text and a link to its source, because the installer bundles a GPL build of ffmpeg.
- Add install steps to the README: where to download, and that Windows SmartScreen warns on the first run because the build is unsigned. The way past it is "More info", then "Run anyway".
- Change the repo's visibility to public, and check that CI still passes.

### 4. Cut releases

- Step the version in `package.json` down to `0.9.0`. Nothing has been released yet, so test releases can be `0.9.x` and the first one friends get is `1.0.0`.
- Add a `publish` entry to the `build` config in `package.json` that names the GitHub repo. Set `releaseType` to `release`, because electron-builder makes drafts by default and the updater ignores drafts.
- Add `.github/workflows/release.yml`. It runs on a `v*` tag on `windows-latest`, builds, and runs `electron-builder --win nsis --publish always` with `contents: write` permission.
- Write release notes that a friend can read. The updater can show them.

The copy installed on this machine is `1.0.0`. The updater only moves to a higher version, so uninstall it before testing with `0.9.x`.

How versions are bumped after `1.0.0` can wait until then.

The installer is about 148 MB. GitHub allows 2 GB per file, and the blockmap lets the updater fetch only the parts that changed.

### 5. Update from inside the app

- Add `electron-updater`. Check on launch, download in the background, and install when the app quits.
- Show "restart to update" in the title bar once a download is ready.
- Never restart while an export is running or waiting.
- Stay quiet when the check fails, as it will offline.
- Turn the check off in builds that `pnpm install-app` makes. Without that, a local build older than the latest release replaces itself with the released one.
- Write `docs/updates.md`, and add how to cut a release to `AGENTS.md`.

Test it before anyone gets a link. Publish `0.9.0` and `0.9.1`, install the first, and watch it become the second with its settings and pending trims intact. Then release `1.0.0`.

Each release freezes the upgrade steps in `config.json` and `trims.json` as they were shipped. `docs/saved-data.md` has the rules.

### Optional: look into a signing certificate

A signed installer does not trigger the SmartScreen warning. Find out what one costs and what an individual can get. Places to look: Azure Trusted Signing, SignPath's free plan for open source, and a certificate from a certificate authority.
