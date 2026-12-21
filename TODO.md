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

## Find a new test clip

`scripts/fixtures/just-volleyball.mp4` has a live microphone track, so it can't go public. Replace it with a clip that is fine to publish.

The new clip should be:

- a real ShadowPlay capture, about 60 seconds long
- two audio tracks, system audio first and microphone second, both with sound
- loud enough in places that a mix clips, because `pnpm validate:levels` tests the clipping exemption on it
- free of other people's voices and anything else private

Keep the original audio and scale the video down to 640x360, as the current fixture does. That keeps the file near 5 MB.

Then:

- update the file name in `scripts/validate-levels.ts`, `docs/audio-levels.md` and `docs/performance.md`
- swap the full-resolution copy that `docs/performance.md` describes, which git ignores
- run `pnpm validate:levels`

## Queue exports

Only one export runs at a time. While a clip renders, the Export button is off in every other clip's editor.

Let the user hit Export on a second clip and have it wait its turn:

- the main process keeps a queue in `src/main/exporter.ts`, where `exportClip` now refuses a second job
- the title bar readout says how many are waiting, and Cancel says which one it stops
- every queued clip is marked on the clips page and stays closed, as the rendering one does now
- a failure does not stop the exports behind it

## Make the repo public

Do these in order.

1. Replace the test clip, as above.
2. Clean the history. The old clip stays in commit `9ddca1c` after it is deleted, and 39 commits carry a personal email address as author. Either rewrite history to drop the file and map the address to the GitHub noreply one, or publish a fresh repo with one squashed commit.
3. Set `git config user.email` to the GitHub noreply address, and turn on "Keep my email addresses private" in GitHub settings.
4. Choose a licence and add a `LICENSE` file.
5. Add ffmpeg's licence text and a link to its source to the release, because the installer bundles a GPL build of ffmpeg.
6. Delete the stale remote branch `claude/init-electron-video-editor-7cBMr`.
7. Change the repo's visibility to public.

Once it is public, add auto-update with `electron-updater`, publishing installers to this repo's GitHub releases.
