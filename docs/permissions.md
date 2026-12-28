# Permissions by version

This page records which Lark permissions each version of the connector needs, and what the next version is expected to add. Update it in the same pull request as any change to a permission profile.

All of these are **user** permissions. The connector needs no tenant permissions. Only the optional [Mac bot](bot.md#before-you-start) does, and it has its own list.

## Needed for each version

| Version | Added | Total | Profile |
| --- | --- | --- | --- |
| 1.0.1 | First list | 20 | |
| 1.0.2 | 1: `drive:file:upload` | 21 | |
| 1.0.3 | 1: `space:folder:create` | 22 | |
| 1.0.4 | 20, marked 1.0.4 in the [full list](#full-list) | 42 | [Default](../lark_user_scopes.json) |
| 1.0.5 | None | 42 | [Default](../lark_user_scopes.json) |
| 1.1.0 | None | 42 | [Default](../lark_user_scopes.json) |
| 1.1.1 | 11 optional: Mail reading, Sheets, Tasks and MindNote | 53 | [1.1.1](../permissions/1.1.1-user.json) |
| 1.1.2 | 3 optional: Mail subjects, addresses and drafts | 56 | [1.1.2](../permissions/1.1.2-user.json) |
| 1.1.3 | 1 optional: Mail sender lookup | 57 | [1.1.3](../permissions/1.1.3-user.json) |

Every version also needs `offline_access`, which keeps you signed in. The totals leave it out, so the 1.1.1 to 1.1.3 profile files each contain one more entry than shown.

**Optional** means the default profile does not request it. Version 1.1.3 still runs with the same 42 permissions as 1.0.4. The extra tools stay hidden until you choose a larger profile, get it approved and sign in again.

## Next version

**No new permissions are planned.** The [candidate list](next-version.md) reuses permissions that are already in the 1.1.3 profile.

When a feature does need one, add a row here before requesting it.

| Permission | Needed for | Status |
| --- | --- | --- |
| None so far | | |

Do not add `mail:user_mailbox.message:send`. The connector rejects any profile that contains it.

## Full list

"Since" is the first version whose profile includes the permission. Versions 1.1.1 and later are optional. See the [tool guide](tools.md) for the tools each one enables.

### Docs, Drive and files

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `ccm:html:download` | Download HTML source code | 1.0.4 |
| `ccm:html:publish` | Publish HTML | 1.0.4 |
| `docs:document.comment:create` | Add and reply to comment in document | 1.0.4 |
| `docs:document.comment:update` | Modify comment in document | 1.0.4 |
| `docs:document.content:read` | View document content | 1.0.1 |
| `docs:document.media:download` | Download image and file in document | 1.0.4 |
| `docs:document.media:upload` | Upload image and file to document | 1.0.4 |
| `docs:document.subscription` | Subscribe to document and update subscription status | 1.0.4 |
| `docs:document.subscription:read` | Get subscription status of document | 1.0.4 |
| `docs:document:copy` | Duplicate document | 1.0.4 |
| `docs:document:export` | Export document | 1.0.1 |
| `docs:document:import` | View and create document import task | 1.0.4 |
| `docs:permission.member:auth` | Verify user's access to document | 1.0.4 |
| `docs:permission.member:create` | Add document collaborator | 1.0.4 |
| `docs:permission.member:retrieve` | Get document collaborators | 1.0.4 |
| `docx:document.block:convert` | Convert text to cloud document block | 1.0.4 |
| `docx:document:create` | Create upgraded Docs | 1.0.1 |
| `docx:document:readonly` | View upgraded Docs | 1.0.1 |
| `docx:document:write_only` | Edit upgraded Docs | 1.0.1 |
| `drive:document.content:read` | Receive document content change events | 1.0.4 |
| `drive:document.mention:read` | Receive mentions in documents | 1.0.4 |
| `drive:drive.metadata:readonly` | View the metadata of files in My Space | 1.0.1 |
| `drive:file:download` | Download file in My Space | 1.0.1 |
| `drive:file:upload` | Upload file | 1.0.2 |
| `space:document:retrieve` | Get document list in My Space folder | 1.0.1 |
| `space:folder:create` | Create folder in My Space | 1.0.3 |

### Wiki and search

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `search:docs:read` | Search document | 1.0.1 |
| `search:message` | Search for messages by keyword | 1.0.1 |
| `wiki:node:create` | Create wiki space node | 1.0.1 |
| `wiki:node:read` | View wiki space node information | 1.0.1 |
| `wiki:node:retrieve` | View wiki space node list | 1.0.1 |
| `wiki:space:read` | View wiki space information | 1.0.1 |
| `wiki:space:retrieve` | View wiki space list | 1.0.1 |

### Chats

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `im:chat:read` | View group information | 1.0.1 |
| `im:message.group_msg:get_as_user` | Get group chat messages as user | 1.0.1 |
| `im:message.p2p_msg:get_as_user` | Get direct messages as user | 1.0.1 |
| `im:message.reactions:read` | View message reaction | 1.0.1 |
| `im:message:readonly` | Read direct messages and group chat messages | 1.0.1 |

### Base and whiteboards

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `bitable:app:readonly` | View, comment, and export Base | 1.0.4 |
| `board:whiteboard:node:create` | Create board node | 1.0.4 |
| `board:whiteboard:node:read` | View board node | 1.0.4 |
| `board:whiteboard:node:update` | Update board node | 1.0.4 |

### Mail

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `mail:user_mailbox.message.address:read` | Retrieve address-related fields from email content | 1.1.2 |
| `mail:user_mailbox.message.body:read` | Retrieve email body | 1.1.1 |
| `mail:user_mailbox.message.subject:read` | Retrieve email subject | 1.1.2 |
| `mail:user_mailbox.message:modify` | Modify email | 1.1.2 |
| `mail:user_mailbox.message:readonly` | Retrieve emails | 1.1.1 |
| `mail:user_mailbox:readonly` | Retrieve user's business email | 1.1.3 |

### Sheets

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `sheets:spreadsheet.meta:read` | Query metadata of spreadsheet | 1.1.1 |
| `sheets:spreadsheet.meta:write_only` | Modify metadata of spreadsheet | 1.1.1 |
| `sheets:spreadsheet:create` | Create spreadsheet | 1.1.1 |
| `sheets:spreadsheet:read` | View spreadsheet | 1.1.1 |
| `sheets:spreadsheet:write_only` | Edit spreadsheet | 1.1.1 |

### Tasks and MindNote

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `mindnote:node:create` | Create mindnote nodes | 1.1.1 |
| `mindnote:node:read` | View mindnote nodes | 1.1.1 |
| `task:task:read` | View task details | 1.1.1 |
| `task:task:writeonly` | Create and update task | 1.1.1 |

### Sign-in

| Permission | What Lark calls it | Since |
| --- | --- | --- |
| `offline_access` | Get continued access to authorized data | All |

## What your own app has

A profile lists what the connector asks for. It does not show what your organization approved. To check, open your app in the [Lark Developer Console](https://open.larksuite.com/app) and compare the user permissions in its released version with the profile you use. If one is missing, Lark refuses the sign-in with error 20027 and names it.

Keep that record outside this public repository.
