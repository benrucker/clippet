# Export

An export cuts a clip from a recording.

- The user can change the name of the clip. It starts as the recording's name.
- Hitting "export" renders the selected part.
- ffmpeg mixes the audio.
- The export uses GPU acceleration if it is available.

## Where a clip goes

- A clip is saved in a `clips` folder inside its game's folder. The export makes the folder if it is not there.
- The recording is only read. An export never changes, moves or renames it.
- A recording can be cut into any number of clips.
- If a clip in the folder already has the name, the new one gets a number after it: `name (2).mp4`.
- A clip carries its recording's modified time, so clips sort by when they were played, not by when they were cut.

## How a clip records its source

A clip's own file says where it came from. Clippet keeps no other record, so renaming, moving or deleting a clip in Explorer leaves nothing stale.

Every export writes three tags into the clip.

| Tag              | Holds                                               |
| ---------------- | --------------------------------------------------- |
| `clippet_source` | The recording's file name, with extension.          |
| `clippet_in`     | Where the clip starts in the recording, in seconds. |
| `clippet_out`    | Where it ends.                                      |

- The recording is found by that name in the game's folder, without regard to case. A recording that is renamed or deleted leaves its clips without a source. They are still listed.
- A file in a `clips` folder that has no tags is a clip without a source.
- mp4 keeps a tag only when it has a slot for the tag's name. The export passes `-movflags use_metadata_tags`, which writes the tags in the layout that takes any name. In that layout Windows Explorer does not show the Year it shows for a recording.
- A ShadowPlay recording carries three tags that describe its own container: `major_brand`, `minor_version` and `compatible_brands`. The export blanks them, because copied across they would describe the clip wrongly.

Clippet only promises this for clips it exported itself. A clip that another program has rewritten may have lost its tags.

## While it renders

An export does not hold the app up. Hitting "export" returns to the game's page, and the render carries on while the user browses or opens other recordings.

- The middle of the title bar shows the export on every page: a progress bar, the percentage and a Cancel button. Hovering the progress names the clip and the encoder in use.
- The taskbar button shows the same progress.
- The recording being cut from is marked "Rendering" on its game's page. It can still be opened.
- One export runs at a time. In the editor, the Export button is off while a clip renders, and a line under it says which.

## When it ends

The title bar reports the result in the same place, and keeps it until the user dismisses it or starts another export.

- A saved clip shows its file name and a "Show in folder" button. A long name is cut short.
- A failed export shows the reason. "Open recording" returns to the editor, which has the name that was typed and the full reason. The recording's selection and levels are as they were.
- A cancelled or failed export leaves nothing behind, not even an empty `clips` folder.
- The recording keeps its selection after an export.

## Under the Export button

A line appears under the button only when it changes what the button will do: a clip is rendering, or no GPU encoder was found and the render will be slow.

The clip's audio must match the preview. [Audio levels](audio-levels.md) has the rule.
