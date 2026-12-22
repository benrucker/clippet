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

Only one export runs at a time. While a clip renders, the Export button is off in every editor.

Let the user hit Export again, from the same recording or another, and have that clip wait its turn:

- the main process keeps a queue in `src/main/exporter.ts`, where `exportClip` now refuses a second job
- the title bar readout says how many are waiting, and Cancel says which one it stops
- every recording with a clip waiting is marked on its game's page, as the one being rendered from is now
- a failure does not stop the exports behind it

## Choose where Export leaves you

Hitting Export goes back to the game's page. That suits one clip per recording. To cut several clips from one recording, the user has to open it again each time.

Make it a setting: go back to the game's page, or stay in the editor.

- the setting is new and optional in `config.json`, so it needs no new version
- `onExport` in `src/renderer/src/App.tsx` is where the editor is left
- staying only helps once exports queue, because until then the Export button is off while the first clip renders

## Delete a recording from the editor

Add a way to delete the recording that is open in the editor.

- Ask first, in a confirmation dialog.
- Decide what happens to the clips cut from it. They can stay, and then they say "No recording".
- Forget the selection saved for the recording.

## Play from the start

Add a "Play from start" button to the editor.

## Ask before replacing a clip of the same name

Exporting under a name another clip already has saves the new one as `name (2).mp4`.

Ask instead, in a confirmation dialog, and let the user replace the old clip.

## Release to friends with auto-update

Seven steps, in order. A step marked **Ben** waits on a person.

Only `main` is published. It is copied into a new SHA-256 repo that takes over the name `clippet`, and no commit of the copy holds the old test clip. The commits keep their author address.

### 1. Finish the new test clip

The test clip is a 60 second capture of Deadlock's sandbox at 1440p60, recorded alone. It is quiet and cannot clip at any fader setting, so the case that tests the clipping exemption runs on the generated clip.

- Delete `perf/history.jsonl` and run `pnpm perf`, because the earlier runs measured the other clip.
- Delete `scripts/fixtures/just-volleyball-full.mp4`. The recording it was copied from stays in the clip library.

### 2. Get `main` ready to publish

- Remove the T3 worktrees. Their branches are merged.

Nothing else is carried over. The `tauri-*` branches stay in the backup of the old `.git` folder. Pull requests 1, 2 and 3 are left behind with the old repo, and Renovate opens its own again.

### 3. Rehearse the copy

SHA-256 repos on GitHub are a public preview, and a repo's format cannot be changed later.

The copy is one command, run into an empty repo made with `git init --object-format=sha256`:

```
git fast-export --signed-commits=strip --signed-tags=strip --reencode=yes main -- . ':(exclude)scripts/fixtures/just-volleyball.mp4' | git -C <new repo> fast-import
```

A copy made this way is pushed to the private repo `benrucker/clippet-sha256-rehearsal`. Checked on it so far:

- no object in the copy holds the old clip
- every commit keeps its author, dates and message, and the files of the newest commit match this repo's byte for byte
- GitHub takes the push and starts CI on it

Still to check there:

- CI passes
- **Ben** adds the rehearsal repo to the Renovate app, to see that it onboards
- a test release publishes, once step 5 has a release workflow
- T3 Code works in a clone, with its worktrees and checkpoints

If something Clippet depends on fails, the new repo is SHA-1 and the rest of the plan stands. Delete the rehearsal repo either way.

Creating a SHA-256 repo needs GitHub CLI 2.107 or later. The installed one is 2.83.2.

### 4. Move to the new repo

- Rename the old GitHub repo, so the name is free.
- Create `clippet` as a private SHA-256 repo, push `main`, and wait for CI.
- Set what a new repo does not inherit: the description, secret scanning with push protection, private vulnerability reporting, a ruleset against force-pushes and deletion on `main` and on `v*` tags, and approval before a fork's pull request runs CI.
- **Ben** approves making it public, and adds the repo to the Renovate app.
- Swap the `.git` folder of the working folder for the new one, in place. T3 Code and Claude Code find their threads by that folder and by the repo's name, so both keep them. Keep the old `.git` folder as a backup, outside the repo.

### 5. Cut releases

- Add a `publish` entry to the `build` config in `package.json` that names the GitHub repo. Set `releaseType` to `release`, because electron-builder makes drafts by default and the updater ignores drafts.
- Add `.github/workflows/release.yml`. It runs on a `v*` tag on `windows-latest`, builds, and runs `electron-builder --win nsis --publish always` with `contents: write` permission.
- Write release notes that a friend can read. The updater can show them.

The version in `package.json` is `0.9.0`, because nothing has been released yet. Test releases are `0.9.x`, and the first one friends get is `1.0.0`.

How versions are bumped after `1.0.0` can wait until then.

The installer is about 148 MB. GitHub allows 2 GB per file, and the blockmap lets the updater fetch only the parts that changed.

### 6. Update from inside the app

- Add `electron-updater`. Check on launch, download in the background, and install when the app quits.
- Show "restart to update" in the title bar once a download is ready.
- Never restart while an export is running or waiting.
- Stay quiet when the check fails, as it will offline.
- Turn the check off in builds that `pnpm install-app` makes. Without that, a local build older than the latest release replaces itself with the released one.
- Write `docs/updates.md`, and add how to cut a release to `AGENTS.md`.

Test it before anyone gets a link. Publish `0.9.0` and `0.9.1`, install the first, and watch it become the second with its settings and pending trims intact. Then release `1.0.0`.

Each release freezes the upgrade steps in `config.json` and `trims.json` as they were shipped. `docs/saved-data.md` has the rules.

### 7. Clean up

- Delete the old GitHub repo, once the new one has been checked.
- Delete the copies of the old clip that are left on this machine. The backup of the old `.git` folder holds one too, so it is never pushed anywhere.
- Install the released `1.0.0` on this machine in place of the local build.

T3 threads from before the move keep their conversations. Their checkpoints point at commits of the old repo and may not restore.

### Not in this plan: signing the installer

The first releases go out unsigned. `notes/code-signing.md` has what was found about the options, and which one to pick when this comes back.

## Wishlist

Ideas that nobody has designed yet. One that gets picked up moves into a section of its own above.

- Change the playback speed.
- Show the date of a recording somewhere in the UI.
- An option on a track for a highpass filter that takes out 60 Hz hum.
- A settings menu for changing how the app works.
- A scrollbar that lies over the content instead of pushing it to the side.
- An "all clips" view: every clip inline, newest first.
- An option to export two files at once: a more compressed one for Discord, and one closer to full quality to keep.
- Controls to delete a recording and to delete a clip. "Delete a recording from the editor" above covers one of the places.
- A way to see a video's metadata, such as its frame rate and resolution.
- A quick way to step between recordings or clips, such as Previous and Next buttons.
- Link the clips that were trimmed and exported by hand, before Clippet, to the recordings they came from, as well as that can be done.
  - This is a one-off for one library, so it stays out of the repo, unless it becomes a wizard in the setup page or the settings menu.
  - Finding a clip's recording probably means comparing frames.
  - The other way is to make linking by hand quick: the app proposes a match and the user answers yes or no.
