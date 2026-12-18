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
- `pnpm validate:levels`: check that preview and export audio levels match within 0.1 dB per track
- `pnpm icon`: regenerate `build/icon.png`

## Safety

Exporting moves the original clip into `archived/`. Test exports on throwaway clips, not on the real library.
