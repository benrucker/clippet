# Working on clippet

`README.md` is the spec. Keep it accurate when behaviour changes.

## After finishing a feature

Install the new build on this machine so the Start menu copy is up to date:

```
pnpm install-app
```

This builds, packages and silently installs over the existing copy. If the installed app was open, it is closed and reopened. Run it once the change is verified, not after every edit.

## Useful commands

- `pnpm dev`: run with hot reload
- `pnpm typecheck`: type-check main and renderer
- `pnpm validate:levels`: check that preview and export audio levels match within 0.1 dB per track, ignoring moments that clip
- `pnpm icon`: regenerate `build/icon.png`

## Test clips

`scripts/fixtures/just-volleyball.mp4` is a real 60 s capture (game and mic tracks, original audio, video scaled to 640x360) used by `pnpm validate:levels`. `scripts/fixtures/just-volleyball-full.mp4` is the same clip untouched at 1440p60, for performance tests. It is 290 MB, so it is git-ignored and exists only on this machine.

## Safety

Exporting moves the original clip into `archived/`. Test exports on throwaway clips, not on the real library.
