# MCP tool guide

MCP clients display tool names with underscores. A client may also prefix them with the configured server name. The local scope preview uses dotted SDK names. Run `npm run check:scopes -- /absolute/path/to/scopes.json` before requesting approval.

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
| `board:whiteboard:node:create` | `board_v1_whiteboardNode_create` and `board_v1_whiteboardNode_createDiagram` append nodes or a Mermaid or PlantUML diagram. `board_v1_whiteboard_updateTheme` changes the theme. |
| `board:whiteboard:node:update` | `board_document_updateDiagram` replaces one entire embedded diagram through the Doc API. Requires board creation, Doc read and write, the block ID, current revision and explicit confirmation. In-place edits of individual nodes are unsupported. |
| `ccm:html:download` | `ccm_html_download` lists embedded HTML5 block references and diagram IDs in a Doc. Pass a `ref` to retrieve HTML as text. Requires Doc read permission. |
| `ccm:html:publish` | `ccm_html_publish` appends an HTML5 block to a Doc. To replace an existing HTML block, supply its ID and current revision. Requires Doc read and write. This does not publish a standalone website. |

## Watching a document

With both document activity scopes and Doc read access, call `docx_user_watch` with `document_id` and optionally `wait_seconds` from 0 to 30. Pass its `revision_id` as `since_revision` on the next call. The tool compares two revisions and reports newly added inline mentions by block and user, up to 1,000 blocks per snapshot. An edit that disappears between snapshots can be missed. No listener runs after the call.

The two event permissions do not configure delivery by themselves. This connector does not register webhooks or receive live events. No extra tenant scopes are requested.

## Safe verification

Start with a known title and compare the returned link with the file you can open. Try a read of the linked Doc and convert a short Markdown sample without writing it. Use a designated test document for edits. Never use a real collaborator or published document as a test target without permission.
