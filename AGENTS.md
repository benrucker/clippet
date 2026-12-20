# Working on clippet

`README.md` is the public overview. Keep intricate detail out of it.

The spec lives in `docs/`, one file per area. Read the file for the area you are changing, and keep it accurate when behaviour changes.

- `docs/library.md`: the games and clips pages
- `docs/editor.md`: audio tracks, the timeline, trimming and keyboard
- `docs/export.md`: rendering and archiving
- `docs/audio-levels.md`: how closely the export must match the preview, and the test clip for it
- `docs/performance.md`: responsiveness requirements, and the full-resolution test clip

## After finishing a feature

Install the new build on this machine so the Start menu copy is up to date:

```
pnpm install-app
```

This builds, packages and silently installs over the existing copy. If the installed app was open, it is closed and reopened. Run it once the change is verified, not after every edit.

## Useful commands

- `pnpm dev`: run with hot reload
- `pnpm typecheck`: type-check main and renderer
- `pnpm lint`: lint with oxlint. `pnpm lint:fix` applies the safe fixes
- `pnpm fmt`: format with oxfmt. `pnpm fmt:check` only reports
- `pnpm validate:levels`: check that preview and export audio levels match within 0.1 dB per track, ignoring moments that clip
- `pnpm icon`: regenerate `build/icon.png`

## Code style

A pre-commit hook formats and lints the staged files. CI runs the same checks.

ffmpeg argument lists keep each flag on the same line as its value, so they carry `// oxfmt-ignore`. Write new ones the same way.

The lint rules are being rolled out in stages. These are off for now, because turning them on means reworking code that works:

- `typescript/no-unnecessary-condition`. It needs `noUncheckedIndexedAccess` in the tsconfig to tell a real guard on an indexed read from a redundant one. Turning that on reports about 70 type errors, mostly in the audio loops.
- `react/refs`, `react/set-state-in-effect`, `react/exhaustive-effect-dependencies` and `react/memo-dependencies`. The editor hooks keep the latest props in refs written during render, which these rules forbid.

## Safety

Exporting moves the original clip into `archived/`. Test exports on throwaway clips, not on the real library.
