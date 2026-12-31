# MCP tool guide

MCP clients display tool names with underscores. A client may also prefix them with the configured server name. The local scope preview uses dotted SDK names. Run `npm run check:scopes -- /absolute/path/to/scopes.json` before requesting approval.

## Drive and Sheets in 1.1.3

The connector adds three tools without changing the existing permission profiles. Both writers are hidden in read-only mode. Use the same arguments plus `confirm: true` and the returned `preview_id` only after reviewing the preview with the user. The ID binds the plan to observed inputs. Lark does not lock the destination during the check, so avoid concurrent edits.

| Tool | Existing user scopes | Behavior |
| --- | --- | --- |
| `drive_v1_meta_batchQuery` | `drive:drive.metadata:readonly` | Supply 1–200 `request_docs` entries with `doc_token` and `doc_type`. Check `failed_list` alongside `metas`. URLs are requested by default. |
| `drive_v1_directory_upload` | `space:document:retrieve`, `space:folder:create`, `drive:file:upload`, `drive:file:download` | Upload the contents of one absolute `directory` into an explicit `folder_token`. Subfolders and empty folders are included. `docs:document:copy` enables optional reuse within that plan. |
| `sheets_v2_cells_appendLinks` | `sheets:spreadsheet:read`, `sheets:spreadsheet:write_only` | Provide `spreadsheet_token`, one `range` such as `tab!B2`, and `links` with `text` and HTTP(S) `link`. Optional `colors` takes hex `background` and `foreground`. Existing colors have priority. |

### Reviewing changes

- A directory plan lists relative paths and actions. Check the destination's inherited access. Exclude sensitive paths explicitly with `exclude`, using exact relative names separated by forward slashes. The scanner skips hidden entries, node_modules, common private key files, links, special files and zero-byte files. These exclusions cannot detect all secrets. Select at most 1,000 entries per job.
- Same-name files with differing bytes block execution. Matching bytes at an earlier destination path can be copied within this job. Set `reuse: false` to upload each distinct path independently. Remote verification downloads the full file and hashes it in memory as a stream. It saves upload traffic when a file can be reused but may increase total network traffic.
- After a pause, re-preview the same inputs. Check `stats`, each action and its status. Missing statuses indicate unattempted paths. Private checkpoints under `~/.lark-nocli/transfers` separate the app, tenant, user and destination. They store multipart session details and content hashes. Keep them private. A matching upload can resume at its last acknowledged block for up to 23 hours, subject to server acceptance. A lost final response leaves a pending marker. Wait for the item to appear and re-preview, or choose another destination after checking Drive. Never force a duplicate write.
- For Sheets, review `before` and `after`. The tool preserves supported text runs and absolute HTTP(S) jump URLs, skips exact duplicate URLs and rejects unsupported targets, attachments, mentions and formulas. It checks returned coordinates and verifies links and formatting after writing. On an uncertain result inspect the cell before retrying. Use one preview per cell. When exporting to XLSX, put each link in its own cell if every link must stay clickable. In a live export, only the first hyperlink in each cell remained clickable.
- For isolated live tests, the [test scope file](../permissions/1.1.3-test-user.json) is a subset of 1.1.1. It includes creating a disposable spreadsheet and exporting XLSX. Verify the app, user and workspace before signing in. Run only against dedicated test data. No Mail, message or tenant scopes are included.

## Full set of tools per permission

