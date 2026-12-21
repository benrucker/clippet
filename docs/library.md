# Library

## Setup

The user configures a clips directory. clippet expects ShadowPlay's layout: one root folder, divided into a subfolder for each game.

## Games page

- Lists every game, sorted by most recent clip.
- Each game has a thumbnail representing it.
- If the most recent clip has no microphone audio, a warning at the top of the page says the mic might not be recording.

## Clips page

- Clicking a game shows a grid of that game's clips with thumbnails, most recent first.
- If a clip's microphone track has no audio for its whole duration, the clip gets an error tag.
- Clicking a clip opens the [editor](editor.md).
- A clip that is being [exported](export.md) is marked "Rendering" and cannot be opened.

## Back and forward

- The mouse's back and forward buttons step through the pages visited, as they do in a browser.
- After a relaunch, Back walks up from the restored page: editor, then clips, then games.
- A page whose clip or game no longer exists is skipped.
- The editor of a clip that is being exported is skipped too.

## Persistence

The clips folder and the navigation state persist across a relaunch.
