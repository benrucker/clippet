# Updates

Setup lets you choose where to install Clippet. Silent updates reuse that folder.

Clippet keeps itself up to date from the [releases](https://github.com/benrucker/clippet/releases) of its GitHub repo.

- It looks for a newer release each time it starts and every hour while it is open, and downloads one in the background while you carry on.
- Once the download is done, the title bar shows a button with an arrow, left of the gear. Pointing at it names the new version. Pressing it closes Clippet, puts the new version in and opens it again.
- Nothing goes in until the button is pressed. Closing Clippet installs nothing: the download is kept, and the button is back soon after the next start.
- Clippet never restarts while an export is running. The button waits while the title bar shows an export, running or just ended.
- An update keeps your settings and what is remembered of each recording. [Saved data](saved-data.md) has how an older file is upgraded.
- When the check or the download fails, as it does offline, Clippet says nothing. It looks again within the hour, and the next time it starts.
- The [settings](settings.md) say how far an update has got, and can look for one again.

## Which copies update

Every installed copy looks for updates: one installed from a release, and one built on your own machine with `pnpm install-app`. A copy run with `pnpm dev` never does.

A copy is only ever offered a release whose version number is higher than its own. One with the same number or a lower one is never downloaded or offered.

## A local build

A copy built with `pnpm install-app` is a local build. Its version number is the one in `package.json` when it was built, so it is the number of the last release it was built on top of.

- Its button says it is a local build when pointed at, and names the release that would replace it.
- Pressing the button puts the release in over the local build. Whatever the build held that was not released is gone, and the copy is a release copy from then on. Its settings and what is remembered of each recording are kept.
- A local build made after a release is not offered that release. One made before it is.
