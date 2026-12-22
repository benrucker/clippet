# Performance

If available, the export will use GPU acceleration. The preview could also use GPU acceleration if possible.

The app overall should feel close to native. Scrolling should be buttery smooth, and startup times should be kept minimal. All controls are responsive.

Hangs, crashes, and hitches are not acceptable.

A click on a recording turns the page at once. The editor needs the recording read before it opens, and that read is made when the recording's card is pointed at or focused, ahead of the click.

The timeline never lags while the playhead or a handle is dragged. The video keeps up as well as it can, but never at the timeline's expense.

## Library and interaction benchmarks

Run `pnpm perf:ui` on an idle machine with the display awake. The built app opens twice with its own temporary data folder and a generated library. Sound is muted. This suite works without the full-resolution capture. To change the default 240 recording cards, set `$env:CLIPPET_PERF_CARDS = "1000"` in PowerShell before running (50 to 10000). The extra cards share media on disk, so this stresses the UI more than disk throughput.

- **Startup** reports host time from launch to the game card and its thumbnail, including automation overhead. Chromium measures first contentful paint from renderer navigation. The second launch reuses the games page cache. Neither launch clears the OS file cache.
- **Scrolling** runs twice over the same stretch of the recordings grid. Both passes start with the top rows loaded. The first encounters uncached rows. The second waits for thumbnail generation to finish and fails if it encounters new thumbnail records. Each pass moves at 2,000 CSS pixels per second for two seconds and retraces its path, bouncing at the bottom of short grids. This tests main-thread frame production with programmatic scrolling. Wheel input and compositor latency are outside its scope.
- **Frame pacing** fails if more than 5% of intervals exceed 1.5 display refresh intervals, even on the first run. If median pacing differs from the display, the runner rechecks the games page at rest before accepting the result.
- **Virtualization** compares visible and mounted card counts sampled separately along the same path. The grid currently mounts every card. CSS can skip offscreen rendering, so use the cached sweep to assess the cost. The first-pass thumbnail count includes the separate sampling pass.
- **Navigation** measures input delay from the click timestamp, then the time to the destination DOM plus a frame. A page may still be covered by the outgoing snapshot. Transition update, ready and finish times are reported separately. The suite requests normal motion and fails skipped transitions.
- **Interaction** estimates tab and playhead paint by waiting one animation frame after the DOM change. Actual screen presentation may differ. Arrow and J/L skips start between keyframes on a small generated recording. The video's seeked event is timed separately. Use the full-resolution suite for decoder stress.
- **Trim expiry** measures from pressing I to the saved selection appearing on disk, including both save delays. The runner checks the actual playhead position with 20 ms tolerance and polls the file every 10 ms. The end-to-end budget is 750 to 1200 ms.

The benchmark build exposes thumbnail queue counts only during performance testing. The runner drains outstanding requests and checks idle pacing between scenarios. Library history is separate by scenario version, card count, viewport, pixel ratio and display frequency. Timing regressions generally require both a 30% increase and more than 20 ms extra. Host launch times allow 100 ms extra. Scroll median and p95 allow 2 and 3 ms respectively.

Both suites exit with 0 for passing checks, 1 for a failed check or runner error, and 2 for unusable measurements such as a display pacing problem. Invalid runs stay out of history.

## Playback and scrubbing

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
- Both drags also time the first preview, p95 and longest gaps between previews (including the press and release boundaries), and the worst UI frame. These catch stalls that a good average can hide.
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

`scripts/fixtures/deadlock-full.mp4` is a real 60 second capture at 1440p60, untouched, for performance tests. It is 293 MB, so git ignores it and it exists only on the machine where it was added.
