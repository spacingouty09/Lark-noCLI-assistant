#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');
const { createRequire } = require('node:module');
const { pipeline } = require('node:stream/promises');
const { readSettings, inGroups } = require('./lib/settings.cjs');
const { errorResult, repeatParams, safeFilename } = require('./lib/tool-helpers.cjs');

const install = __dirname;
const local = createRequire(path.join(install, 'package.json'));
const pkg = path.join(path.dirname(local.resolve('@larksuiteoapi/lark-mcp/package.json')), 'dist');
const { releaseTools } = require('./lib/release-tools.cjs');
const baselineReads = {
  'space:document:retrieve': ['drive.v1.file.list'],
  'docx:document:readonly': ['docx.v1.document.get', 'docx.v1.document.rawContent', 'docx.v1.documentBlock.list'],
  'wiki:space:retrieve': ['wiki.v2.space.list'],
  'wiki:node:read': ['wiki.v2.space.getNode'],
  'wiki:node:retrieve': ['wiki.v2.spaceNode.list'],
  'im:chat:read': ['im.v1.chat.list', 'im.v1.chat.get'],
  'search:message': ['search.v2.message.create'],
  'docs:document:export': ['drive.v1.exportTask.create', 'drive.v1.exportTask.get'],
};
const baselineWrites = {
  'docx:document:create': ['docx.v1.document.create'],
  'docx:document:write_only': ['docx.v1.documentBlock.patch', 'docx.v1.documentBlockChildren.create'],
  'wiki:node:create': ['wiki.v2.spaceNode.create'],
  'space:folder:create': ['drive.v1.file.createFolder'],
};
const readTools = Object.values(baselineReads).flat();
const writeTools = Object.values(baselineWrites).flat();
const customReadScopes = {
  'im.user.history': 'im:message:readonly',
  'im.user.message': 'im:message:readonly',
  'drive.v1.file.download': 'drive:file:download',
  'drive.v1.exportTask.download': 'docs:document:export',
};

function buildAppTools({ sdk, z, downloadDir }) {
  const messageId = z.string().regex(/^om_[A-Za-z0-9_-]+$/);
  const seconds = z.string().regex(/^\d{1,11}$/);
  const reads = [
    {
      name: 'im.user.history',
      description: 'Read a page of visible messages in a chat or thread. Set sort_type to ByCreateTimeDesc ' +
        'for the newest messages first. start_time and end_time (Unix seconds) filter chats, not threads.',
      schema: {
        container_id: z.string().min(1),
        container_id_type: z.enum(['chat', 'thread']),
        sort_type: z.enum(['ByCreateTimeAsc', 'ByCreateTimeDesc']).optional()
          .describe('Message order. Default ByCreateTimeAsc (oldest first).'),
        start_time: seconds.optional().describe('Earliest message time in Unix seconds. Chats only.'),
        end_time: seconds.optional().describe('Latest message time in Unix seconds. Chats only.'),
        page_size: z.number().int().min(1).max(50).optional(),
        page_token: z.string().optional(),
      },
      url: '/open-apis/im/v1/messages',
    },
    {
      name: 'im.user.message',
      description: 'Read up to 50 visible messages by message ID.',
      schema: { message_ids: z.union([messageId, z.array(messageId).min(1).max(50)]) },
      url: '/open-apis/im/v1/messages/mget',
    },
  ];
  const tools = reads.map(({ name, description, schema, url }) => ({
    name, project: 'im', accessTokens: ['user'], description, schema,
    customHandler: async (client, args, { userAccessToken } = {}) => {
      const { useUAT, ...params } = args || {};
      try {
        const response = await client.request(
          { method: 'GET', url, params, paramsSerializer: repeatParams },
          sdk.withUserAccessToken(userAccessToken));
        return { isError: Boolean(response?.code), content: [{ type: 'text', text: JSON.stringify(response) }] };
      } catch (error) {
        return errorResult(error);
      }
    },
  }));
  for (const kind of ['file', 'exportTask']) {
    tools.push({
      name: 'drive.v1.' + kind + '.download', project: 'drive', accessTokens: ['user'],
      description: kind === 'file'
        ? 'Download a Lark Drive file to a new private folder on this computer. Returns the saved path.'
        : 'Download a finished Lark export (file_token from drive.v1.exportTask.get) to a new private folder on this computer. Returns the saved path.',
      schema: { token: z.string().regex(/^[A-Za-z0-9_-]+$/), filename: z.string().min(1).max(150).optional() },
      customHandler: async (client, args, { userAccessToken } = {}) => {
        let stream;
        let dir;
        try {
          if (!userAccessToken || !/^[A-Za-z0-9_-]+$/.test(args.token)) throw Error('Invalid file token or missing user session.');
          // The MCP HTTP adapter unwraps response.data, unlike the default SDK download wrapper.
          const prefix = kind === 'file' ? 'files' : 'export_tasks/file';
          const response = await client.request({
            method: 'GET', url: '/open-apis/drive/v1/' + prefix + '/' + args.token + '/download',
            responseType: 'stream', maxRedirects: 0, timeout: 60000,
          }, sdk.withUserAccessToken(userAccessToken));
          stream = response?.data ?? response;
          if (typeof stream?.pipe !== 'function') throw Error('No download stream returned by Lark.');
          if (kind === 'exportTask' && /application\/json/i.test(stream.headers?.['content-type'] || ''))
            return errorResult({response:{data:stream}});
          await fs.promises.mkdir(downloadDir, { recursive: true, mode: 0o700 });
          dir = await fs.promises.mkdtemp(path.join(downloadDir, 'file-'));
          const target = path.join(dir, safeFilename(args.filename));
          await pipeline(stream, fs.createWriteStream(target, { flags: 'wx', mode: 0o600 }));
          return { content: [{ type: 'text', text: target }] };
        } catch (error) {
          stream?.destroy?.();
          if (dir) await fs.promises.rm(dir, { recursive: true, force: true });
          return errorResult(error);
        }
      },
    });
  }
  return tools;
}

