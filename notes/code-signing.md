# Code signing

clippet's installer is not signed. These are notes from 21 December 2026, for when that changes. Check the sources before relying on a price or a rule.

## The decision

- Ship unsigned. Windows SmartScreen warns on the first run, and the way past it is "More info", then "Run anyway".
- Once clippet has users beyond friends, apply to SignPath Foundation. It is free.
- If signing is needed before then, use Azure Artifact Signing.

Before either, find out whether it removes the warning for an installer with few downloads. Microsoft says SmartScreen trust builds through download volume for every kind of certificate.

## SignPath Foundation

Free for open source, but not open to clippet yet.

- It needs an existing release and "a certain verifiable reputation". Small new projects report being declined for lacking one.
- Maintainers report one to two months from application to decision.
- Windows shows "SignPath Foundation" as the publisher.
- Every release needs a manual approval in SignPath, so a tag push no longer publishes by itself.
- The project must publish a code signing policy and a privacy statement that covers the update check.
- The release workflow gets harder. SignPath cannot open an NSIS installer, so the app and the installer are signed in two passes, and the hash in `latest.yml` is recomputed.

## Azure Artifact Signing

Microsoft's signing service. It signs from GitHub Actions, with no certificate file or USB key.

- $9.99 a month. Billing starts when the signing account is created.
- Individuals in the United States and Canada can sign up, according to Microsoft's docs as of November 2026.
- It needs a paid Azure subscription, with a billing account of type "Individual" whose name and address match a government ID.

Not checked: whether the Azure portal offers the individual option for this account.

## Sources

- [SignPath Foundation terms](https://signpath.org/terms)
- [Blog: I applied to SignPath Foundation](https://zenn.dev/shm_7ec/articles/signpath-oss-code-signing?locale=en)
- [Pull request: SignPath signs the Windows app, then its installer](https://github.com/IncarnaMind/IncarnaMind/pull/1011)
- [Artifact Signing quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)
- [Microsoft docs: Artifact Signing prices](https://github.com/MicrosoftDocs/azure-docs/blob/main/articles/artifact-signing/how-to-change-sku.md)
- [Microsoft: code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
