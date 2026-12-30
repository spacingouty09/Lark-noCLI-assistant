# Publishing the connector

GitHub Releases track connector versions. The public npm registry serves `npx lark-nocli-assistant setup`. Lark app approvals are separate. Update the app only when a change requires new permissions or other console settings.

## Version numbers

Versions are `a.b.c`. This applies from 1.1.4.

| Part | Raise it for | Command |
| --- | --- | --- |
| `a` | A large change to the structure or design | `npm version major --no-git-tag-version` |
| `b` | A change to the permission set, which needs a new request to the Lark admin | `npm version minor --no-git-tag-version` |
| `c` | Smaller changes, including new tools that use permissions already in the profiles | `npm version patch --no-git-tag-version` |

If a release has several kinds of change, use the highest one. The parts after it go back to 0.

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

Merging a ready version into `main` publishes it to npm and creates the GitHub Release. Do not create the release by hand.

1. Bump the version by the [rule above](#version-numbers). Commit both npm manifests.
2. Change the pinned version in the examples in `README.md` and `README.zh-CN.md`.
3. Write the changelog section. Keep a label such as `## 1.1.4 (local preview)` while the work is unfinished. That version is never published, even on `main`. Remove the label when it is ready: `## 1.1.4`. The section becomes the release notes, so include upgrade steps and permission changes.
4. Merge into `main` after [CI](https://github.com/spacingouty09/Lark-noCLI-assistant/actions/workflows/ci.yml) passes. This is the final approval. A version on npm cannot be overwritten.
5. Check [Publish to npm](https://github.com/spacingouty09/Lark-noCLI-assistant/actions/workflows/publish.yml). The first job explains its decision. It stops if the version is older than the one on npm or a README names another version. It then repeats the tests and publishes the tested archive. Only the publishing job can request an identity token.
6. Verify `npm view lark-nocli-assistant version` and `npx -y lark-nocli-assistant@VERSION setup --dry-run`.

Merges that keep the version do nothing. For a transient failure, rerun the failed workflow run. If npm has the package but the GitHub Release is missing, the rerun creates only the release. For a code fix, publish a new version.
