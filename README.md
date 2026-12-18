# Lark noCLI assistant

Connect **Codex, Claude Desktop, or Claude Code** to Lark through a local Model Context Protocol (MCP) server. Search Docs and Wiki, read chats, and work with Drive files using your own Lark account.

If your company hasn’t approved Lark CLI, your administrator can review an **internal Lark app** separately. The connector calls Lark directly. It requires no Lark CLI installation or CLI access approval.

**Choose permissions before review.** Start with a single capability like document search, or use the bundled profile. Preview the tools your choices enable before you submit the app.

[Permission workflow](#permission-workflow) · [Connect a client](#configure-the-clients) · [Tool guide](docs/tools.md) · [Admin guide](docs/lark-admin-setup.md) · [Troubleshooting](docs/troubleshooting.md) · [Changelog](CHANGELOG.md)

## How it works

| Component | Where it runs | What it does |
| --- | --- | --- |
| Internal Lark app | Your workspace’s Developer Console | Defines the available permissions, who can use the app, and where Lark redirects the browser after sign-in. |
| MCP connector | Your computer | Signs you in, exposes tools to your AI client, and calls Lark with your user authorization. |

Your workspace controls which permissions the app can request. You authorize the app with your own account. Lark also checks your access to each resource. The connector uses user permissions and does not need a bot invitation to each group.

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

## Install the connector

Use Node.js 20 or later. Keep the checkout at a stable path so your clients can launch it.

```sh
git clone https://github.com/spacingouty09/Lark-noCLI-assistant.git
cd Lark-noCLI-assistant
npm ci
```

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

## Choose permissions before admin review

An app owner or collaborator with permission to edit the app can make these choices. If you only use the app, ask its developer to configure it.

1. Open an internal app in the [Lark Developer Console](https://open.larksuite.com/app). For Feishu, use the [Feishu Developer Console](https://open.feishu.cn/app) and set `LARK_DOMAIN=feishu` during setup and in your MCP client.
2. Under **Permissions & Scopes**, choose **User token scopes** for the work you need. For example, choose `search:docs:read` for document search. Include `offline_access` if you want automatic token refresh.
3. Under **Batch Actions → Batch import/export scopes → Export**, save the JSON outside your checkout. Keep only the user permissions you intend to request locally. The connector ignores tenant permissions.
4. Preview the export from the checkout. This local check needs no sign-in and submits nothing to Lark.

```sh
export LARK_SCOPE_FILE="$HOME/Downloads/lark-scopes.json"
npm run check:scopes -- "$LARK_SCOPE_FILE"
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

This enables `search_v2_docWiki_search` and the compatible `docx_builtin_search` interface. Opening a matched Doc also requires `docx:document:readonly`.

**Bundled profile** — To request the full set, import [lark_user_scopes.json](lark_user_scopes.json) in the console and enable `offline_access` separately. Leave `LARK_SCOPE_FILE` unset for the bundled profile. See the [permission map](docs/tools.md#permission-map) for the capabilities this enables. Set `LARK_READONLY=1` to hide write tools.

## Submit and sign in

1. In **Security Settings**, add `http://localhost:16387/callback` as a redirect URL. If you use a custom port, register the corresponding URL.
2. In **Version Management & Release**, create a version, check the permission changes, select who can use the app, and submit for review. Your workspace’s [approval rules](https://open.larksuite.com/document/server-docs/getting-started/overview-of-app-scopes) apply.
3. Once the version is released, run the launcher from the same terminal where you set your scope file.

```sh
./"Connect Lark.command"
```

Enter your app ID and secret at the prompts. The macOS launcher stores the secret in Keychain. Sign in to the correct workspace in your browser. Keep secrets, tokens and authorization links out of Git, client configuration and issue reports.

## Configure the clients

Use the absolute paths to Node (`command -v node`) and the checkout. Replace the example app ID. **For a custom profile, set the same absolute `LARK_SCOPE_FILE` path in the client and at sign-in.** Remove that variable from the examples if you use the bundled profile.

### Codex

Add an entry to `~/.codex/config.toml`.

```toml
[mcp_servers.lark-local]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/Lark-noCLI-assistant/lark-app.cjs"]

[mcp_servers.lark-local.env]
LARK_APP_ID = "cli_YOURAPPID"
LARK_SCOPE_FILE = "/absolute/path/to/lark-scopes.json"
```

### Claude Desktop

Merge this entry into `~/Library/Application Support/Claude/claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "lark-local": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/Lark-noCLI-assistant/lark-app.cjs"],
      "env": {
        "LARK_APP_ID": "cli_YOURAPPID",
        "LARK_SCOPE_FILE": "/absolute/path/to/lark-scopes.json"
      }
    }
  }
}
```

### Claude Code

Run this from the checkout with your scope file set. Omit the second `--env` argument for the bundled profile.

```sh
claude mcp add lark-local --transport stdio --scope user \
  --env LARK_APP_ID=cli_YOURAPPID --env LARK_SCOPE_FILE="$LARK_SCOPE_FILE" \
  -- "$(command -v node)" "$PWD/lark-app.cjs"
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

## Compatibility

| Platform | Status |
| --- | --- |
| macOS | Tested with Lark, Node.js 22 and macOS Keychain. The setup launcher uses zsh. |
| Windows | **Untested.** Use Node directly or a PowerShell equivalent of the launcher. The credential library supports Windows Credential Vault. |
| Linux | **Untested.** The launcher requires zsh, a working Secret Service keyring and potentially `libsecret` development packages. |
| Feishu | **Untested.** Domain selection is supported. Confirm scopes and API availability in the Feishu console. |

[Report a compatibility issue](https://github.com/spacingouty09/Lark-noCLI-assistant/issues/new) with your OS, Node version, client, failing step and a sanitized error message. See [troubleshooting](docs/troubleshooting.md) for common setup problems.

## Development

The [launcher](lark-app.cjs) uses [Lark’s OpenAPI MCP server](https://github.com/larksuite/lark-openapi-mcp). It selects tools by permission and read-only mode. The [tool registry](lib/release-tools.cjs), [search adapter](lib/search.cjs), and [document tools](lib/document-tools.cjs) extend the SDK.

```sh
npm test                  # Run local tests without a Lark account
npm run check             # Check compatibility with the upstream SDK
npm run refresh-catalog   # Refresh the public scope catalog and review the diff
```
