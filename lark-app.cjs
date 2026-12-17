'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pipeline } = require('node:stream/promises');
const install = __dirname;
const local = createRequire(path.join(install, 'package.json'));
const pkg = path.join(install, 'node_modules/@larksuiteoapi/lark-mcp/dist');
const app = process.env.LARK_APP_ID;
const service = 'Lark MCP for Codex and Claude';
const tools = [
  'docx.builtin.search', 'drive.v1.file.list', 'docx.v1.document.get',
  'docx.v1.document.rawContent', 'docx.v1.document.create', 'docx.v1.documentBlock.list',
  'docx.v1.documentBlock.patch', 'docx.v1.documentBlockChildren.create',
  'wiki.v2.space.list', 'wiki.v2.space.getNode', 'wiki.v2.spaceNode.list',
  'wiki.v2.spaceNode.create', 'im.v1.chat.list', 'im.v1.chat.get', 'im.user.history',
  'im.user.message', 'search.v2.message.create', 'drive.v1.exportTask.create',
  'drive.v1.exportTask.get',
];
function registerAppTools(requested) {
  const sdk = local('@larksuiteoapi/node-sdk');
  const { z } = local('zod');
  const { AllTools } = require(path.join(pkg, 'mcp-tool/tools'));
  if (requested.includes('drive:file:upload') && !/^(1|true|yes|on)$/i.test(process.env.LARK_READONLY || '')) {
    const upload = require('./lib/drive-upload.cjs').makeUploadTool(sdk, z);
    AllTools.push(upload);
    tools.push(upload.name);
  }
  const reads = [
    { name: 'im.user.history', description: 'Read a page of visible messages in a chat or thread.',
      schema: { container_id: z.string().min(1), container_id_type: z.enum(['chat', 'thread']),
        page_size: z.number().int().min(1).max(50).optional(), page_token: z.string().optional() },
      url: '/open-apis/im/v1/messages' },
    { name: 'im.user.message', description: 'Read a visible message by its message ID.',
      schema: { message_ids: z.string().regex(/^om_[A-Za-z0-9_-]+$/) },
      url: '/open-apis/im/v1/messages/mget' },
  ];
  for (const { name, description, schema, url } of reads) {
    AllTools.push({
      name, project: 'im', accessTokens: ['user'], description, schema,
      customHandler: async (client, params, { userAccessToken }) => {
        const response = await client.request({ method: 'GET', url, params }, sdk.withUserAccessToken(userAccessToken));
        return { isError: Boolean(response.code), content: [{ type: 'text', text: JSON.stringify(response) }] };
      },
    });
  }
  for (const kind of ['file', 'exportTask']) {
    const name = 'drive.v1.' + kind + '.download';
    tools.push(name);
    AllTools.push({
      name, project: 'drive', accessTokens: ['user'],
      description: 'Download a Lark ' + kind + ' to a new private directory on this Mac.',
      schema: { token: z.string().regex(/^[A-Za-z0-9_-]+$/), filename: z.string().min(1).max(150).optional() },
      customHandler: async (client, args, { userAccessToken }) => {
        const response = await client.drive.v1[kind].download({ path: { file_token: args.token } }, sdk.withUserAccessToken(userAccessToken));
        const base = path.join(os.homedir(), 'Documents/Codex/Lark Downloads');
        await fs.promises.mkdir(base, { recursive: true, mode: 0o700 });
        const dir = await fs.promises.mkdtemp(path.join(base, 'file-'));
        const leaf = path.basename(args.filename || 'download').replace(/^\.+|[\x00-\x1f:]/g, '_') || 'download';
        const target = path.join(dir, leaf);
        try {
          await pipeline(response.getReadableStream(), fs.createWriteStream(target, { flags: 'wx', mode: 0o600 }));
        } catch (error) {
          await fs.promises.rm(dir, { recursive: true, force: true });
          throw error;
        }
        return { content: [{ type: 'text', text: target }] };
      }
    });
  }
}

async function main() {
  const mode = process.argv[2] || 'mcp';
  if (!app || !/^cli_[a-zA-Z0-9]+$/.test(app)) throw new Error('Set LARK_APP_ID to your internal Lark app ID.');
  const keytar = local('keytar');
  if (mode === 'store') {
    const value = fs.readFileSync(0, 'utf8').trim();
    if (!value || /\s/.test(value)) throw new Error('Enter the App Secret from the app’s Credentials & Basic Info page.');
    await keytar.setPassword(service, app, value);
    return;
  }
  if (!['mcp', 'login'].includes(mode)) throw new Error('Unknown launcher mode.');
  const secret = await keytar.getPassword(service, app);
  if (!secret) throw new Error('Open Connect Lark.command once to connect your internal app.');
  process.umask(0o077);
  process.chdir(install);
  process.env.APP_SECRET = secret;
  delete process.env.USER_ACCESS_TOKEN;
  let requested;
  if (process.env.LARK_SCOPE_FILE) {
    const { readProfile, isolateProfile } = require('./permissions/profile.cjs');
    requested = readProfile(process.env.LARK_SCOPE_FILE);
    const { AUTH_CONFIG } = require(path.join(pkg, 'auth/config'));
    isolateProfile(AUTH_CONFIG, app, requested);
  } else {
    requested = ['offline_access', ...require('./lark_user_scopes.json').scopes.user];
  }
  registerAppTools(requested);
  process.argv = [process.execPath, path.join(pkg, 'cli.js'), mode, '-a', app,
    '-d', 'https://open.larksuite.com', '--host', 'localhost', '--port', '16387',
    '--scope', requested.join(' ')];
  if (mode === 'mcp') process.argv.push('--oauth', '--token-mode', 'user_access_token', '-l', 'en', '-t', tools.join(','));
  require(path.join(pkg, 'cli.js'));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
