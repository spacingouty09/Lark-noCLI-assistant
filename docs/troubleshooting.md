# Verify and troubleshoot the connection

## First read

Restart the configured client, open a new chat, and ask “Use the Lark connector to list at most one Wiki space I can access. Return only the count.” Then try a read-only request against a document you can open in Lark. An empty list can be a successful response if the account has no visible spaces. File or Wiki writes should be tested in a document you can safely edit.

## Common setup problems

| Symptom | What to check |
| --- | --- |
| Search still uses the older endpoint or asks for broad Drive access | Restart the client with the updated launcher. Check that `search_v2_docWiki_search` is listed and that the user granted `search:docs:read`. A client connected to an older process may still use the previous handler. |
| No results for a known file | Try the exact title, remove filters, and check the signed-in workspace. Follow `page_token` if present. A successful empty result differs from an authorization error. |
| Some new tools are missing | Check `LARK_READONLY`, the selected scope file and the client’s launcher path. See the [tool guide](tools.md) for capabilities that require multiple scopes. |
| The client cannot start the MCP server | Run `node --version` and `command -v node` in Terminal. Use that executable's full path and the absolute path to `lark-app.cjs` in the client. Run `npm ci` in the checkout. Desktop clients may have a different PATH from Terminal. |
| The launcher asks for an app ID or first-time setup | Set `LARK_APP_ID` in the client to the same app ID used in `setup`. Run the setup script as the same macOS user that runs the client. |
| Lark rejects the redirect URL | Check that this app's registered redirect URL is exactly `http://localhost:16387/callback` (or your `LARK_OAUTH_PORT`). Start login and complete it in a browser on the same Mac. |
| Sign-in expires or the callback port is busy | Finish one login at a time. If the one-minute authorization window expires, rerun the setup script to get a fresh link. If the port stays busy, use `lsof -nP -iTCP:16387 -sTCP:LISTEN` to identify its owner, or set `LARK_OAUTH_PORT` to a free port in both the launcher and the client, and register the matching redirect URL. |
| You have to sign in again every couple of hours | Confirm the current profile and grant include `offline_access`. Restart older MCP processes after upgrading. If the grant was revoked, sign in once with the same profile. |
| Your workspace is on Feishu (China) | Set `LARK_DOMAIN=feishu` in the launcher and the client, and use the [Feishu Developer Console](https://open.feishu.cn/app). |
| An older release shows approved and the new one shows under review | Check the exact version in **Version Management & Release**. An earlier release covers its approved scopes. Wait for the version with the new scopes to show **Released**, then sign in again so the user can grant them. |
| Sign-in succeeds but a particular tool reports access denied | The tool result includes Lark's error `code` and `msg`. Check that the current release includes the tool's user scopes and that you authorized the correct workspace account. Check the required scopes for `99991679`. For `99991668`, check the session before retrying a write. Open the same resource in Lark to check your access. Document and Wiki edits require edit rights. |
| The assistant cannot create or edit Docs | Check whether `LARK_READONLY=1` is set in the client. It removes the write tools on purpose. |
| The connector works in one client only | Compare the app ID, absolute Node path, checkout path, and macOS user in both configurations. Restart the client that had the old settings. |
| A download succeeds but the file is hard to find | The tool returns the full local path. Each download gets its own folder under `~/Documents/Codex/Lark Downloads`, or under `LARK_DOWNLOAD_DIR` if set. |

## Session renewal

The connector uses the SDK’s Keychain-backed session store. MCP checks your session on each request. While running, the Mac bot also checks once a minute, including when chat is idle. Within five minutes of expiry, clients sharing a profile coordinate a single [Lark refresh](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/authentication-management/access-token/refresh-user-access-token). A successful response replaces both tokens together. Routine requests never open the sign-in page.

Use `node lark-app.cjs bot status` to check the listener. A renewal state of `ready` means a refresh grant is available. For `retry_pending`, check connectivity and try again after 30 seconds. If you see `sign_in_required` or Lark reports an expired, revoked or already used grant, run `node lark-app.cjs login` once with your original app and profile settings. Finish only the latest sign-in. After a long time offline a new sign-in may be unavoidable.

## Keep credentials and workspace data local

Client config needs the app ID and launcher path. The setup script accepts the app secret in a hidden prompt and stores it in macOS Keychain under **Lark MCP for Codex and Claude**, keyed by app ID. The upstream Lark MCP server manages the user's OAuth session. A public clone contains code and permission names only. Keep authentication links, QR codes, tokens, debug logs, downloaded files, and exported client settings out of commits and issue reports.

If a real app secret has been shared, rotate it in **Credentials & Basic Info** and rerun the setup on each authorized computer. Revoking an existing user's OAuth grant is a separate action in Lark. Removing a client configuration only stops that client from launching the connector.
