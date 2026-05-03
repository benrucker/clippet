# clap

Mix and trim clips

## Expectations

1. The user uses shadowplay
2. All clips are saved under a certain root folder, divided into a subfolder for each game
3. The clips have two audio tracks

## Features

### Workflow

1. Configure your clips directory
2. See all your games
3. Click on a game to see a grid of the clips for that game (with thumbnails)
4. Sorted by most recent first
5. Click a clip to open the editor
6. Saving a clip moves the original file to an `archived` subdirectory

Your clips folder and navigation state is persisted across a relaunch.

Stretch: an "all games" view that flattens the game folders to show you all the most recent clips.

### Editor

#### Audio

1. Expectation: clips have multiple audio tracks
   - One for microphone, one for system audio
   - Microphone track probably has the audio all in the left channel
2. So, all audio tracks (and their names) should be shown and played
3. All audio tracks have faders for volume control
4. All audio tracks have a "mono" toggle
5. Audio volume and mono status persist across reloads/clips
6. Changing the audio volume or mono should affect the preview live

#### Video

1. The video should be playable
2. There is a timeline below the video
3. You can set start/end on the timeline by dragging handles
4. You can set start/end by clicking a button like "set start" or "set end"
5. You can drag the playhead of the video
6. Hitting J/L skips backwards/forwawrds by 10 seconds
7. Hitting K plays/pauses

#### Export

1. Hitting "save" or "export" saves the video
2. The audio is mixed via ffmpeg

#### Performance

If available, the export will use GPU acceleration. The preview could also use GPU acceleration if wanted but that's not required.

## Tech stack

Electron
Typescript
React?
