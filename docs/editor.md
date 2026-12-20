# Editor

## Audio

Clips have multiple audio tracks, one for the microphone and one for system audio. The microphone track probably has all its audio in the left channel.

- The editor shows and plays every audio track, with its name.
- Every track has a fader for volume control and a mono toggle.
- Volume and mono status persist across reloads and clips.
- Changing the volume or mono affects the preview in real time, with no buffer.
- The preview holds every track's decoded audio in memory, which limits how long a clip it can play.
  - A track can be at most about 86 minutes long.
  - All the tracks together can take at most half of the machine's memory. A minute of one track takes 23 MB.
  - Past either limit the video plays without sound and the mix panel says so. The faders and mono toggles still apply to the export.
- The microphone track is made mono automatically.
  - The editor detects it by its name. For ShadowPlay's untitled pair of tracks, it is the second one.
  - Toggling mono by hand overrides this, and the editor remembers that choice.

## Video

- The video is playable.
- A timeline sits below the video.
- The user can drag the playhead.

## Trimming

- Dragging the handles on the timeline sets the start and end.
- Buttons labelled "set start" and "set end" set them too.
- The editor remembers each clip's start and end, across clips and relaunches, until the clip is exported.
- The timeline outside the start and end is faded and covered in halftone dots. The dots stop short of the track names, so the names stay readable.

## Keyboard

- J and L skip backwards and forwards by 10 seconds. The arrow keys skip by 5 seconds.
- K or Space plays and pauses.
- I and O set the start and end at the playhead.
