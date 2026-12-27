# Private Codex bot on macOS

An optional background process connects your internal Lark bot to Codex on your Mac. Your normal MCP client can stay closed. The Mac must be awake, signed in and online. This mode uses the international Lark service and supports a separate named profile for custom scopes. Feishu, Windows and Linux are outside the current bot implementation.

## Before you start

1. Use an internal app restricted to the intended account. Enable its bot capability and long connection event delivery. Check the effective app version and the following **app identity** permissions. Your organization's review process applies to changes. These commands never submit a release.
2. Install dependencies in a permanent checkout with `npm ci`. Sign in to the intended account using the normal [noCLI setup](../README.md#quick-start). Keep the App Secret in Keychain.
3. Install and sign in to Codex on the Mac. This integration uses Codex CLI, with no Lark CLI dependency. The bot shares the signed-in Codex account's usage limits.

| Action | Event or API | App permission |
| --- | --- | --- |
| Receive DMs | `im.message.receive_v1` | `im:message.p2p_msg:readonly` |
| Receive user mentions in groups the bot has joined | `im.message.receive_v1` | `im:message.group_at_msg:readonly` |
| Receive a document comment notification | `drive.notice.comment_add_v1` | `docs:document.comment:read` |
| Read the matching comment or reply as the bot | `GET /open-apis/drive/v1/files/:file_token/comments/:comment_id/replies` | `docs:document.comment:read` and access to the document |
| Send a private result to the owner | `POST /open-apis/im/v1/messages?receive_id_type=open_id` | `im:message:send_as_bot` |

Use a real @mention selected from Lark. The bot must be available in that group or document. Event delivery and reading a document are separate checks. The worker never adds itself to groups or changes document sharing. If Lark delivers a mention but the comment cannot be read, the bot sends a private error.

## Local setup

Run from a permanent checkout. Replace the placeholder with your internal app ID. Set `LARK_KEYCHAIN_SERVICE` only if an older installation used a different Keychain service.

```sh
export LARK_APP_ID=cli_your_app_id
export CODEX_BIN="$(command -v codex)"
node lark-app.cjs bot setup
node lark-app.cjs bot check
node lark-app.cjs bot start
node lark-app.cjs bot status
```

Check the name printed by setup before starting. It pins the current user's app-specific open ID and bot identity. Repeating setup cannot silently switch owners. The check calls Codex for tool discovery and sends no message. A connected status verifies the long connection only. Test each trigger in Lark.

- DM the bot a question. Send `/reset` to clear recent conversation memory.
- Mention it in a group or a document comment and check your DM for the answer.
- To send yourself a local notification, run `printf '%s\n' 'Hello' | node lark-app.cjs bot notify`.
- Run `node lark-app.cjs bot stop` to unload the LaunchAgent and disable login startup. Use `bot run` for foreground debugging only when the service is stopped. Stop before moving the installation.

## Reply to a shared Mail card

Forward a Mail card in a DM and reply directly to it with your question. The listener verifies the parent message, sender and chat. With both Mail read scopes it tries the card's message IDs, falling back to up to 20 recent INBOX metadata records when the card cannot be resolved. It requires one matching preview and checks the plain-text body again. A preview match is a heuristic. Verify the source before applying. A missing, ambiguous or inaccessible match leaves a clearly labeled preview. Direct card replies use at most 24,000 Unicode characters and flag truncation. Use the paged MCP message reader for longer bodies or HTML. The model receives quoted content as data with tools disabled.

For task changes, authorize `task:task:read` and `task:task:writeonly`. Keep the existing message read permission. The local listener prepares a private draft. The model receives no task write tool.

Set `LARK_BOT_PROFILE` to a short lowercase name such as `test` and `LARK_SCOPE_FILE` to the absolute path of the separate export before running noCLI setup and bot setup. Use the same profile name for each bot command. A named profile has a separate owner binding, login service and event history. Verify the app and account before starting it. The default service stays independent.

The listener checks up to 500 ongoing tasks. Include a task link when the title is ambiguous. It shows the selected task, title and proposed addition in a private draft. Only a matching owner DM of `/apply <code>` within ten minutes can save it. Use `/cancel` or `/reset` to discard it. The listener checks for changes before saving, appends to the description, changes the title only when requested and reads the result back. Other fields are left alone. This flow has only been tested with simulated events.

## Save a Mail draft

With the 1.1.2 profile approved and authorized, DM the bot `/draft to=lee@example.com ask about Friday’s deadline`, or reply to a forwarded Mail card with `/draft thank them for the update`. A plain request such as “Draft a reply thanking them” also works. A matched sender can be suggested from a verified mailbox header. Otherwise the recipient stays blank unless you supply `to=`. Check the address and any partial-content warning before saving. A reply uses the original message identifier when available.

Use `/edit-draft ID shorten the second paragraph` to propose changes to a saved plain-text draft. Check all recipients, subject and body. DM the displayed `/save-draft CODE` within ten minutes. Each code can save once. A new preview supersedes the previous email preview. Use `/cancel` to discard pending changes or `/reset` to also clear conversation memory. A saved draft remains unsent. Open Drafts in Lark Mail to review it and send it yourself. The model only supplies the subject and body. The listener checks ownership and consent before writing.

## Data boundaries

Only owner-authored DMs and explicit owner mentions trigger Codex. Only the pinned owner's DM can receive results. Requests and relevant retrieved content go to the signed-in Codex service. Treat message and document content as potentially untrusted. The worker starts an ephemeral, read-only Codex session with shell tools, web search, user configuration, plugins, hooks and other apps disabled. Group and comment requests retain seven read tools. Owner DMs can also use the authorized Mail, Tasks, Sheets and MindNote readers. It verifies the OAuth account before serving these reads. Reconnect manually if consent expires.

The LaunchAgent is `~/Library/LaunchAgents/com.lark-nocli-assistant.gateway.plist`. Private settings, health counters and recent duplicate-detection hashes live under `~/Library/Application Support/Lark-noCLI-assistant`. Up to three previous turns per conversation are used for 30 minutes in memory. The bot removes its temporary Codex answer file after processing. It does not archive messages. Events queued during a restart can be lost. The bot handles text and text portions of rich posts, with a 12,000-character input limit and truncated long answers. It never submits approval requests or posts public replies.

## 中文速览

此功能适用于已登录 Codex 的 Mac 和国际版 Lark。使用默认 noCLI 账号登录后，在固定目录中依次执行上面的 setup、check、start 和 status 命令。请先核对绑定的账号。Mac 需要保持唤醒和联网。

机器人只处理本人发来的私聊以及本人在群聊、文档评论中对机器人的明确 @ 提及。群聊需要先邀请机器人加入，评论读取还需要机器人能访问相应文档。结果只发回本人私聊。问题及相关资料会交给 Codex 处理。群聊和评论保留七项基础只读工具。私聊可按授权读取邮件、表格、任务和思维笔记。直接回复邮件卡片时，机器人会尝试按预览唯一匹配正文，失败时明确标注仅有预览。超出 24,000 字符的正文会标注截断。默认只起草修改建议。在独立测试配置中授权任务读取和更新后，可在十分钟内私聊发送对应的 /apply 确认码保存修改，或用 /cancel 取消。此流程仅通过模拟测试。发送 `/reset` 可清除短期对话记忆。运行 `node lark-app.cjs bot stop` 可停止服务并取消登录自启。

1.1.2 授权后，可私聊发送 `/draft to=lee@example.com 询问进度`，或直接回复邮件卡片 `/draft 起草一封感谢回复`。编辑已有纯文本草稿时使用 `/edit-draft 草稿ID 修改要求`。核对收件人和正文后，十分钟内私聊发送预览中的 `/save-draft 确认码` 即可保存一次。机器人不会发送邮件，请在 Lark 草稿箱中手动发送。
