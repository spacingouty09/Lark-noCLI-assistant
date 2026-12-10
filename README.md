# Lark noCLI assistant

If your company hasn’t approved Lark CLI for your account, you can still connect Codex or Claude to Lark on macOS through an **internal Lark app**. Your Lark admin reviews the app and its requested permissions separately. Once the app is approved for you, sign in with your Lark account. The connector then calls the Lark API directly, without installing Lark CLI or requesting CLI access.

## What you can access

Each operation requires both an approved app permission and access to the item in your own Lark account.

| Lark content | What you can do from Codex or Claude |
| --- | --- |
| Group chats, direct messages, and threads | Search messages by keyword, read individual messages, and retrieve conversation or thread history. Chat access is read-only. |
| Docs | Search and read documents. Where you have edit rights, create Docs, add content, and update existing text blocks. |
| Wiki spaces and pages | Browse spaces and child pages, create pages, and read or edit pages backed by Docs. |
| Drive folders and files | List folder contents, find files, and download files you have permission to download. |
| Sheets, Base tables, and Slides | Request and download exports in the formats Lark supports for each item. |

Downloads are saved in a new folder under `~/Documents/Codex/Lark Downloads`.

For the workspace reviewer, see the [app setup and permission guide](docs/lark-admin-setup.md). For connection tests and common errors, see [troubleshooting](docs/troubleshooting.md).

## Platform compatibility

The internal Lark app and its approved permissions can be reused across operating systems. The local connector requires Node.js 20 or later.

| Platform | Test status and setup |
| --- | --- |
| macOS | The documented setup targets macOS. Loading the connector and listing its MCP tools have been tested locally. The sign-in launcher uses zsh and stores the app secret in macOS Keychain. |
| Windows | **Untested.** The supplied `.command` launcher uses zsh. Native Windows setup needs an equivalent sign-in flow, such as a PowerShell launcher. The connector’s credential library supports Windows Credential Vault. |
| Linux | **Untested.** The launcher may work with zsh and a running Secret Service keyring accessible to your user session. The credential library uses `libsecret` and may also need its development package during installation. |

Windows and Linux compatibility reports are welcome. If you run into a problem, include your OS version, Node.js version, MCP client, the step that failed, and the error message with credentials and private workspace details removed. [Open a GitHub issue](https://github.com/spacingouty09/Lark-noCLI-assistant/issues/new)

## Choose permissions for version 1.0.2

Open [the permission picker](permissions/index.html) in a browser from a local checkout. Search by product or scope ID and tick each permission under **User** or **App (tenant)**. Enter the purpose, then select **Prepare approval request**. Download the review request to share with your app developer. The scope JSON can be imported in Lark. The picker works offline and starts with an empty selection on each page load.

The picker includes the international Lark Open Platform’s public custom-app scope directory as of December 10, 2026. Lark marks some entries offline, and availability depends on the target workspace. The release reviewer approves changes for that workspace. Each user separately authorizes personal access. Approval alone does not add new Codex or Claude tools. [Lark scope directory](https://open.larksuite.com/document/ukTMukTMukTM/uYTM5UjL2ETO14iNxkTN/scope-list)

After release, save the chosen JSON at a stable private path. Set `LARK_SCOPE_FILE` to its absolute path both when running the sign-in launcher and in the MCP client’s environment next to `LARK_APP_ID`. For example:

```sh
export LARK_SCOPE_FILE="$HOME/Downloads/lark-selected-scopes.json"
./"Connect Lark.command"
```

The personal connector requests only the selected user permissions. Select `offline_access` if you want token refresh. App-identity selections are included in the admin request and require an app-identity integration to use. Changing the user selection uses a separate local sign-in profile. Older sessions and existing workspace grants can be revoked separately in Lark. Installations without `LARK_SCOPE_FILE` keep the original 20 user permissions plus `offline_access`.

## Set up the Lark app

1. Create or select an internal app in the [Lark Developer Console](https://open.larksuite.com/app).
2. In **Permissions & Scopes**, import your selected scope JSON, or use the original user permissions from [lark_user_scopes.json](lark_user_scopes.json). Include `offline_access` if continued access is needed.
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
