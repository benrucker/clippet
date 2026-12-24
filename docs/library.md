# Library

Clippet deals in two kinds of video.

- A recording is a capture as ShadowPlay saved it. Clippet reads recordings and never changes them.
- A clip is a part of a recording that Clippet [exported](export.md).

## Setup

The user chooses a clips folder on the first run, and can change it in the [settings](settings.md). Clippet expects ShadowPlay's layout: one root folder, divided into a subfolder for each game.

- The video files directly inside a game's folder are its recordings.
- The video files in the `clips` folder inside a game's folder are its clips.

## Games page

- Lists every game, sorted by most recent recording.
- Each game has a thumbnail representing it, and says how many recordings it has.
- A game whose recordings are all gone is still listed while it has clips. It is sorted by its most recent clip.
- If the most recent recording has no microphone audio, a warning at the top of the page says the mic might not be recording.

## A game's page

Clicking a game shows its recordings and its clips, on two tabs. Each tab is a grid with thumbnails, most recent first. The page says how many of each the game has, under its name. It opens on Recordings.

### Recordings

- A recording that clips have been cut from says how many, in the top left corner of its picture.
- Once any recording has a clip, a switch offers All or Uncut. Uncut shows only the recordings no clip has been cut from, which are the ones still to go through.
- If a recording's microphone track has no audio for its whole duration, the recording gets an error tag.
- Clicking a recording opens the [editor](editor.md).
- A recording that a clip is being [exported](export.md) from says "Rendering" there instead. It can still be opened.

### Clips

- A clip says which part of its recording it holds.
- A clip whose recording is not in the game's folder says "No recording".
- Clicking a clip plays it.
- Hovering a clip shows a button that shows the file in its folder.
- Dragging a clip out of the window carries its file, as dragging it out of its folder would. Dropped on a Discord message, it is attached to it.

The tab and the switch are remembered for each game until the app closes.

### Thumbnails

A thumbnail that already exists appears at once, as when the tab changes or the app starts. Only a thumbnail that has to be made while its card is on the page fades in.

## Playing a clip

The player shows one clip and nothing else. A clip is a finished file, so there is no mixer, no selection and no export.

- The clip starts playing when the player opens. When the app reopens on the player after a relaunch, it waits for Play.
- A bar under the picture shows where the clip is. Clicking or dragging on it moves there.
- A button beside Play plays the clip from its start.
- The keys are the editor's: `K` or space plays and pauses, `J` and `L` jump 10 seconds, and the arrow keys jump 5. The keyboard icon lists them, as it does in the editor.
- The player names the recording the clip was cut from, and the part it holds.
- "Open recording" opens that recording in the [editor](editor.md) with the part selected. This replaces the selection saved for the recording. The button is not shown for a clip whose recording is gone.
- "Show in folder" shows the clip's file.

## Back and forward

- The mouse's back and forward buttons step through the pages visited, as they do in a browser.
- After a relaunch, Back walks up from the restored page: editor or player, then the game's page, then games.
- A page whose recording, clip or game no longer exists is skipped.

## Persistence

The clips folder and the navigation state persist across a relaunch.