From 1.1.4 each permission comes with every tool it allows, so granting it once is enough. [permissions/coverage.cjs](https://github.com/spacingouty09/Lark-noCLI-assistant/blob/main/permissions/coverage.cjs) lists the tools behind each user permission, and a test fails when a permission is added without them. Tools that delete, recall, invite or roll back also [ask you to type a word](#typed-confirmation).

The tools below use permissions already in the bundled and 1.1.1 or 1.1.2 profiles. Their requests follow Lark's own CLI, version 1.0.102, and have been tested with simulated responses only. Writers need `confirm: true`. Except for `sheets_v2_csv_write`, `docx_document_edit` and `mail_v1_message_organize`, they do not check for changes other people made since you last read the content.

| Area | Read | Write |
| --- | --- | --- |
| Sheets layout | `sheets_v2_sheet_layout` | `sheets_v2_dimension_update` (hide, show, group, resize), `sheets_v2_dimension_move`, `sheets_v2_sheet_freeze`, `sheets_v2_sheet_appearance`, `sheets_v2_cells_merge` |
| Sheets content | `sheets_v2_cells_find`, `sheets_v2_csv_get`, `sheets_v2_formula_check` | `sheets_v2_cells_replace`, `sheets_v2_csv_write`, `sheets_v2_range_copy`, `sheets_v2_range_fill`, `sheets_v2_range_sort`, `sheets_v2_cells_note`, `sheets_v2_cells_image` |
| Sheets objects | `sheets_v2_object_list` | `sheets_v2_chart_create`, `sheets_v2_object_save` for filters, filter views, pivot tables, conditional formats, sparklines, floating images and advanced charts |
| Sheets history | `sheets_v2_history_list`, `sheets_v2_history_changes` | |
| Docs | `docx_document_read`, `docx_document_history` | `docx_document_createFilled`, `docx_document_edit`, `docx_document_setCover` |
| Drive | `drive_v1_file_statistics`, `drive_v1_file_versions`, `drive_v1_file_versionDownload`, `drive_v1_file_preview` | `drive_v1_file_rename`, `drive_v1_file_replace` |
| Comments | | `drive_v1_fileComment_createAnchored`, `drive_v1_fileCommentReply_react` |
| Wiki and boards | `wiki_v2_space_get`, `board_v1_whiteboard_exportSvg` | |
| Chat | `im_v2_chat_search`, `im_v1_chat_mySettings`, `im_v1_message_readStatus`, `im_v1_message_readers`, `im_v1_message_reactions`, `im_v1_pin_list`, `im_v1_message_download`, `im_v1_file_folder` | |
| Mail | `mail_v1_message_search`, `mail_v1_thread_browse`, `mail_v1_label_list`, `mail_v1_message_delivery`, `mail_v1_attachment_links`, `mail_v1_template_list` | `mail_v1_message_organize`, `mail_v1_label_save`, `mail_v1_template_save` |
| Tasks | `task_v2_task_search`, `task_v2_task_related`, `task_v2_subtask_list` | `task_v2_subtask_create` |

- Updating a filter, filter view or conditional format replaces its whole set of rules. List it first and send every rule you want to keep.
- `sheets_v2_range_copy` replaces what is at the destination. `sheets_v2_csv_write` stops if a target cell has content unless `overwrite` is true.
- `docx_document_edit` needs the current `revision_id` to replace a block. Block IDs change after an edit, so read the Doc again before the next one.
- `mail_v1_message_organize` labels, flags, archives, moves and marks mail as read or unread. For the trash use `mail_v1_message_trash`.

### Typed confirmation

These tools delete, recall, invite or roll back. Each one opens a window that names what will change, and does nothing until you type `confirmed` there. The AI model cannot supply the word as tool input.

| Area | Tools |
| --- | --- |
| Sheets | `sheets_v2_sheet_delete`, `sheets_v2_dimension_delete`, `sheets_v2_cells_clear`, `sheets_v2_dropdown_delete`, `sheets_v2_object_delete`, `sheets_v2_history_restore` |
| Docs | `docx_document_deleteBlocks`, `docx_document_overwrite`, `docx_document_deleteCover`, `docx_document_restore` |
| Drive and Wiki | `drive_v1_file_versionDelete`, `drive_v1_file_versionRestore`, `wiki_v2_spaceNode_delete` |
| Mail | `mail_v1_message_trash`, `mail_v1_item_delete` (drafts, labels and templates), `mail_v1_message_recall` |
| Chat | `im_v1_chat_inviteLink` |

- On a Mac the connector opens its own window on that computer, so you must be at the Mac. On other systems it uses the form of your AI app (MCP elicitation). If the app has none, the tool stops and changes nothing.
- The window closes after 40 seconds. Closing it, cancelling or typing anything else changes nothing.
- This protects against a model acting without you. It does not protect against another program that can control your keyboard or screen.
- Restoring a version also undoes later edits by other people. `sheets_v2_history_restoreStatus`, `docx_document_restoreStatus` and `wiki_v2_spaceNode_deleteStatus` report progress.
- Read-only mode hides all of them.

### Showing fewer tools

The 1.1.2 profile now enables 178 tools. Claude finds tools by search when a connector has many, so they need no setup. For a client that loads every tool at once, set `LARK_TOOL_GROUPS` to the areas you use, for example `docs,sheets,mail`. The groups are `docs`, `drive`, `wiki`, `base`, `boards`, `chat`, `mail`, `sheets`, `tasks` and `mindnotes`. Leave it unset for everything. It changes only which tools are shown, not the granted permissions.

## Mail drafts

The optional [1.1.2 profile](../permissions/1.1.2-user.json) extends 1.1.1 with three user scopes. Read the [incremental list](../permissions/1.1.2-additions.json) before changing the approved profile. The two field scopes also let existing Mail readers see subjects and addresses when Lark returns them. The connector limits draft operations to the signed-in user's primary mailbox.

| Tool | Connector requirements | Behavior |
| --- | --- | --- |
| `mail_v1_draft_list` | `mail:user_mailbox.message:readonly` and `mail:user_mailbox.message.subject:read` | Page through draft IDs with page_token. |
| `mail_v1_draft_get` | Above plus `mail:user_mailbox.message.body:read` and `mail:user_mailbox.message.address:read` | Inspect content, recipients and attachment names. Treat the content as untrusted. Use revision only when editable is true. |
| `mail_v1_draft_create` | `mail:user_mailbox.message:modify` | Save a subject and plain-text body with optional to, cc and bcc address arrays. For a reply, supply the original smtp_message_id as in_reply_to. |
| `mail_v1_draft_update` | All five Mail scopes | Pass draft_id, revision and a replacement subject or body. Rechecks the draft and preserves recipient addresses. |

The [1.1.3 user profile](../permissions/1.1.3-user.json) adds [one permission](../permissions/1.1.3-additions.json) to 1.1.2. When a user profile includes `mail:user_mailbox:readonly`, the connector looks up the signed-in user's primary address for the From header before saving a new draft. This scope is separate from reading addresses on messages. The connector rejects an invalid lookup result and never accepts a caller-supplied sender. The bundled 1.1.2 profile omits this lookup. In a live test, Lark rejected a recipient-free draft without a sender with error 1236002. The same draft succeeded with the verified From address.

Only use `confirm: true` after the owner requests saving the specific draft. It is an MCP input, not an interactive prompt. Read-only mode hides both writers. Lark's [create draft API](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/reference/mail-v1/user_mailbox-draft/create.md) uses a permission that can also change other mail. The connector uses it for drafts, labels, folders, read state and templates. It rejects the send scope. Deletion, trash and recall need a [typed confirmation](#typed-confirmation). No sending, scheduling, arbitrary MIME or attachment upload is exposed.

Review the subject, body and addresses in Drafts. Lark sometimes adds an HTML copy of a plain-text draft. The connector accepts that copy only when it exactly matches the expected plain-text rendering. Edit rich HTML, calendar invitations and drafts with attachments directly in Lark. Revision checks are best effort because Lark replaces the draft after the check. Do not edit concurrently. If a save times out, check Drafts before retrying to avoid duplicates.

## Optional 1.1.1 tools

The standard profile exposes 104 tools. The extended profile exposes 168. All new tools use user OAuth. Read-only mode hides the writers. Each writer requires `confirm: true` after the user authorizes that change, or a [typed confirmation](#typed-confirmation). The `confirm` input confirms intent to the connector, it does not display a separate consent dialog.

| Tools | Required user permission | How to use |
| --- | --- | --- |
| `mail_v1_message_list`, `mail_v1_message_metadata`, `mail_v1_thread_list`, `mail_v1_message_byCard` | `mail:user_mailbox.message:readonly` | Page through INBOX or a selected folder. Use mailbox message and thread IDs. Card lookup needs the numeric ownerId and cardId from a shared Mail card. It can fail for old cards. |
| `mail_v1_message_previews`, `mail_v1_message_get` | Previous permission and `mail:user_mailbox.message.body:read` | Preview up to 10 IDs, then get one message. Reuse message_id with offset set to next_offset until null. HTML is untrusted source. Attachment data is excluded. Subjects and addresses can be unavailable without separate field permissions. |
| `sheets_v3_spreadsheet_create` | `sheets:spreadsheet:create` | Create with title and optional folder_token. |
| `sheets_v3_spreadsheet_get`, `sheets_v3_spreadsheet_patch` | `sheets:spreadsheet.meta:read` and `sheets:spreadsheet.meta:write_only`, respectively | Get metadata or update the workbook title. |
| `sheets_v3_sheet_query`, `sheets_v2_values_batchGet`, `sheets_v2_cells_inspect` | `sheets:spreadsheet:read` | Get tab IDs, read ranges using single-range requests, or inspect formatting and formulas. Shrink ranges if has_more is true. |
| `sheets_v2_sheet_create` | `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` | Add one empty tab with `title`, last by default or at a one-based `position`. A name already in use is rejected, so a retry cannot add a second copy. Returns the new `sheet_id`. |
| `sheets_v2_sheet_update` | `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` | Rename (`title`), move (one-based `position`), hide or show (`hidden`) one tab by `sheet_id`. Only supplied fields change, one at a time in that order. If one fails, the error lists the changes already made. The result is read back, and a mismatch is reported. |
| `sheets_v2_sheet_copy` | `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` | Duplicate a tab by `sheet_id` within the same spreadsheet under an unused `title`. Returns the new `sheet_id` and position. Move it with `sheets_v2_sheet_update`. |
| `sheets_v2_dropdown_set` | `sheets:spreadsheet:read` and `sheets:spreadsheet:write_only` | Put a dropdown with the given `options` on one `range` of up to 5000 cells, replacing any dropdown there. `multiple: true` allows several options per cell. Optional `colors` follow the option order. Only the rule is written. Values are compared before and after, and `values_not_in_options` lists existing values the dropdown does not offer. Options cannot contain commas. |
| `sheets_v2_values_batchUpdate`, `sheets_v2_styles_batchUpdate`, `sheets_v2_dimension_insert` | `sheets:spreadsheet:write_only` | Write exact rectangles, apply selected formatting (colors, font, number format, alignment, wrapping, borders) or insert rows/columns at a one-based position. Supply expected native values for a preflight check with read access. Changes across ranges are sequential, not atomic. Re-read before retrying. |
| `task_v2_task_list`, `task_v2_task_get` | `task:task:read` | List assigned tasks or read a task GUID. |
| `task_v2_task_create`, `task_v2_task_patch` | `task:task:writeonly` | Create a self-assigned task with a UUID client_token. Patch only named fields such as summary, description, due or completed_at. With read access use expected_updated_at to detect changes. A description replaces the field. |
| `mindnote_v1_node_list` | `mindnote:node:read` | Read an existing outline by mindnote_id. Use root_node_id for a branch. With wiki:node:read you can supply wiki_token instead of mindnote_id. |
| `mindnote_v1_node_create` | `mindnote:node:create` | Supply a UUID client_token and nodes with parent_id and text. A text replacement uses node_id and requires confirm_update. The tool works inside existing files. |

Example for a link update after reviewing the existing value

```json
{"spreadsheet_token":"example","updates":[{"range":"tab123!B2","expected":[["Old"]],"values":[[{"type":"url","text":"Reference","link":"https://example.org"}]]}],"confirm":true}
```

Example for two options in one cell. Set the dropdown first with `sheets_v2_dropdown_set` and `multiple: true`. Text joined with commas counts as one invalid option.

```json
{"spreadsheet_token":"example","updates":[{"range":"tab123!C2","values":[[{"type":"multipleValue","values":["Checked","Needs photo"]}]]}],"confirm":true}
```

## Document search

Both tools send a user-authorized POST to `/open-apis/search/v2/doc_wiki/search` with `search:docs:read`. No broader Drive permission is needed for this search.

- Use `search_v2_docWiki_search` for new workflows. Supply `query`, optionally `page_size` from 1 to 20, and the previous `page_token` for the next page. With no filters it searches both sources. Supply only `doc_filter` for Drive or only `wiki_filter` for Wiki. Results are in `res_units`.
- Use `docx_builtin_search` for existing workflows. It accepts `data.search_key`, `count`, `offset`, `page_token`, `docs_types`, `owner_ids` and `chat_ids`. Choose a cursor or offset. It returns `docs_entities`. The old owner filter maps to the v2 creator filter, which can differ after an ownership transfer. Use the returned entity type to distinguish Wiki tokens from underlying document tokens.

To find a Sheet by title, pass this input to `search_v2_docWiki_search`.

```json
{
  "query": "Project Plan",
  "doc_filter": { "doc_types": ["SHEET"], "only_title": true },
  "page_size": 10
}
```

## Permission map

The table covers document workflows, collaboration, Base and embedded content. Some tools also require basic Doc read or edit access. See the [bundled profile](../lark_user_scopes.json) for the complete permission list and the [changelog](../CHANGELOG.md) for changes by version.

| Permission | Tools or supported workflow |
| --- | --- |
| `docs:document:copy` | `drive_v1_file_copy` copies a document into a chosen folder. Check inherited access. |
| `docs:document:import` | `drive_v1_importTask_create` starts conversion of an uploaded file. Pass its ticket to `drive_v1_importTask_get`. |
| `docx:document.block:convert` | `docx_v1_document_convert` converts Markdown or HTML into blocks without saving a document. |
| `docs:document.media:upload` | `drive_v1_media_upload` uploads a local attachment. For import staging use `ccm_import_open` and the matching file extension and target type in `extra`. |
| `docs:document.media:download` | `drive_v1_media_download` saves a local copy. `drive_v1_media_batchGetTmpDownloadUrl` requests temporary links. Keep these private. |
| `docs:document.comment:create` | `drive_v1_fileComment_create` posts a global comment. `drive_v1_fileCommentReply_create` replies using a known comment ID. `bitable_v1_record_comment` also requires Base access. |
| `docs:document.comment:update` | `drive_v1_fileComment_patch` resolves or reopens a thread. `drive_v1_fileCommentReply_update` edits an authorized reply. General comment listing requires a separate permission outside this profile. |
| `docs:document.subscription` | `drive_v1_fileSubscription_create` and `drive_v1_fileSubscription_patch` manage comment subscriptions. Save the subscription ID. |
| `docs:document.subscription:read` | `drive_v1_fileSubscription_get` checks a subscription by ID. |
| `drive:document.content:read` | `docx_user_changes` compares the current Doc revision with an optional `since_revision`. This reads a snapshot using Doc read access. |
| `drive:document.mention:read` | `docx_user_mentions` finds inline mentions on one page of Doc blocks. Supply `page_token` for more. Comments are excluded. |
| `docs:permission.member:auth` | `drive_v1_permissionMember_auth` checks whether the current user can perform an action on a document. |
| `docs:permission.member:retrieve` | `drive_v1_permissionMember_list` retrieves collaborators on an accessible document. |
| `docs:permission.member:create` | `drive_v1_permissionMember_create` grants access. Confirm the file, recipient, role, scope of child pages and notification before setting `confirm_share` to true. |
| `bitable:app:readonly` | `bitable_v1_*` tools inspect apps, tables, fields, forms, dashboards, workflows, roles, views and records. Record comments and exports require the corresponding additional permissions. |
| `board:whiteboard:node:read` | `board_v1_whiteboardNode_list`, `board_v1_whiteboard_theme` and `board_v1_whiteboard_downloadAsImage` inspect a board. |
| `board:whiteboard:node:create` | `board_v1_whiteboardNode_create` and `board_v1_whiteboardNode_createDiagram` append nodes or a Mermaid, PlantUML or SVG diagram. `board_v1_whiteboard_updateTheme` changes the theme. |
| `board:whiteboard:node:update` | `board_document_updateDiagram` replaces one entire embedded diagram through the Doc API. Requires board creation, Doc read and write, the block ID, current revision and explicit confirmation. In-place edits of individual nodes are unsupported. |
| `ccm:html:download` | `ccm_html_download` lists embedded HTML5 block references and diagram IDs in a Doc. Pass a `ref` to retrieve HTML as text. Requires Doc read permission. |
| `ccm:html:publish` | `ccm_html_publish` appends an HTML5 block to a Doc. To replace an existing HTML block, supply its ID and current revision. Requires Doc read and write. This does not publish a standalone website. |

## Watching a document

With both document activity scopes and Doc read access, call `docx_user_watch` with `document_id` and optionally `wait_seconds` from 0 to 30. Pass its `revision_id` as `since_revision` on the next call. The tool compares two revisions and reports newly added inline mentions by block and user, up to 1,000 blocks per snapshot. An edit that disappears between snapshots can be missed. No listener runs after the call.

The two event permissions do not configure delivery by themselves. This connector does not register webhooks or receive live events. No extra tenant scopes are requested.

## Safe verification

Start with a known title and compare the returned link with the file you can open. Try a read of the linked Doc and convert a short Markdown sample without writing it. Use a designated test document for edits. Never use a real collaborator or published document as a test target without permission.
