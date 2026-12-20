# clippet

Mix and trim clips

## Expectations

1. The user uses shadowplay
2. All clips are saved under a certain root folder, divided into a subfolder for each game
3. The clips have two audio tracks

## Features

### Workflow

1. Configure your clips directory
2. See all your games sorted by most recent clip
   - If the most recent clip has no microphone audio, a warning at the top of this page says the mic might not be recording
3. Each game has a thumbnail representing it
4. Click on a game to see a grid of the clips for that game (with thumbnails)
5. Sorted by most recent first
   - If a clip's microphone track has no audio for its whole duration, the clip gets an error tag
6. Click a clip to open the editor
7. Saving a clip moves the original file to an `archived` subdirectory

Your clips folder and navigation state is persisted across a relaunch.

### Editor

#### Audio

1. Expectation: clips have multiple audio tracks
   - One for microphone, one for system audio
   - Microphone track probably has the audio all in the left channel
2. So, all audio tracks (and their names) should be shown and played
3. All audio tracks have faders for volume control
4. All audio tracks have a "mono" toggle
5. Audio volume and mono status persist across reloads/clips
6. Changing the audio volume or mono should affect the preview in real time with no buffer
7. The microphone track is made mono automatically
   - It is detected by its name (or, for ShadowPlay's untitled pair of tracks, by being the second one)
   - Toggling mono by hand overrides this, and that choice is remembered

#### Video

1. The video should be playable
2. There is a timeline below the video
3. You can set start/end on the timeline by dragging handles
4. You can set start/end by clicking a button like "set start" or "set end"
   - The start/end of each clip is remembered, across clips and relaunches, until the clip is exported
5. You can drag the playhead of the video
6. Hitting J/L skips backwards/forwards by 10 seconds, arrow keys by 5 seconds
7. Hitting K or Space plays/pauses
8. Hitting I/O sets the start/end at the playhead

#### Export

1. The name of the export can be changed
2. Hitting "export" renders the video
3. The audio is mixed via ffmpeg
4. A running export can be cancelled; until it ends, the app stays on that clip

#### Validation

The audio levels in the preview and the export should match as closely as possible, within 0.1dB as measured compared to each individual track (no points if one track is good and the other isn't).

Moments that clip are exempt: where the mix peaks within about half a dB of full scale, or a recorded track is itself clipped, the export may handle the clipping its own way.

#### Performance

If available, the export will use GPU acceleration. The preview could also use GPU acceleration if possible.

The app overall should feel close-to-native. Scrolling should be buttery smooth, and startup times should be kept minimal. All controls are responsive.

Hangs, crashes, and hitches are not acceptable.
