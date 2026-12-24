# Editor

The editor opens a recording, and cuts clips from it. The [library](library.md) page says what each is.

The editor opens whole. When the page turns to it, the mix panel already has every track and the timeline its length, so nothing moves or changes size afterwards.

## Audio

Recordings have multiple audio tracks, one for the microphone and one for system audio. The microphone track probably has all its audio in the left channel.

- The editor shows and plays every audio track, with its name.
- The mix panel is as wide as its tracks need and no wider, so it is narrower for a recording with one track.
- Every track has a fader for volume control and a mono toggle. The toggle sits above the fader, under the track's name.
- The microphone track has a Dehum toggle as well, beside its mono toggle: a small key with the curve of a low cut drawn on it. No other track has one. [Dehum](#dehum) has what it does.
- The panel does not print a fader's level. A scale runs beside each fader, and hovering a fader gives its exact level. Double-clicking a fader resets it to 0 dB.
- A recording's mix is its fader levels, its mono toggles and its Dehum toggle together. A change to any is kept across reloads. A recording opens with the first of these it has:
  - the mix last set on that recording
  - the mix last set on any recording of its game
  - the mix last set on any recording at all
  - every fader at 0 dB, only the microphone in mono, and Dehum out
- Changing the volume, mono or Dehum affects the preview in real time, with no buffer.
- An Out meter shows the level of the mix. It stands apart from the tracks, behind a solid rule, because it is not one of them. Its Clip light is level with the mono toggles. It turns red when the mix passes full scale, which clips in the preview and in the export alike. The light stays red until it is clicked.
- The editor detects the microphone track by its name. For ShadowPlay's untitled pair of tracks, it is the second one.

### Dehum

A microphone picks up the mains as a hum, which is distracting once the track is turned up. Dehum takes it out of the microphone track.

- The hum at 60 Hz goes, and so does its first harmonic at 120 Hz. Each is cut by 30 dB or more, also where the mains is a few hundredths of a hertz off.
- Rumble below the hum is turned down: by 14 dB at 40 Hz, and by more below that.
- A voice is left as it was. From 75 Hz up the filter takes off 1 dB or less, and from 150 Hz up nothing. The one exception is the 4 Hz around 120 Hz, which is too narrow a gap to hear on a voice.
- The export has the filter exactly as the preview plays it, from the first sample of the clip.
- It is made for 60 Hz mains. Where the mains is 50 Hz it only turns the hum down, by about 8 dB.
- The track's waveform on the timeline shows the recording as it was captured, with or without the filter.

### Loading the audio

The preview decodes every track's audio into memory, which is what makes seeking and fader moves instant. A recording is loaded this way when all of these are true.

- No track is longer than about 86 minutes.
- All the tracks together take at most half of the machine's memory. A minute of one track takes 23 MB.
- Loading them would leave at least 2 GB of the memory that is free when the recording opens.

The decode runs from the start of the recording and takes a few seconds on a long one. Sound does not wait for it. Where the playhead is more than a minute ahead of the decode, as when a long recording opens on a saved selection or the user jumps far ahead, the mixer streams the audio there from disk until the whole tracks are in. It then moves over to them without a click. Within a minute the decode arrives as soon as a stream could, so the mixer waits for it.

Closing the recording hands its memory back at once.

### Streamed recordings

A recording that does not fit in memory is streamed for as long as it is open. The mixer reads each track from disk around the playhead, 60 seconds either side, and starts again from the new place after a jump further than that.

- Every track still plays, with its fader, mono toggle, meter and waveform.
- The mix panel shows a "Streamed" flag, with a tooltip saying why. Nothing else about the editor changes.

### Waiting for audio

The picture never plays ahead of the sound. After a jump to somewhere no audio is loaded yet, the picture waits for it, so the two always start together.

- This can happen on a streamed recording at any time, and on any other recording in the first seconds after it opens.
- The wait is between a tenth and a quarter of a second on an SSD.
- While it waits, the play button shows a spinner in place of its icon. Pressing it still pauses.

### No mixer

If the audio engine cannot start, the video plays its own audio, which is the recording's first track as recorded. The faders and meters do nothing to it, and the mix panel says so. The export still uses the faders.

## Video

- The video is playable.
- A button beside Play plays from the start of the selection, wherever the playhead is. While the video is playing, it starts over from there. With nothing trimmed, the start is the start of the recording.
- A timeline sits below the video.
- The user can drag the playhead.
- Dragging the playhead shows the video there. So does dragging a handle while the video is paused. In a fast drag the picture may trail the playhead slightly, and it lands on the exact frame when the drag slows or ends.

## Trimming

- Dragging the handles on the timeline sets the start and end.
- Buttons labeled "set start" and "set end" set them too.
- The row of controls gives the selection in figures. A window too narrow for the whole row leaves the figures out, so that no control is cut off.
- The editor remembers each recording's start and end, across recordings and relaunches. An export does not clear them, so the next clip cut from the recording starts from the last one's selection.
- The timeline outside the start and end is faded and covered in halftone dots. The dots stop short of the track names, so the names stay readable.

## Clips already cut

A recording can be cut into any number of clips. The timeline shows the ones it has.

- Each clip is a slip above the ruler, as wide as the part of the recording it holds, with the clip's name on it.
- Clips whose parts overlap sit on separate rows.
- Clicking a slip selects that part again and moves the playhead to its start.
- A clip appears here only while its file is in the game's `clips` folder and says which part it holds. [Export](export.md) has how a clip records that.

## Keyboard

- J and L skip backwards and forwards by 10 seconds. The arrow keys skip by 5 seconds.
- K or Space plays and pauses.
- I and O set the start and end at the playhead.

A keyboard icon at the end of the row of controls lists these keys. The list shows while the pointer is on the icon, or while the icon has keyboard focus.
