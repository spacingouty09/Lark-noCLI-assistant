# Lark noCLI assistant

Connect Codex or Claude directly to the international Lark Open Platform through your own internal Lark app. The connector works without installing or requesting access to Lark CLI. The connector runs on macOS and calls Lark with the signed-in user's permissions. It supports searching and reading messages, searching documents, browsing Drive and Wiki, downloading files and exports, and creating or editing Docs and Wiki pages. Downloads are saved in a new directory under `~/Documents/Codex/Lark Downloads`.

For the workspace reviewer, see the [app setup and permission guide](docs/lark-admin-setup.md). For connection tests and common errors, see [troubleshooting](docs/troubleshooting.md).

## Set up the Lark app

1. Create or select an internal app in the [Lark Developer Console](https://open.larksuite.com/app).
2. In **Permissions & Scopes**, import the user permissions from [lark_user_scopes.json](lark_user_scopes.json). Enable the user scope `offline_access` for continued access.
3. In **Security Settings**, add the redirect URL `http://localhost:16387/callback`.
4. Select the people who should use the app and submit the version for release. Your organization reviews the requested permissions. Lark also checks the signed-in user's rights on each resource.

## Connect on macOS

Install Node.js 20 or later. In Terminal, run the following commands. Keep the checkout at a stable path so your clients can launch it.

```sh
git clone https://github.com/spacingouty09/Lark-noCLI-assistant.git
cd Lark-noCLI-assistant
npm ci
./"Connect Lark.command"
```

Enter your app ID and secret at the prompts and complete the browser sign-in. The launcher stores the secret in macOS Keychain. Both clients on the same Mac can use the same app and sign-in. If the native Keychain dependency needs to compile, install the Xcode Command Line Tools and rerun `npm ci`.

## Configure the clients

Use the absolute paths to your Node executable (`command -v node`) and this checkout. Substitute your own app ID in the examples.

**Codex** — add this entry to `~/.codex/config.toml`.

```toml
[mcp_servers.lark]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/Lark-noCLI-assistant/lark-app.cjs"]

[mcp_servers.lark.env]
LARK_APP_ID = "cli_YOURAPPID"
```

**Claude Desktop** — merge this entry into `~/Library/Application Support/Claude/claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "lark": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/Lark-noCLI-assistant/lark-app.cjs"],
      "env": { "LARK_APP_ID": "cli_YOURAPPID" }
    }
  }
}
```

**Claude Code** — from the checkout, run:

```sh
claude mcp add lark --transport stdio --scope user --env LARK_APP_ID=cli_YOURAPPID -- "$(command -v node)" "$PWD/lark-app.cjs"
```

Restart the client after configuring it. To verify access, ask it to list one Lark Wiki space available to you. A successful sign-in and an approved app version with the required scopes are needed for live data.

The launcher uses [Lark's official OpenAPI MCP server](https://github.com/larksuite/lark-openapi-mcp) and adds user-authorized message reads and local file downloads.
