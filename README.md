# Lark noCLI assistant

If your company hasn’t approved Lark CLI for your account, you can still connect Codex or Claude to Lark on macOS through an **internal Lark app**. Your Lark admin reviews the app and its requested permissions separately. Once the app is approved for you, sign in with your Lark account. The connector then calls the Lark API directly, without installing Lark CLI or requesting CLI access.

## What you can access

Each operation requires both an approved app permission and access to the item in your own Lark account.

| Lark content | What you can do from Codex or Claude |
| --- | --- |
| Group chats, direct messages, and threads | Search messages by keyword, read individual messages, and retrieve conversation or thread history. Chat access is read-only. |
| Docs | Search and read documents. Where you have edit rights, create Docs, add content, and update existing text blocks. |
| Wiki spaces and pages | Browse spaces and child pages, create pages, and read or edit pages backed by Docs. |
| Drive folders and files | List folders, find and download files, and upload a local file to a writable folder. |
| Sheets, Base tables, and Slides | Request and download exports in the formats Lark supports for each item. |

Downloads are saved in a new folder under `~/Documents/Codex/Lark Downloads`.

For the workspace reviewer, see the [app setup and permission guide](docs/lark-admin-setup.md). For connection tests and common errors, see [troubleshooting](docs/troubleshooting.md).

## Upload files in 1.0.2

Upgrading from 1.0.1 adds one user scope, `drive:file:upload`. After your admin releases the app with that scope, sign in again using `node lark-app.cjs login` with your existing app environment and restart your MCP client. If you use a custom scope file, include the new scope there too. To keep using the previous permissions, omit it from your custom scope file. The upload tool stays hidden when the scope is absent.

Ask your client to upload a specific file, for example “Upload `/absolute/path/report.pdf` to the root of My Space.” For a shared folder, give the folder link and check who can see its contents. The tool takes an absolute `file_path`, an optional `folder_token` (omit for the root), and an optional `filename`. It returns a file token, name and size. It creates a file without converting it to a native Doc or modifying sharing settings.

Files over 20 MiB upload in parts. If a request times out, check the destination before retrying to avoid a duplicate. Run `node --test test/drive-upload.test.cjs` to test uploads against a local mock server.

## Platform compatibility

The internal Lark app and its approved permissions can be reused across operating systems. The local connector requires Node.js 20 or later.

| Platform | Test status and setup |
| --- | --- |
| macOS | The documented setup targets macOS. Loading the connector and listing its MCP tools have been tested locally. The sign-in launcher uses zsh and stores the app secret in macOS Keychain. |
| Windows | **Untested.** The supplied `.command` launcher uses zsh. Native Windows setup needs an equivalent sign-in flow, such as a PowerShell launcher. The connector’s credential library supports Windows Credential Vault. |
| Linux | **Untested.** The launcher may work with zsh and a running Secret Service keyring accessible to your user session. The credential library uses `libsecret` and may also need its development package during installation. |

Windows and Linux compatibility reports are welcome. If you run into a problem, include your OS version, Node.js version, MCP client, the step that failed, and the error message with credentials and private workspace details removed. [Open a GitHub issue](https://github.com/spacingouty09/Lark-noCLI-assistant/issues/new)

## Set up the Lark app

1. Create or select an internal app in the [Lark Developer Console](https://open.larksuite.com/app).
2. In **Permissions & Scopes**, import [lark_user_scopes.json](lark_user_scopes.json) and enable `offline_access` for token refresh.
3. In **Security Settings**, add the redirect URL `http://localhost:16387/callback`.
4. Select the people who should use the app and submit the version for release. Your organization reviews the requested permissions. Lark also checks the signed-in user's rights on each resource.

For a custom permission list, copy the JSON file and edit its `scopes.user` array to match your approved permissions. Include `offline_access` in that array if you want token refresh. Set `LARK_SCOPE_FILE` to the copy’s absolute path in both the sign-in launcher environment and the MCP client. The connector validates the file and keeps a separate sign-in for each app and set of user permissions. By default it requests the 21 bundled user permissions plus `offline_access`.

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

The launcher uses [Lark's official OpenAPI MCP server](https://github.com/larksuite/lark-openapi-mcp) and adds user-authorized message reads and file downloads and uploads.
