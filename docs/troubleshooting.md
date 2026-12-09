# Verify and troubleshoot the connection

## First read

Restart the configured client, open a new chat, and ask “Use the Lark connector to list at most one Wiki space I can access. Return only the count.” Then try a read-only request against a document you can open in Lark. An empty list can be a successful response if the account has no visible spaces. File or Wiki writes should be tested in a document you can safely edit.

## Common setup problems

| Symptom | What to check |
| --- | --- |
| The client cannot start the MCP server | Run `node --version` and `command -v node` in Terminal. Use that executable's full path and the absolute path to `lark-app.cjs` in the client. Run `npm ci` in the checkout. Desktop clients may have a different PATH from Terminal. |
| The launcher asks for an app ID or first-time setup | Set `LARK_APP_ID` in the client to the same app ID used in `Connect Lark.command`. Run the setup script as the same macOS user that runs the client. |
| Lark rejects the redirect URL | Check that this app's registered redirect URL is exactly `http://localhost:16387/callback`. Start login and complete it in a browser on the same Mac. |
| Sign-in expires or the callback port is busy | Finish one login at a time. If the one-minute authorization window expires, rerun the setup script to get a fresh link. If the port stays busy, use `lsof -nP -iTCP:16387 -sTCP:LISTEN` to identify its owner. |
| An older release shows approved and the new one shows under review | Check the exact version in **Version Management & Release**. An earlier release covers its approved scopes. Wait for the version with the new scopes to show **Released**, then sign in again so the user can grant them. |
| Sign-in succeeds but a particular tool reports access denied | Check that the current release includes the tool's user scopes and that you authorized the correct workspace account. Open the same resource in Lark to check your access. Document and Wiki edits require edit rights. |
| The connector works in one client only | Compare the app ID, absolute Node path, checkout path, and macOS user in both configurations. Restart the client that had the old settings. |
| A download succeeds but the file is hard to find | The tool returns the full local path. Each download gets its own folder under `~/Documents/Codex/Lark Downloads`. |

## Keep credentials and workspace data local

Client config needs the app ID and launcher path. The setup script accepts the app secret in a hidden prompt and stores it in macOS Keychain under **Lark MCP for Codex and Claude**, keyed by app ID. The upstream Lark MCP server manages the user's OAuth session. A public clone contains code and permission names only. Keep authentication links, QR codes, tokens, debug logs, downloaded files, and exported client settings out of commits and issue reports.

If a real app secret has been shared, rotate it in **Credentials & Basic Info** and rerun the setup on each authorized Mac. Revoking an existing user's OAuth grant is a separate action in Lark. Removing a client configuration only stops that client from launching the connector.
