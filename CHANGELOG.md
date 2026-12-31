# Changelog

This file tracks changes to the connector and its bundled Lark permissions. For a new installation, follow the [README](README.md#permission-workflow). Before upgrading, compare the changes below with your approved scope file.

## 1.1.6 (local preview)

**Upgrading from 1.1.5:** nothing changes for an app that is already set up. No new permission or sign-in is needed unless you use the new command to ask for more features.

- Added `npx lark-nocli-assistant features`. The app sends you a card in Lark chat with 21 features in plain words, such as "Read Sheets" or "Draft and organize email". Tick what you want and Lark opens its own page with the matching permissions filled in. The connector also saves the matching scope file, so you no longer need to export or edit JSON. See [Choose features in Lark](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/main/README.md#choose-features-in-lark).
- The command can create the app for you, or use one you already have.
- Tested with simulated Lark responses only. It has not been run on a live Lark account yet.

## 1.1.5

**Upgrading from 1.1.4:** change the pinned version in your client settings to `lark-nocli-assistant@1.1.5` and restart the client. No new permission or sign-in is needed.

- Fixed the tools that create, rename, move, hide, show and copy a Sheets tab. In 1.1.4 Lark refused them because they used an older API that needs the broad `sheets:spreadsheet` permission. They now use the same API as Lark's own CLI, with the existing `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` permissions. All of these were tested on a live Lark spreadsheet.
- `sheets_v2_sheet_update` makes several changes to a tab one at a time. If one fails, the error says which changes were already made.

## 1.1.4

**Upgrading from 1.1.3:** change the pinned version in your client settings to `lark-nocli-assistant@1.1.4` and restart the client. No new permission or sign-in is needed.

**Before you use the new tools:** most of the new tools have been tested with simulated Lark responses only, not on a live Lark account. Try them on files you can afford to lose. The dropdown tools have been tested on Lark.

- Added `sheets_v2_sheet_create`, which adds an empty tab to an existing spreadsheet. It goes last unless you give a position, rejects a name already in use and returns the new sheet ID.
- Added `sheets_v2_sheet_update`, which renames, moves, hides or shows an existing tab, and `sheets_v2_sheet_copy`, which duplicates a tab in the same spreadsheet. Neither deletes a tab.
- Added `sheets_v2_dropdown_set`, which puts a single or multiple choice dropdown on a range without changing cell values. `sheets_v2_values_batchUpdate` now also writes several dropdown options into one cell with `{"type":"multipleValue","values":["A","B"]}`.
- The tab and dropdown tools use the existing `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` permissions, so no new approval is expected. This is confirmed against Lark for the dropdown tools, not yet for the tab tools.
- Added 57 other tools that the existing permissions allow, so no permission is left partly used. They cover Sheets layout, objects and history, partial Doc reading and editing, Drive versions and renaming, chat lookups, Mail search and organizing, and Task search and subtasks. See the [full list](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/main/docs/tools.md#full-set-of-tools-per-permission).
- `sheets_v2_styles_batchUpdate` now sets font, number format, alignment, wrapping and borders. `sheets_v2_cells_inspect` can include conditional formatting colors. `board_v1_whiteboardNode_createDiagram` accepts SVG.
- **Mail behavior change:** with the Modify email permission the connector can now also label, archive, move and mark mail, and save labels and templates. It still cannot send.
- Added 17 tools that delete, trash, recall, invite or restore an earlier version in Sheets, Docs, Drive, Wiki, Mail and chat, and three that check progress. Each of the 17 opens a window that names the target and does nothing until you type `confirmed`. The model cannot supply the word. See [typed confirmation](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/main/docs/tools.md#typed-confirmation). The Mac window has not been tried on a real Mac yet.
- Added a list of every permission with all of its tools, and a test that fails when a new permission arrives without them.
- Added the optional `LARK_TOOL_GROUPS` setting to show only some areas, such as `docs,sheets`.
- The default profile now enables 104 tools, 1.1.1 enables 168, and 1.1.2 or 1.1.3 enables 178. No new permission is requested.

## 1.1.3

This is the first npm release since 1.0.5. It also includes everything listed under 1.1.0, 1.1.1 and 1.1.2 below.

**Upgrading from 1.0.5:** change the pinned version in your client settings to `lark-nocli-assistant@1.1.3` and restart the client. The default profile requests the same Lark permissions as before. The Mail, Sheets, Tasks and MindNote tools stay off until you choose an extended profile, get it approved and sign in again.

- The [1.1.3 profile](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/v1.1.3/permissions/1.1.3-user.json) adds only [mailbox lookup](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/v1.1.3/permissions/1.1.3-additions.json) (`mail:user_mailbox:readonly`) for the draft sender. Verified recipient-free draft creation and editing with this scope. Allow an exact Lark-generated HTML copy of plain text while preserving the block on rich drafts.

- Added a preview and confirmation flow for appending multiple links in one Sheets cell. It checks existing formatting, skips exact duplicate URLs and reads back changes.
- Added Drive directory transfers with explicit exclusions, SHA-256 verification, optional cloud copies, multipart checkpoints, bounded backoff and recovery after uncertain writes.
- Added metadata lookups for up to 200 known Drive items. Existing profiles enable 71 standard tools, 93 with the 1.1.1 profile or 97 with either 1.1.2 or 1.1.3. No additional scopes are required by these tools.
- Fixed single-cell reads by expanding a lone coordinate to a range. Verified Sheets edits, XLSX download, metadata lookup, duplicate handling and multipart resume in a test workspace. Only the first link per cell remained clickable in the exported XLSX.
- Fixed sign-in with a custom `LARK_SCOPE_FILE`, which stopped with “Missing App Credentials” before opening the browser.

## 1.1.2 (not published to npm)

- Coordinated OAuth renewal across local clients and the Mac bot. Kept browser sign-in explicit and added renewal status to the bot.

- Added four optional Mail tools to list, read, create and edit drafts. The extended profile includes subject and address access and the Modify email permission.
- Added owner-only draft previews with expiring confirmation codes in private chat. Group and comment mentions cannot save drafts.
- Blocked Mail send permission in custom profiles. The connector exposes no Mail send, scheduling or deletion tools.

## 1.1.1 (not published to npm)

- Added 21 optional user tools for Mail, Sheets, Tasks and MindNote. The standard profile stays unchanged.
- Added full email matching for owner replies to forwarded cards, with an explicit preview fallback and confirmed task edits.
- Added private DM readers and Wiki-backed MindNote lookup. Kept group and comment reads separate.
- Fixed the MCP adapter's handling of unwrapped Drive and workbook export streams.

## 1.1.0 (not published to npm)

- Added an optional macOS [private Codex bot](docs/bot.md) for DMs and owner mentions in groups or document comments.
- Added owner verification, private delivery, duplicate detection, a seven-tool read-only MCP worker and LaunchAgent management.
- Kept the existing user OAuth profile. The bot uses separate app permissions and event subscriptions.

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
