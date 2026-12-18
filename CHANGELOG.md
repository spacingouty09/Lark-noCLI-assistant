# Changelog

This file tracks changes to the connector and its bundled Lark permissions. For a new installation, follow the [README](README.md#permission-workflow). Before upgrading, compare the changes below with your approved scope file.

## 1.0.5

- Added `npx lark-nocli-assistant setup` with a hidden App Secret prompt, OS keyring storage, browser sign-in and version-pinned client configuration. Pass `--dry-run` to preview the setup.
- Fixed dependency resolution for npm installations and added a clean installation test for the public package.
- Added GitHub Actions for tests and release-based npm publishing. See the [publishing guide](docs/publishing.md).
- Kept the 1.0.4 tools and user permissions. Existing source installations can keep their current client settings. This update requires no additional Lark scopes.

## 1.0.4

### Document search

Both search tools now use Lark’s v2 Docs and Wiki API. The new `search_v2_docWiki_search` tool supports source filters and cursor pagination. Existing calls to `docx_builtin_search` with `data.search_key` use the same API.

Search alone requires `search:docs:read`. If your app already has this permission, you can use the search fix with your existing profile.

### Permissions and tools

- Added a local preview of a Developer Console export. Run `npm run check:scopes -- /absolute/path/to/scopes.json` to see which tools a profile enables before submitting it for review.
- Added 20 user permissions to the 22 in 1.0.3. The bundled profile requests 42 user permissions plus `offline_access` for token refresh. It exposes 69 tools, or 47 in read-only mode.
- Added document copying, imports, block conversion, media transfers, comments, replies, subscriptions, access checks and collaborator management limited to listing and adding collaborators.
- Added Base inspection and record comments, whiteboard and embedded HTML tools, and on-demand checks for document revisions and inline mentions.
- Added no tenant permissions, deletion scopes, ownership transfers or sharing-setting changes. Existing document editors can still modify document content.

Document watches compare snapshots for up to 30 seconds per call. They do not receive background events. Diagram updates replace a selected embedded diagram after confirmation. Individual whiteboard nodes cannot be patched in place.

### Upgrading from 1.0.3

Review the [20 additional permissions](docs/tools.md#permission-map). Keep a custom profile matching your existing approval, or request the additions you need. If you change your profile, sign in again after approval. If you already authorized all 42 permissions, restart your MCP client to load the tools.

## 1.0.3

Added folder creation in My Space with `space:folder:create`. Omit the parent folder token for the root, or specify a writable parent folder. Read-only mode hides the tool.

When upgrading from 1.0.2, this is the only additional permission. After approval, sign in again and restart the MCP client.

## 1.0.2

Added Drive uploads with `drive:file:upload`, including multipart transfers for files over 20 MiB. Check the destination folder and its inherited access before uploading. If a transfer times out, check for an existing copy before retrying.

When upgrading from 1.0.1, this is the only additional permission. After approval, sign in again and restart the MCP client.
