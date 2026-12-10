# Set up the internal Lark app

A developer configures the app in the organization's Lark workspace. A workspace reviewer approves the release. Each person who will use the connector then authorizes their own account on their Mac.

## Configure the app

1. Sign in to the international [Lark Developer Console](https://open.larksuite.com/app). Create an internal custom app, or open an existing app you manage in the intended workspace. If you reuse an app, check its existing permissions and availability before changing it.
2. Open **Credentials & Basic Info** and locate the **App ID** and **App Secret**. The person running the connector needs these for local setup. Enter the secret directly in the hidden setup prompt on the Mac. Keep it out of Git, client configuration, chat messages, and screenshots.
3. Enable the **Bot** feature for the messaging integration if it is absent. The connector uses personal authorization to search and read supported conversations. Its chat tools operate on demand, so setup requires no event subscriptions, public webhook, or bot invitation to each group.
4. Open **Permissions & Scopes → Batch Actions → Batch import/export scopes → Import**. Import the scope JSON from the [permission picker](../permissions/index.html). Choose **Next, Review New Scopes**, check each identity and scope against the requester’s purpose, and add the selected permissions. For the original setup, use [lark_user_scopes.json](../lark_user_scopes.json) with its 20 user permissions and enable `offline_access` for refresh. Importing additions does not remove prior app grants.
5. In **Security Settings → Redirect URLs**, add `http://localhost:16387/callback` exactly. The browser returns the user to a short-lived login listener on the same Mac.
6. In **Version Management & Release**, create a version, describe the requested access, check the scope changes, and select the intended members under **Availability**. Save and submit for release. Give your reviewer the app name and version number. The release page shows **Under Review** until the organization's review completes.
7. Once that version shows **Released**, follow the [Mac setup instructions](../README.md#connect-on-macos) and sign in as a member included in the release.

## Make the picker available inside Lark

For a shared picker, serve the `permissions/` directory over HTTPS on your organization’s static host. Keep `index.html`, `catalog.js`, and `picker.js` together. In your custom app’s web app feature, set the desktop and mobile home URLs to the hosted `index.html` and submit that feature in the release. Team members can also open the page locally from a checkout. The picker does not require an app secret, a server-side session, or access to Lark content.

## What the reviewer is approving

| Area | What the connector can do when the user also has access |
| --- | --- |
| Chats | Find conversations, search visible messages, and read group, direct, or thread history. The connector exposes read-only chat tools. |
| Drive and Docs | Find files, list folders, read Docs, download files and exports, and create or edit Docs. |
| Wiki | Browse accessible spaces and pages, create nodes, and edit the underlying Docs where the user has editing rights. |
| Continued access | Refresh the user's authorization so each request can reuse the sign-in. |

The app's availability controls who can use it. Each person's existing Lark resource permissions still control which files, chats, and Wiki pages they can access. Local connector changes that reuse approved scopes can ship independently. When a Developer Console change requires another version, Lark prompts you to submit it.

[Lark's custom app review guide](https://open.larksuite.com/document/best-practices/intro-to-custom-app-review) · [Lark's permissions guide](https://open.larksuite.com/document/server-docs/getting-started/overview-of-app-scopes)

To refresh the offline picker from Lark’s public directory, run `node permissions/refresh-catalog.cjs` from the checkout and review the catalog diff.
