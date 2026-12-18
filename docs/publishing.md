# Publishing the connector

GitHub Releases track connector versions. The public npm registry serves `npx lark-nocli-assistant setup`. Lark app approvals are separate. Update the app only when a change requires new permissions or other console settings.

## First publication

1. Confirm the package name is available and sign in to the intended npm owner account with two-factor authentication. Use Node 24 and npm 11.15 or newer for `npm trust`.
2. Check out the reviewed release commit. Run `npm ci`, `npm test`, then `npm run test:package -- .`. Inspect the resulting tarball with `tar -tzf lark-nocli-assistant-1.0.5.tgz`. The test checks the exact file list and installs the tarball into a temporary project.
3. Run `npm publish ./lark-nocli-assistant-1.0.5.tgz --access public --registry=https://registry.npmjs.org/` and complete npm verification. Skip this step if the package already exists.
4. As a package owner, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) in the package settings or run the command below. Choose GitHub Actions, allow direct publishing and leave the environment blank.

```sh
npm trust github lark-nocli-assistant --repo spacingouty09/Lark-noCLI-assistant --file publish.yml --allow-publish
```

No npm token belongs in GitHub secrets, workflow files or the checkout. The publish job uses a short-lived GitHub OIDC identity. The initial manual upload has no Actions provenance. Subsequent automated releases include provenance.

## Subsequent releases

1. Update the changelog and bump the connector version with `npm version patch --no-git-tag-version` (or choose the appropriate minor or major bump). Commit both npm manifests along with the changes. Wait for [CI](https://github.com/spacingouty09/Lark-noCLI-assistant/actions/workflows/ci.yml) to pass.
2. Publish a [GitHub Release](https://github.com/spacingouty09/Lark-noCLI-assistant/releases/new) from the reviewed commit with a tag matching the package version, such as `v1.0.6`. Include upgrade steps and permission changes. Drafts and prereleases do not publish to npm.
3. Check [Publish to npm](https://github.com/spacingouty09/Lark-noCLI-assistant/actions/workflows/publish.yml). It validates the tag and version, repeats the tests, then publishes the tested archive. Only the publishing job can request an identity token.
4. Verify `npm view lark-nocli-assistant version` and `npx -y lark-nocli-assistant@1.0.6 setup --dry-run` with the new version. A version already on npm cannot be overwritten. For a transient failure, rerun the workflow on the same release after checking the registry. For a code fix, publish a new version.
