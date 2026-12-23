# Updates

Setup lets you choose where to install Clippet. Silent updates reuse that folder.

Clippet keeps itself up to date from the [releases](https://github.com/benrucker/clippet/releases) of its GitHub repo.

- It looks for a newer release each time it starts, and downloads one in the background while you carry on.
- The new version goes in when you close Clippet. The next time it opens, it is the new one.
- Once the download is done, the title bar offers "Restart to update". That closes Clippet, puts the new version in and opens it again.
- Clippet never restarts while an export is running. The offer waits while the title bar shows an export, running or just ended.
- An update keeps your settings and what is remembered of each recording. [Saved data](saved-data.md) has how an older file is upgraded.
- When the check or the download fails, as it does offline, Clippet says nothing. It looks again the next time it starts.
- The [settings](settings.md) say how far an update has got, and can look for one again.

## Which copies update

Only a copy installed from a release looks for updates. One built on your own machine, with `pnpm install-app` or `pnpm dev`, never does. The latest release can be older than such a copy, and would replace it.
