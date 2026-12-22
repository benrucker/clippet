# Performance

If available, the export will use GPU acceleration. The preview could also use GPU acceleration if possible.

The app overall should feel close to native. Scrolling should be buttery smooth, and startup times should be kept minimal. All controls are responsive.

Hangs, crashes, and hitches are not acceptable.

The timeline never lags while the playhead or a handle is dragged. The video keeps up as well as it can, but never at the timeline's expense.

## Measuring

Measure with the displays awake. While the monitors sleep, Chromium has no vertical blank to wait on. It paints on a 7 ms timer and still reports the display's real refresh rate, and video playback then drops about 9 frames a second on every build, whatever the code does.

- A machine left idle turns its displays off after the Windows display timeout, which is 10 minutes on the development machine. A run started after that needs the displays woken first. Any input wakes them, and Electron's `powerSaveBlocker.start("prevent-display-sleep")` keeps them on for the length of the run.
- The animation frame interval shows whether a run was affected. Awake, it matches the display, 5.6 ms at 180 Hz. Asleep, it is 7.0 ms on every display.
- With the displays awake, the test clip plays in the editor with a frame or two dropped as playback starts and none after that.

## Test clip

`scripts/fixtures/just-volleyball-full.mp4` is a real 60 second capture at 1440p60, untouched, for performance tests. It is 290 MB, so git ignores it and it exists only on the machine where it was added.
