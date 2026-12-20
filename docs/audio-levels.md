# Audio levels

The audio levels in the preview and the export should match as closely as possible, within 0.1 dB, measured for each individual track. No points if one track is good and the other isn't.

Moments that clip are exempt. Where the mix peaks within about half a dB of full scale, the export may handle the clipping its own way.

## Checking it

`pnpm validate:levels` exports a set of mixes and compares each one with what the preview plays. It runs on two clips:

- a synthetic clip of noise and a tone, which the script generates
- `scripts/fixtures/just-volleyball.mp4`, a real 60 second capture with game and mic tracks. Its audio is the original and its video is scaled down to 640x360.

The comment above `CLIP_LEVEL` in `scripts/validate-levels.ts` explains why clipping is exempt and how the script detects it.
