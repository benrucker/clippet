# Performance

If available, the export will use GPU acceleration. The preview could also use GPU acceleration if possible.

The app overall should feel close to native. Scrolling should be buttery smooth, and startup times should be kept minimal. All controls are responsive.

Hangs, crashes, and hitches are not acceptable.

A click on a recording turns the page at once. The editor needs the recording read before it opens, and that read is made when the recording's card is pointed at or focused, ahead of the click.

The timeline never lags while the playhead or a handle is dragged. The video keeps up as well as it can, but never at the timeline's expense.

## Measuring

`pnpm perf` plays and scrubs the test clip in the built app's editor, and holds what it measures against the limits below and against earlier runs. It is for the development machine only. CI has no GPU and no test clip, and its timings vary too much to show a regression.

The app's window is on the screen for the run, which takes under a minute. Other work on the machine shows up in the numbers, so leave it alone meanwhile.

| Measured                                                             | Limit      | Held against earlier runs |
| -------------------------------------------------------------------- | ---------- | ------------------------- |
| Frames the video drops in the first second of 20 seconds of playback | at most 2  | no                        |
| Frames it drops after that                                           | 0          | no                        |
| Long frames in the page during that playback                         |            | yes                       |
| Long frames in the page while the playhead is dragged, or a handle   | 0          | no                        |
| Pictures the video shows a second during the drag                    | at least 1 | yes                       |
| Time from letting go until the video shows the exact frame           |            | yes                       |

- A long frame is one that took more than half as long again as the display takes to refresh, so the page missed a refresh.
- Each drag lasts 6 seconds: a slow sweep across most of the recording, then quick strokes back and forth.
- A number held against earlier runs fails when it is clearly worse than the median of its last five. Only runs on a display with the same refresh rate count, and it takes three of them.
- Every run is added to `perf/history.jsonl` with its commit. Git ignores the file, because the numbers only mean something on the machine that measured them.
- Before each of the three measurements, a run checks that the page paints in step with the display and that the machine is idle, and each measurement must itself stay in step. A run that fails either check reports no numbers and is not kept.

### Displays

Measure with the displays awake. While the monitors sleep, Chromium has no vertical blank to wait on. It paints on a 7 ms timer and still reports the display's real refresh rate, and video playback then drops about 9 frames a second on every build, whatever the code does.

- A machine left idle turns its displays off after the Windows display timeout, which is 10 minutes on the development machine. A run started after that needs the displays woken first. `pnpm perf` wakes them, keeps them on for the run, and turns them off again afterwards unless the machine has been used since.
- The animation frame interval shows whether a run was affected. Awake, it matches the display, 5.6 ms at 180 Hz. Asleep, it is 7.0 ms on every display.
- With the displays awake, the test clip plays in the editor with a frame or two dropped as playback starts and none after that.

## Test clip

`scripts/fixtures/just-volleyball-full.mp4` is a real 60 second capture at 1440p60, untouched, for performance tests. It is 290 MB, so git ignores it and it exists only on the machine where it was added.