function toolNames(custom, readOnly, requested = require('./lark_user_scopes.json').scopes.user) {
  const enabled = new Set(requested);
  const groups = readOnly ? baselineReads : { ...baselineReads, ...baselineWrites };
  return [
    ...Object.entries(groups).filter(([scope]) => enabled.has(scope)).flatMap(([, names]) => names),
    ...custom.map(tool => tool.name).filter(name => !customReadScopes[name] || enabled.has(customReadScopes[name])),
  ];
}

function registerAppTools(settings, requested) {
  const sdk = local('@larksuiteoapi/node-sdk');
  const { z } = local('zod');
  const { AllTools } = require(path.join(pkg, 'mcp-tool/tools'));
  const custom = buildAppTools({ sdk, z, downloadDir: settings.downloadDir });
  if (!settings.readOnly && requested.includes('drive:file:upload')) {
    custom.push(require('./lib/drive-upload.cjs').makeUploadTool(sdk, z));
  }
  const extra = releaseTools({ sdk, z, settings, requested, upstream: AllTools });
  // Replace the built-in search entry in place. Never register two handlers under one name.
  for (const tool of [...custom, ...extra]) {
    const index = AllTools.findIndex(t => t.name === tool.name);
    if (index === -1) AllTools.push(tool);
    else AllTools[index] = tool;
  }
  custom.push(...extra);
  return toolNames(custom, settings.readOnly, requested).filter(name => inGroups(name, settings.groups));
}

// In MCP mode stdout carries the protocol. The Lark SDK logs with console.log/info,
// so send console output to stderr. The MCP transport writes to stdout directly.
function keepStdoutForProtocol() {
  const toStderr = (...args) => console.error(...args);
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
  console.dir = (value, options) => process.stderr.write(util.inspect(value, options) + '\n');
}

const defaultService = 'Lark MCP for Codex and Claude';

async function storeSecret(app, value, service = defaultService) {
  if (!value || /\s/.test(value)) throw new Error('Enter the App Secret from the app’s Credentials & Basic Info page.');
  await local('keytar').setPassword(service, app, value);
}

