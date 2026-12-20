# Export

- The user can change the name of the export.
- Hitting "export" renders the trimmed video.
- ffmpeg mixes the audio.
- The export uses GPU acceleration if it is available.
- A running export can be cancelled. Until it ends, the app stays on that clip.
- Saving a clip moves the original file to an `archived` subdirectory.

The export's audio must match the preview. [Audio levels](audio-levels.md) has the rule.
