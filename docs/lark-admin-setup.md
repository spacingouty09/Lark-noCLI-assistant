# Set up the internal Lark app

A developer configures the app in the organization's Lark workspace. A workspace reviewer approves the release. Each person who will use the connector then authorizes their own account on their Mac.

## Configure the app

To choose by feature instead of by permission, use the [card in Lark](../README.md#choose-features-in-lark). It replaces steps 1 to 4 below. Steps 5 to 7 still apply, although Lark's confirmation page may create the version for you.

1. Sign in to the international [Lark Developer Console](https://open.larksuite.com/app). Create an internal custom app, or open an existing app you manage in the intended workspace. If you reuse an app, check its existing permissions and availability before changing it.
2. Open **Credentials & Basic Info** and locate the **App ID** and **App Secret**. The person running the connector needs these for local setup. Enter the secret directly in the hidden setup prompt on the Mac. Keep it out of Git, client configuration, chat messages, and screenshots.
3. Enable the **Bot** feature for the messaging integration if it is absent. The connector uses personal authorization to search and read supported conversations. Its chat tools operate on demand, so setup requires no event subscriptions, public webhook, or bot invitation to each group.
4. Open **Permissions & Scopes → Batch Actions → Batch import/export scopes → Import**. For the bundled setup, paste [lark_user_scopes.json](../lark_user_scopes.json). For custom permissions, you can instead [select and preview an export](../README.md#choose-permissions-before-admin-review) directly from the console. Select **Next, Review New Scopes**, review the permissions, and add them. Enable `offline_access` for token refresh. The default connector requests the bundled user permissions plus `offline_access`.
5. In **Security Settings → Redirect URLs**, add `http://localhost:16387/callback` exactly. The browser returns the user to a short-lived login listener on the same Mac. If users set `LARK_OAUTH_PORT`, register `http://localhost:<that port>/callback` too.
6. In **Version Management & Release**, create a version, describe the requested access, check the scope changes, and select the intended members under **Availability**. Save and submit for release. Give your reviewer the app name and version number. The release page shows **Under Review** until the organization's review completes.
7. Once that version shows **Released**, follow the [Mac setup instructions](../README.md#submit-and-sign-in) and sign in as a member included in the release.

## Reviewing an upgrade

Compare your current permissions with the [changelog](../CHANGELOG.md) and [permission map](tools.md#permission-map). Review each addition, confirm the intended members, and check the release preview before submitting. After release, users who change their scope file should sign in again and restart their MCP client.

## What the reviewer is approving

| Area | What the connector can do when the user also has access |
| --- | --- |
| Chats | Find conversations, search visible messages, and read group, direct, or thread history. The connector exposes read-only chat tools. |
| Drive and Docs | Find files, create and list folders, read Docs, download files and exports, upload local files to writable folders, and create or edit Docs. |
| Wiki | Browse accessible spaces and pages, create nodes, and edit the underlying Docs where the user has editing rights. |
| Collaboration and embedded content | Add collaborators, comment, change comment subscriptions, transfer media, append board nodes, and publish embedded HTML or update a selected diagram. |
| Base | Inspect accessible data, views, fields and roles, comment on a record, and export where permitted. |
| Continued access | Refresh the user's authorization so each request can reuse the sign-in. |

For read-only client use, set `LARK_READONLY=1`. It hides writing tools but does not revoke permissions. For workspace enforcement, approve a reduced scope file excluding all write and sharing permissions. Review bundled permissions separately. For example, Base read access may include commenting and export.

The app's availability controls who can use it. Each person's existing Lark resource permissions still control which files, chats, and Wiki pages they can access. Local connector changes that reuse approved scopes can ship independently. When a Developer Console change requires another version, Lark prompts you to submit it.

[Lark's custom app review guide](https://open.larksuite.com/document/best-practices/intro-to-custom-app-review) · [Lark's permissions guide](https://open.larksuite.com/document/server-docs/getting-started/overview-of-app-scopes)

To refresh the scope validation catalog from Lark’s public directory, run `npm run refresh-catalog` from the checkout and review the catalog diff.