async function main(mode = process.argv[2] || 'mcp', prepared) {
  if (mode === 'bot') return require('./lib/bot.cjs').main(process.argv.slice(3));
  if (['-h', '--help', 'help'].includes(mode) || process.argv[3] === '--help') {
    console.log(require('./lib/setup.cjs').help);
    return;
  }
  if (mode === '--version') {
    console.log(require('./package.json').version);
    return;
  }
  if (mode === 'setup') {
    return require('./lib/setup.cjs').setup({
      args: process.argv.slice(3), env: process.env, register: registerAppTools, store: storeSecret,
      login(app, profile) {
        process.env.LARK_APP_ID = app;
        return main('login', profile);
      },
    });
  }
  if (mode === 'features') {
    await require('./lib/feature-picker.cjs').features({ args: process.argv.slice(3), sdk: local('@larksuiteoapi/node-sdk'),
      store: storeSecret, secretFor: app => local('keytar').getPassword(defaultService, app) });
    // An abandoned Lark link can leave a poll timer behind.
    process.exit(0);
  }
  if (mode === 'check-scopes') {
    const file = process.argv[3] || process.env.LARK_SCOPE_FILE;
    if (!file) throw new Error('Provide the path to a Lark scope export.');
    const scopes = require('./permissions/profile.cjs').readProfile(path.resolve(file));
    const { parseFlag, parseGroups } = require('./lib/settings.cjs');
    const readOnly = parseFlag('LARK_READONLY', process.env.LARK_READONLY);
    const tools = registerAppTools({ readOnly, groups: parseGroups(process.env.LARK_TOOL_GROUPS) }, scopes);
    const bundled = new Set(['offline_access', ...require('./lark_user_scopes.json').scopes.user]);
    console.log(JSON.stringify({ user_scopes: scopes, read_only: readOnly, tool_count: tools.length,
      tools: tools.sort(), outside_bundled_profile: scopes.filter(s => !bundled.has(s)) }, null, 2));
    return;
  }
  // A private installation may have a local app ID and an existing Keychain service.
  // Never read a per-checkout file for these defaults, or store the secret in it.
  const defaultsPath = path.join(require('node:os').homedir(), '.local/share/lark-app-mcp');
  const config = path.join(defaultsPath, 'installation.json');
  const defaults = install === defaultsPath && !process.env.LARK_APP_ID && fs.existsSync(config)
    ? JSON.parse(fs.readFileSync(config, 'utf8')) : {};
  const settings = readSettings({ LARK_APP_ID: defaults.appId, ...process.env });
  const service = defaults.service || defaultService;
  if (mode === 'store') return storeSecret(settings.app, fs.readFileSync(0, 'utf8').trim(), service);
  if (!['mcp', 'login'].includes(mode)) throw new Error('Unknown launcher mode.');
  const secret = await local('keytar').getPassword(service, settings.app);
  if (!secret) throw new Error('Run setup and enter the App Secret to connect your internal app.');
  if (mode === 'mcp') keepStdoutForProtocol();
  // Upstream reads APP_SECRET once at import, and a custom profile imports it below.
  if (mode === 'login') process.env.APP_SECRET = secret;
  process.umask(0o077);
  process.chdir(install);
  delete process.env.USER_ACCESS_TOKEN;
  let requested;
  if (process.env.LARK_SCOPE_FILE) {
    const { readProfile, isolateProfile } = require('./permissions/profile.cjs');
    requested = prepared?.scopes || readProfile(process.env.LARK_SCOPE_FILE);
    const { AUTH_CONFIG } = require(path.join(pkg, 'auth/config'));
    isolateProfile(AUTH_CONFIG, settings.app, requested);
  } else {
    requested = ['offline_access', ...require('./lark_user_scopes.json').scopes.user];
  }
  const tools = prepared?.tools || registerAppTools(settings, requested);
  if (!tools.length) throw new Error('No supported tools for this profile. Run check-scopes before sign-in.');
  if (mode === 'mcp') return require('./lib/session.cjs').serveMcp(settings, secret, tools);
  process.argv = [process.execPath, path.join(pkg, 'cli.js'), mode, '-a', settings.app,
    '-d', settings.domain, '--host', 'localhost', '--port', String(settings.port),
    '--scope', requested.join(' ')];
  require(path.join(pkg, 'cli.js'));
}

module.exports = { registerAppTools, buildAppTools, toolNames, keepStdoutForProtocol, readTools, writeTools };

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
