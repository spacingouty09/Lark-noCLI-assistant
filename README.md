# Lark noCLI assistant

**English** · [简体中文](README.zh-CN.md)

用自己的 Lark 账号连接 Codex 或 Claude，搜索云文档和知识库、查阅聊天记录、管理云盘文件。[查看中文安装与授权指南](README.zh-CN.md#快速开始)

Connect **Codex, Claude Desktop, or Claude Code** to Lark through a local Model Context Protocol (MCP) server. Search Docs and Wiki, read chats, and work with Drive files using your own Lark account.

If your company hasn’t approved Lark CLI, your administrator can review an **internal Lark app** separately. The connector calls Lark directly. It requires no Lark CLI installation or CLI access approval.

**Choose permissions before review.** Start with a single capability like document search, or use the bundled profile. Preview the tools your choices enable before you submit the app. You can also [tick features on a card in Lark](#choose-features-in-lark).

[Permission workflow](#permission-workflow) · [Connect a client](#configure-the-clients) · [Tool guide](docs/tools.md) · [Admin guide](docs/lark-admin-setup.md) · [Troubleshooting](docs/troubleshooting.md) · [Changelog](CHANGELOG.md)

## How it works

| Component | Where it runs | What it does |
| --- | --- | --- |
| Internal Lark app | Your workspace’s Developer Console | Defines the available permissions, who can use the app, and where Lark redirects the browser after sign-in. |
| MCP connector | Your computer | Signs you in, exposes tools to your AI client, and calls Lark with your user authorization. |

Your workspace controls which permissions the app can request. You authorize the app with your own account. Lark also checks your access to each resource. The connector uses user permissions and does not need a bot invitation to each group.

## Optional private bot on Mac

[Set up the Codex bot](docs/bot.md) to answer your DMs and return your group or document @mentions **privately**. The bot uses a separate background service and app events. It must join a group to receive mentions there. The bot keeps group and comment tools read-only. Private DMs can also use authorized Mail, Sheets, Tasks and MindNote readers and confirm a proposed task edit. Run the bot from a permanent [source checkout](#install-from-source).

## New in 1.1.5

The tools that [create, rename, move, hide, show and copy a Sheets tab](docs/tools.md#optional-111-tools) now work on Lark. In 1.1.4 Lark refused them. No new permission is needed.

## New in 1.1.4

Each permission now comes with [every tool it allows](docs/tools.md#full-set-of-tools-per-permission), except sending email. This adds tools for Sheets, Docs, Drive, Wiki, boards, chat, Mail and Tasks, without any new permission. Tools that delete, recall, invite or restore an earlier version do nothing until you [type `confirmed`](docs/tools.md#typed-confirmation) in a separate window. Most of the new tools have been tested with simulated Lark responses only, so try them on disposable files first.

## New in 1.1.3

The [1.1.3 profile](permissions/1.1.3-user.json) adds [one user permission](permissions/1.1.3-additions.json) to 1.1.2. With `mail:user_mailbox:readonly`, the connector can fill in the signed-in user's primary From address when saving a draft. Email sending stays disabled. After admin approval, use the full profile and sign in again. The default profile stays unchanged.

[Preview and resume folder transfers, look up file metadata in batches, or append several links to one Sheets cell](docs/tools.md#drive-and-sheets-in-113). These tools use existing user permissions. They have been tested in a separate workspace. Use a dedicated test account and disposable files first. Each write requires a reviewed preview. Folder transfers verify content by downloading files, which can increase bandwidth use.

## Email drafts with the 1.1.2 profile

The [1.1.2 profile](permissions/1.1.2-user.json) adds four [draft tools](docs/tools.md#mail-drafts) for a total of 178. Compare the [three additional user permissions](permissions/1.1.2-additions.json) with your approved 1.1.1 profile. Use this profile only after admin approval and a new personal sign-in. The default profile is unchanged.

Ask Codex to save a plain-text draft, or DM the [Mac bot](docs/bot.md#save-a-mail-draft) `/draft to=lee@example.com ask for a revised timeline`. The bot previews it before saving. Review recipients and send manually in Lark Mail. The connector rejects the Mail send scope.

## Optional 1.1.1 tools

The [extended profile](permissions/1.1.1-user.json) adds 64 tools for Lark Mail, Sheets, Tasks and MindNote to the 104 standard tools. Use the [11 additions](permissions/1.1.1-additions.json) to compare with the standard permissions. Use the complete profile for sign-in only after review and consent. For fewer permissions, export your approved user scopes instead. See the [tool guide](docs/tools.md#optional-111-tools) for examples, write safeguards and limitations.

## What you can do

| Area | Supported actions |
| --- | --- |
| Docs and Wiki | Search by keyword, browse Wiki pages, read and edit Docs, create documents and Wiki nodes, copy documents, import files, and convert Markdown or HTML into blocks. |
| Drive and attachments | List and create folders, upload and download files and document media, and export supported documents, Sheets, Slides, and Base tables. |
| Chats | Search messages and read accessible group conversations, direct messages, and threads. Chat tools are read-only. |
| Comments and sharing | Add comments, reply, edit replies, resolve or reopen threads, manage comment subscriptions, check access, and list or add collaborators. |
| Base | Inspect tables, fields, views, forms and roles, search records, and comment on a record. |
| Whiteboards and HTML | Read and append board nodes, download board images, change themes, and publish or retrieve embedded HTML5 content. |
| Document activity | Check revisions and inline mentions, or watch a selected Doc for up to 30 seconds per call. |

Document watches compare snapshots on demand. They do not receive background push events. Updating an embedded diagram replaces the selected diagram after confirmation. Individual whiteboard nodes cannot be patched in place. See the [tool guide](docs/tools.md) for details.

## Quick start

Use Node.js 20 or later with npm and a working OS keyring. If you still need an internal app or an approved scope profile, follow the [permission workflow](#permission-workflow) first.

For a released app using the bundled permissions, check that the [npm package](https://www.npmjs.com/package/lark-nocli-assistant) links to this repository, then run the following in a terminal.

```sh
npx lark-nocli-assistant setup
```

Enter your App ID and App Secret at the prompts. Setup stores the secret in the OS keyring, prints client configuration and starts browser sign-in. Press Enter at the secret prompt to reuse a saved key for that App ID. Setup leaves your client files untouched. After sign-in, [merge the settings](#configure-the-clients) into your client and restart it.

To preview the tool count and client settings without a keyring operation or Lark sign-in, run `npx lark-nocli-assistant setup --dry-run`. If the package is unavailable on npm, use the [source installation](#install-from-source).

## Permission workflow

The app developer selects permissions in Lark. Previewing the exported file locally lets you check which tools will be available before you request approval.

```mermaid
flowchart TD
    A[Create or open an internal Lark app] --> B[Choose user permissions in Developer Console]
    B --> C[Export permissions as JSON]
    C --> D[Preview available MCP tools locally]
    D --> E{Do the tools meet your needs?}
    E -->|Revise| B
    E -->|Yes| F[Submit the app for admin review]
    F -->|Approved and released| G[Authorize with your Lark account]
    G --> H[Connect Codex or Claude]
```

If the app is already released with the permissions you need, [sign in](#submit-and-sign-in) and [configure your client](#configure-the-clients). For an existing installation, check the [changelog](CHANGELOG.md) for permission changes before upgrading.

## Choose features in Lark

From 1.1.6 you can choose what your assistant may do from a card in Lark chat, without seeing permission names. It has been tested with simulated Lark responses only.

```sh
npx lark-nocli-assistant features
```

1. Open the link in the terminal and confirm it in Lark. This creates an app, or updates one you pick, so that it can send you a card. To use a specific app, set `LARK_APP_ID` first.
2. Open the card the app sends you, tick the features you want and press **Continue**. It needs Lark 7.9 or later.
3. Open the request in Lark, check it and confirm. If your company reviews app changes, your admin approves it next.
4. Run the last command shown in the terminal to sign in.

Keep the terminal open until step 3 is done. Run the command again to choose more features. Your last choices stay ticked. If the card cannot be delivered because the app change is waiting for approval, run it again after approval.

- **Leaving a feature out does not remove it from the app.** The connector stops asking for it when you sign in, but the app keeps the permission until someone removes it in the Developer Console.
- The App Secret goes to your OS keyring. Your choices and the scope file are saved under `~/.lark-nocli/features`.
- Stop the [Mac bot](docs/bot.md) first if it uses the same app, because Lark sends each answer to only one of them.
- If the link does not work, import the saved `-permissions.json` file in the Developer Console as described below.

## Choose permissions before admin review

An app owner or collaborator with permission to edit the app can make these choices. If you only use the app, ask its developer to configure it.

1. Open an internal app in the [Lark Developer Console](https://open.larksuite.com/app). For Feishu, use the [Feishu Developer Console](https://open.feishu.cn/app) and set `LARK_DOMAIN=feishu` during setup and in your MCP client.
2. Under **Permissions & Scopes**, choose **User token scopes** for the work you need. For example, choose `search:docs:read` for document search. Include `offline_access` if you want automatic token refresh.
3. Under **Batch Actions → Batch import/export scopes → Export**, save the JSON outside your checkout. Keep only the user permissions you intend to request locally. The connector ignores tenant permissions.
4. Preview the export in a terminal. This local check needs no sign-in and submits nothing to Lark.

```sh
export LARK_SCOPE_FILE="$HOME/Downloads/lark-scopes.json"
npx lark-nocli-assistant check-scopes "$LARK_SCOPE_FILE"
```

The preview lists the user scopes, enabled tools and permissions outside the bundled profile. A permission alone cannot add a tool the connector hasn’t implemented. If the preview shows zero tools, check the selected scopes before submitting.

A **search-only profile** with automatic refresh looks like this.

```json
{
  "scopes": {
    "tenant": [],
    "user": ["search:docs:read", "offline_access"]
  }
}
```

The preview lists `search.v2.docWiki.search` and `docx.builtin.search`. In your MCP client, these appear as `search_v2_docWiki_search` and the compatible `docx_builtin_search` interface. Opening a matched Doc also requires `docx:document:readonly`.

**Bundled profile** — To request the full set, import [lark_user_scopes.json](lark_user_scopes.json) in the console and enable `offline_access` separately. Leave `LARK_SCOPE_FILE` unset for the bundled profile. See the [permission map](docs/tools.md#permission-map) for the capabilities this enables. Set `LARK_READONLY=1` to hide write tools.

## Submit and sign in

1. In **Security Settings**, add `http://localhost:16387/callback` as a redirect URL. If you use a custom port, register the corresponding URL.
2. In **Version Management & Release**, create a version, check the permission changes, select who can use the app, and submit for review. Your workspace’s [approval rules](https://open.larksuite.com/document/server-docs/getting-started/overview-of-app-scopes) apply.
3. Once the version is released, run the launcher from the same terminal where you set your scope file.

```sh
npx lark-nocli-assistant setup
```

Sign in to the correct workspace in your browser. Keep secrets, tokens and authorization links out of Git, client configuration and issue reports.

## Configure the clients

Use the snippets printed by setup. They pin the connector version and include your selected settings. For a custom profile, keep the same absolute `LARK_SCOPE_FILE` path in the client and at sign-in. Remove that variable from the examples for the bundled profile. If your client cannot find `npx`, use its full path and ensure Node is on the client's PATH.

### Codex

Add an entry to `~/.codex/config.toml`.

```toml
[mcp_servers.lark-nocli]
command = "npx"
args = ["-y", "lark-nocli-assistant@1.1.5", "mcp"]

[mcp_servers.lark-nocli.env]
LARK_APP_ID = "cli_YOURAPPID"
LARK_SCOPE_FILE = "/absolute/path/to/lark-scopes.json"
```

### Claude Desktop

Merge this entry into `~/Library/Application Support/Claude/claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "lark-nocli": {
      "command": "npx",
      "args": ["-y", "lark-nocli-assistant@1.1.5", "mcp"],
      "env": {
        "LARK_APP_ID": "cli_YOURAPPID",
        "LARK_SCOPE_FILE": "/absolute/path/to/lark-scopes.json"
      }
    }
  }
}
```

### Claude Code

Run this with your scope file set. Omit the second `--env` argument for the bundled profile.

```sh
claude mcp add lark-nocli --transport stdio --scope user \
  --env LARK_APP_ID=cli_YOURAPPID --env LARK_SCOPE_FILE="$LARK_SCOPE_FILE" \
  -- npx -y lark-nocli-assistant@1.1.5 mcp
```

Restart the client. Try **“Search Lark Docs and Wiki for a document titled ‘Project Plan’ and show only the matching titles and links.”** Use a title you know you can access.

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `LARK_APP_ID` | Required for a new setup | Your internal app ID. |
| `LARK_SCOPE_FILE` | Bundled profile | Absolute path to a custom permission export. Each custom app and scope combination has a separate sign-in. |
| `LARK_DOMAIN` | `lark` | Use `feishu` for Feishu tenants in China. |
| `LARK_OAUTH_PORT` | `16387` | Local sign-in callback port. |
| `LARK_DOWNLOAD_DIR` | `~/Documents/Codex/Lark Downloads` | Each file download gets a new private directory. |
| `LARK_READONLY` | `0` | Set to `1` to hide write tools. Search, reading, conversion, exports and downloads remain available. This does not revoke granted permissions. |
| `LARK_TOOL_GROUPS` | All | From 1.1.4. Comma-separated areas to show, such as `docs,sheets,mail`. See [the groups](docs/tools.md#showing-fewer-tools). |

## Compatibility

| Platform | Status |
| --- | --- |
| macOS | Tested with Lark, Node.js 22 and macOS Keychain. The optional double-click launcher uses zsh. |
| Windows | **Untested.** Run setup from a terminal. The credential library supports Windows Credential Vault. |
| Linux | **Desktop sign-in untested.** Requires a working Secret Service keyring and may need `libsecret-1-dev` on Debian or Ubuntu. |
| Feishu | **Untested.** Domain selection is supported. Confirm scopes and API availability in the Feishu console. |

[Report a compatibility issue](https://github.com/spacingouty09/Lark-noCLI-assistant/issues/new) with your OS, Node version, client, failing step and a sanitized error message. See [troubleshooting](docs/troubleshooting.md) for common setup problems.

## Install from source

```sh
git clone https://github.com/spacingouty09/Lark-noCLI-assistant.git
cd Lark-noCLI-assistant
npm ci
node lark-app.cjs setup
```

Keep the checkout at a stable path. Substitute `node lark-app.cjs` for `npx lark-nocli-assistant` when previewing scopes or signing in. To keep clients on the source copy, replace the generated command with the absolute path to Node and use only the absolute path to `lark-app.cjs` as the argument. Existing macOS users can also use `Connect Lark.command`.

## Development

The [launcher](lark-app.cjs) uses [Lark’s OpenAPI MCP server](https://github.com/larksuite/lark-openapi-mcp). It selects tools by permission and read-only mode. The [tool registry](lib/release-tools.cjs), [search adapter](lib/search.cjs), and [document tools](lib/document-tools.cjs) extend the SDK.

```sh
npm test                  # Run local tests without a Lark account
npm run test:package      # Install and test the npm archive in a temporary project
npm run check             # Check compatibility with the upstream SDK
npm run refresh-catalog   # Refresh the public scope catalog and review the diff
```

See the [publishing guide](docs/publishing.md) for GitHub Actions, release tags and npm trusted publishing.
