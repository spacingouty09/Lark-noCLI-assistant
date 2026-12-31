# Lark noCLI assistant

[English](README.md) · **简体中文**

通过运行在本机的 MCP（模型上下文协议）服务器，将 **Codex、Claude Desktop 或 Claude Code** 连接到 Lark。你可以用自己的账号搜索云文档和知识库、查阅聊天记录、管理云盘文件。

如果公司尚未批准使用 Lark CLI，可以请管理员单独审核一个**企业自建应用**。连接器直接调用 Lark 的开放接口，无需安装 Lark CLI，也无需申请 CLI 使用权限。自建应用仍须遵守企业的审批和访问规则。

**提交审批前就能预览工具。** 你可以只申请文档搜索等单项权限，也可以使用项目自带的权限配置。将权限导出后，在本机即可查看每种配置能启用哪些工具。

[快速开始](#快速开始) · [权限申请流程](#权限申请流程) · [配置客户端](#配置客户端) · [兼容性](#兼容性) · [常见问题](docs/troubleshooting.md) · [更新日志](CHANGELOG.md)

## 工作原理

| 组件 | 所在位置 | 作用 |
| --- | --- | --- |
| 企业自建应用 | 你所在企业的 Lark 开发者后台 | 配置应用权限、可用人员和登录回调地址。 |
| MCP 连接器 | 你的电脑 | 引导你登录，向 AI 客户端提供工具，并以你的身份调用 Lark 接口。 |

企业决定应用可以申请哪些权限，你用自己的账号授权。每次访问文档、文件或聊天记录时，Lark 还会检查你对相应内容的访问权限。连接器使用用户身份，无需把机器人逐个拉进群聊。

## 可选的 Mac 私聊机器人

[配置 Codex 机器人](docs/bot.md#中文速览)后，可以私聊机器人，或在群聊、文档评论中 @ 它。所有结果只发回本人私聊。此功能使用独立的本机后台服务和应用事件，机器人需加入相应群聊才能接收群内提及。群聊和评论仅开放基础只读工具。私聊可按授权读取邮件、表格、任务和思维笔记，并确认任务修改。机器人请从固定目录中的[源码](#从源码安装)运行。

### 1.1.5 更新

[新建、重命名、移动、隐藏、显示和复制工作表](docs/tools.md#optional-111-tools)的工具现已可用，并已在 Lark 上实测。1.1.4 中这些操作会被 Lark 拒绝。无需申请新权限。

### 1.1.4 新增功能

除发送邮件外，每项权限现在都提供[其允许的全部工具](docs/tools.md#full-set-of-tools-per-permission)，涵盖电子表格、文档、云盘、知识库、画板、群聊、邮箱和任务，无需申请新权限。删除、撤回、邀请或恢复旧版本的工具会打开单独的窗口，只有你[输入 `confirmed`](docs/tools.md#typed-confirmation) 后才会执行。多数新工具仅通过模拟响应测试，请先使用临时文件试用。

### 1.1.3 新增功能

[1.1.3 完整配置](permissions/1.1.3-user.json)在 1.1.2 基础上仅[新增一项用户权限](permissions/1.1.3-additions.json) `mail:user_mailbox:readonly`。保存草稿时，连接器读取当前用户的主邮箱地址并填入发件人栏。发信功能仍禁用。管理员批准后，使用完整配置重新登录。默认权限配置保持不变。

[目录上传与续传、批量查询文件信息、同格追加多条链接](docs/tools.md#drive-and-sheets-in-113)均沿用已有用户权限。已在独立测试工作区验证。请先使用专用测试账号和临时文件。写入前需核对预览，目录上传会下载文件比对内容，可能增加网络流量。

### 1.1.2 权限配置与邮件草稿

[1.1.2 完整配置](permissions/1.1.2-user.json)提供 178 个工具，新增[草稿列表、读取、创建和编辑](docs/tools.md#mail-drafts)。相对 1.1.1，[新增三项用户权限](permissions/1.1.2-additions.json)用于读取邮件主题、地址字段和保存草稿。管理员批准后需重新进行个人授权。默认权限配置保持不变。

可请 Codex 保存纯文本草稿，也可以私聊[机器人](docs/bot.md#中文速览)发送 `/draft to=lee@example.com 询问最新进度`，核对预览后再确认保存。连接器拒绝申请发信权限。请在 Lark 邮箱中检查收件人并手动发送。

### 1.1.1 可选工具

[扩展授权配置](permissions/1.1.1-user.json)在默认 104 项工具基础上新增 64 项工具，支持读取邮件正文、读写电子表格、查看和创建思维笔记节点以及查看、创建和更新任务。[11 项增量权限](permissions/1.1.1-additions.json)用于比对。请在审批和个人授权后使用完整配置登录，或仅导出已获批的权限。详见[工具说明](docs/tools.md#optional-111-tools)。

## 支持的功能

| 类别 | 可以执行的操作 |
| --- | --- |
| 云文档和知识库 | 按关键词搜索、浏览知识库页面、读写文档、创建文档和知识库节点、复制文档、导入文件，以及将 Markdown 或 HTML 转为文档块。 |
| 云盘和附件 | 查看和创建文件夹，上传或下载文件及文档中的媒体资源，导出受支持的文档、电子表格、幻灯片和多维表格。 |
| 聊天记录 | 搜索消息，读取你有权查看的群聊、单聊和话题回复。聊天工具仅支持读取。 |
| 评论与协作 | 添加评论、回复、编辑回复、解决或重新打开评论、管理评论订阅、检查访问权限，以及查看或添加协作者。 |
| 多维表格 | 查看数据表、字段、视图、表单和角色，搜索记录并添加评论。 |
| 画板和 HTML | 读取和追加画板节点、下载画板图片、更改主题，以及发布或获取嵌入的 HTML5 内容。 |
| 文档动态 | 查看文档修订信息和正文中的 @ 提及，或监测指定文档的变化，每次最长 30 秒。 |

监测文档时，连接器会按需比较文档快照，不会在后台持续接收推送。更新嵌入的图表时，连接器会先请求确认，再替换选中的图表。目前无法直接修改单个已有画板节点。详见[工具指南](docs/tools.md)。

## 快速开始

请准备 Node.js 20 或更高版本、npm 和可用的系统凭据管理器。如果还没有自建应用，或所需权限尚未获批，请先按[权限申请流程](#权限申请流程)操作。

如果应用已经发布并使用内置权限配置，请先确认 [npm 包](https://www.npmjs.com/package/lark-nocli-assistant)指向本仓库，然后在终端运行以下命令。

```sh
npx lark-nocli-assistant setup
```

1. 按提示输入应用的 App ID 和 App Secret。输入密钥时，终端不会显示字符。如果系统已保存该 App ID 的密钥，可以直接按回车复用。
2. 连接器会将密钥存入系统凭据管理器，输出客户端配置，并启动浏览器登录流程。请确认你选中了正确的企业和账号。
3. 将输出的配置[合并到客户端](#配置客户端)，然后重启客户端。安装程序不会自动改写你的配置文件。

如果只想预览工具数量和客户端配置，可运行 `npx lark-nocli-assistant setup --dry-run`。该命令不会读写系统凭据，也不会要求登录 Lark。如果无法从 npm 获取安装包，可以[从源码安装](#从源码安装)。

## 权限申请流程

应用开发者在 Lark 开发者后台选择权限。提交审批前，先在本机预览导出的权限文件，确认它能启用你需要的工具。

```mermaid
flowchart TD
    A[创建或打开企业自建应用] --> B[在开发者后台选择用户身份权限]
    B --> C[导出 JSON 权限文件]
    C --> D[在本机预览可用的 MCP 工具]
    D --> E{工具是否满足需求？}
    E -->|需要调整| B
    E -->|满足| F[提交应用版本供管理员审核]
    F -->|审批通过并发布| G[用自己的 Lark 账号授权]
    G --> H[连接 Codex 或 Claude]
```

如果应用已经发布并包含所需权限，可以直接[登录授权](#提交审批与登录授权)并[配置客户端](#配置客户端)。升级已有安装前，请查看[更新日志](CHANGELOG.md)，确认权限是否有变化。

## 在 Lark 中选择功能

从 1.1.6 起，你可以在 Lark 聊天卡片中勾选需要的功能，无需了解权限名称。目前仅通过模拟的 Lark 响应测试。

```sh
npx lark-nocli-assistant features
```

1. 打开终端中的链接，并在 Lark 中确认。Lark 会新建应用，或更新你选择的应用，让它可以向你发送卡片。如需指定应用，请先设置 `LARK_APP_ID`。
2. 打开应用发来的卡片，勾选需要的功能，然后点击 **Continue**。需要 Lark 7.9 或更高版本。卡片目前为英文。
3. 在 Lark 中打开申请页面，核对后确认。如果企业需要审核应用变更，接下来由管理员审批。
4. 运行终端最后显示的命令完成登录。

完成第 3 步之前请保持终端打开。取消勾选某项功能不会从应用中移除对应权限，如需移除，请在开发者后台操作。如果 [Mac 机器人](docs/bot.md)使用同一个应用，请先停止它。

## 提交审批前选择权限

应用所有者或有编辑权限的协作者可以执行以下操作。如果你只有应用使用权限，请联系开发者配置。

1. 在 [Lark 开发者后台](https://open.larksuite.com/app)打开企业自建应用。如果你使用飞书，请打开[飞书开发者后台](https://open.feishu.cn/app)，并在运行安装命令时和 MCP 客户端配置中都设置 `LARK_DOMAIN=feishu`。
2. 进入 **Permissions & Scopes（权限管理）**，按需选择 **User token scopes（用户身份权限）**。例如，搜索文档需要 `search:docs:read`。如需自动刷新令牌，请一并选择 `offline_access`。
3. 依次点击 **Batch Actions → Batch import/export scopes → Export**，将 JSON 文件保存到仓库目录之外。只保留你打算在本机申请的用户权限。连接器会忽略租户权限。
4. 在终端中运行以下命令，预览导出的权限。预览无需登录，也不会向 Lark 提交申请。

```sh
export LARK_SCOPE_FILE="$HOME/Downloads/lark-scopes.json"
npx lark-nocli-assistant check-scopes "$LARK_SCOPE_FILE"
```

预览会列出用户权限、可用工具，以及超出内置配置的权限。即使获得了某项权限，连接器也只能提供已经实现的工具。如果预览显示可用工具为零，请先检查所选权限，再提交审批。

### 仅搜索文档

下面的配置可以搜索文档和知识库，并自动刷新令牌。

```json
{
  "scopes": {
    "tenant": [],
    "user": ["search:docs:read", "offline_access"]
  }
}
```

预览会列出 `search.v2.docWiki.search` 和 `docx.builtin.search`。在 MCP 客户端中，它们分别显示为 `search_v2_docWiki_search` 和兼容接口 `docx_builtin_search`。如果还需要读取搜索结果中的文档正文，请另行申请 `docx:document:readonly`。

### 使用内置权限配置

在开发者后台导入 [lark_user_scopes.json](lark_user_scopes.json)，再单独启用 `offline_access`。使用内置配置时，请勿设置 `LARK_SCOPE_FILE`。如果之前在同一终端中设置过该变量，可在 Bash 或 zsh 中运行 `unset LARK_SCOPE_FILE`。

请参阅[权限与工具对照表](docs/tools.md#permission-map)了解各项权限的用途。如需隐藏写入工具，可设置 `LARK_READONLY=1`。

## 提交审批与登录授权

1. 在 **Security Settings（安全设置）** 中添加重定向地址 `http://localhost:16387/callback`。如果自定义了端口，请将地址中的端口号改成实际使用的值。
2. 在 **Version Management & Release（版本管理与发布）** 中创建版本，核对权限变更，选择应用的可用人员，然后按企业的[审批规则](https://open.larksuite.com/document/server-docs/getting-started/overview-of-app-scopes)提交审核。
3. 版本发布后，在设置权限文件路径的同一个终端中运行以下命令。

```sh
npx lark-nocli-assistant setup
```

在浏览器中选择正确的企业和账号完成登录。请勿把密钥、令牌或授权链接写入 Git 仓库、客户端配置或问题报告。

## 配置客户端

优先使用 `setup` 输出的配置，其中包含固定的连接器版本和你选择的设置。请将示例中的 `cli_YOURAPPID` 换成实际的 App ID。

- 使用**自定义权限配置**时，客户端中的 `LARK_SCOPE_FILE` 必须与登录时使用的绝对路径一致。
- 使用**内置权限配置**时，请移除示例中的 `LARK_SCOPE_FILE`。编辑 JSON 时，记得同时删除上一行末尾多余的逗号。
- 如果客户端找不到 `npx`，请填写其绝对路径，并确认客户端的 `PATH` 中包含 Node.js 所在目录。

### Codex

将以下配置添加到 `~/.codex/config.toml`。

```toml
[mcp_servers.lark-nocli]
command = "npx"
args = ["-y", "lark-nocli-assistant@1.1.5", "mcp"]

[mcp_servers.lark-nocli.env]
LARK_APP_ID = "cli_YOURAPPID"
LARK_SCOPE_FILE = "/absolute/path/to/lark-scopes.json"
```

### Claude Desktop

在 macOS 上，将以下配置合并到 `~/Library/Application Support/Claude/claude_desktop_config.json`。如果已有 `mcpServers`，只需在其中添加 `lark-nocli`，保留其他服务器配置。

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

在已设置权限文件路径的终端中运行以下命令。如果使用内置权限配置，请省略第二个 `--env` 参数及其对应的值。

```sh
claude mcp add lark-nocli --transport stdio --scope user \
  --env LARK_APP_ID=cli_YOURAPPID --env LARK_SCOPE_FILE="$LARK_SCOPE_FILE" \
  -- npx -y lark-nocli-assistant@1.1.5 mcp
```

重启客户端后，可以用下面的请求测试连接。请把《项目计划》换成你有权访问的文档标题。

> 请在 Lark 云文档和知识库中搜索《项目计划》，只列出匹配的标题和链接。

## 环境变量

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `LARK_APP_ID` | 首次配置时必填 | 企业自建应用的 App ID。 |
| `LARK_SCOPE_FILE` | 使用内置权限配置 | 自定义权限文件的绝对路径。使用自定义配置时，每个应用与权限集合的组合都需要单独登录。 |
| `LARK_DOMAIN` | `lark` | 使用中国大陆版飞书时设为 `feishu`。 |
| `LARK_OAUTH_PORT` | `16387` | 本机接收登录回调的端口。 |
| `LARK_DOWNLOAD_DIR` | `~/Documents/Codex/Lark Downloads` | 每次下载都会在此目录下新建一个私有子目录。 |
| `LARK_READONLY` | `0` | 设为 `1` 可隐藏写入工具。仍可搜索、读取、转换、导出和下载。该设置不会撤销已授予的权限。 |
| `LARK_TOOL_GROUPS` | 全部 | 1.1.4 起可用。填写要显示的类别，以逗号分隔，例如 `docs,sheets,mail`。参阅[类别列表](docs/tools.md#showing-fewer-tools)。 |

## 兼容性

| 平台 | 支持情况 |
| --- | --- |
| macOS | 已在 Lark、Node.js 22 和 macOS 钥匙串环境下测试。可选的双击启动脚本使用 zsh。 |
| Windows | **尚未测试。** 请从终端运行安装命令。凭据库支持 Windows 凭据管理器。 |
| Linux | **尚未测试桌面登录。** 需要可用的 Secret Service 密钥环。Debian 或 Ubuntu 用户可能还需要安装 `libsecret-1-dev`。 |
| 飞书 | **尚未测试。** 支持切换域名。请在飞书开发者后台确认所需权限和接口是否可用。 |

遇到问题时，请先查看[故障排查指南](docs/troubleshooting.md)。欢迎[提交兼容性问题](https://github.com/spacingouty09/Lark-noCLI-assistant/issues/new)，附上操作系统、Node.js 版本、客户端、出错步骤和已隐去敏感信息的报错内容。

## 从源码安装

```sh
git clone https://github.com/spacingouty09/Lark-noCLI-assistant.git
cd Lark-noCLI-assistant
npm ci
node lark-app.cjs setup
```

请将仓库保存在固定路径下。预览权限或登录时，将命令中的 `npx lark-nocli-assistant` 换成 `node lark-app.cjs`。

如果希望客户端一直运行本机源码，请将生成配置中的 `command` 改为 Node.js 可执行文件的绝对路径，并将 `args` 改为只包含 `lark-app.cjs` 绝对路径的数组。macOS 用户也可以双击 `Connect Lark.command` 完成登录。

## 开发与发布

[启动程序](lark-app.cjs)基于 [Lark OpenAPI MCP 服务器](https://github.com/larksuite/lark-openapi-mcp)，根据用户权限和只读设置选择可用工具。项目通过[工具注册模块](lib/release-tools.cjs)、[搜索适配器](lib/search.cjs)和[文档工具](lib/document-tools.cjs)扩展 SDK 的功能。

```sh
npm test                  # 运行本地测试，无需 Lark 账号
npm run test:package      # 在临时项目中安装并测试 npm 安装包
npm run check             # 检查与上游 SDK 的兼容性
npm run refresh-catalog   # 更新公开权限目录，运行后请检查变更
```

有关 GitHub Actions、版本标签和 npm 可信发布的配置，请参阅[发布指南](docs/publishing.md)。
