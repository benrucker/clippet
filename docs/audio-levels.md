# Audio levels

The audio levels in the preview and the export should match as closely as possible, within 0.1 dB, measured for each individual track. No points if one track is good and the other isn't.

Moments that clip are exempt. Where the mix peaks within about half a dB of full scale, the export may handle the clipping its own way.

A track that goes through its [Dehum](editor.md#dehum) filter is held to the same rule.

## Timing

The preview and the export also play each track's audio at the same moment, to the sample. That holds wherever the selection starts, and whether the preview holds the recording in memory or streams it.

- A track's audio plays unbroken from the start of the recording, as it was captured.
- ShadowPlay's timestamps on the audio wander by several milliseconds, differently for each track. Clippet does not follow them. Following them would move the tracks against each other from one selection to the next, which changes how loud the mix is whenever the mic hears the game.
- The sound is never more than a tenth of a second from the picture. A track whose timestamps move further than that from its audio is moved to match them, with silence in a gap.

## Checking it

`pnpm validate:levels` exports a set of mixes and compares each one with what the preview plays. It runs on two clips:

- a synthetic clip of noise and a tone, which the script generates
- `scripts/fixtures/deadlock.mp4`, a real 60 second capture with game and mic tracks. Its audio is the original and its video is scaled down to 640x360.

The comment above `CLIP_LEVEL` in `scripts/validate-levels.ts` explains why clipping is exempt and how the script detects it.

`pnpm test` checks the timing on the same capture, from starts partway in: that a track streamed from there is the whole track's audio sample for sample, and that an export has each track exactly where the preview plays it. It also checks there that an export filters the microphone to the samples the preview plays.
