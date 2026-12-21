# Export

- The user can change the name of the export.
- Hitting "export" renders the trimmed video.
- ffmpeg mixes the audio.
- The export uses GPU acceleration if it is available.
- Saving a clip moves the original file to an `archived` subdirectory.

## While it renders

An export does not hold the app up. Hitting "export" returns to the clips page, and the render carries on while the user browses or edits other clips.

- The middle of the title bar shows the export on every page: a progress bar, the percentage and a Cancel button. Hovering the progress names the clip and the encoder in use.
- The taskbar button shows the same progress.
- The clip being exported is marked "Rendering" on the clips page and cannot be opened until the render is over.
- One export runs at a time. In the editor, the Export button is off while another clip renders, and a line under it says which.

## When it ends

The title bar reports the result in the same place, and keeps it until the user dismisses it or starts another export.

- A saved export shows its file name and a "Show in folder" button. A long name is cut short.
- A failed export shows the reason. "Open clip" returns to the editor, which has the name that was typed and the full reason. The clip's selection and levels are as they were.
- A cancelled export leaves nothing behind.

## Under the Export button

A line appears under the button only when it changes what the button will do: another clip is rendering, or no GPU encoder was found and the render will be slow.

The export's audio must match the preview. [Audio levels](audio-levels.md) has the rule.
