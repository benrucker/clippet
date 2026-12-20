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

## Persistence

The clips folder and the navigation state persist across a relaunch.
