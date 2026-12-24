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

Only a copy installed from a release looks for updates. One built on your own machine, with `pnpm install-app` or `pnpm dev`, never does. The latest release can be older than such a copy, and would replace it.
