'use strict';

const readline = require('node:readline');
const { Writable } = require('node:stream');
const { readSettings, DOMAINS } = require('./settings.cjs');
const { name, version } = require('../package.json');

const help = [
  name + ' ' + version,
  '  setup [--dry-run]  Save the App Secret in the OS keyring and sign in.',
  '                     Preview tools and client settings with --dry-run.',
  '  features           Choose features in a Lark chat card and request them.',
  '  check-scopes FILE  Preview an exported scope file without signing in.',
  '  login              Sign in again using LARK_APP_ID and the saved secret.',
  '  bot --help         Private Lark bot for Codex on macOS.',
  '  mcp                Start the stdio server (default).',
  'Use LARK_SCOPE_FILE for an absolute path to a custom scope export.',
  'Set LARK_DOMAIN=feishu for Feishu. Never pass the App Secret as an argument.',
].join('\n');

function ask(label, hidden = false) {
  const input = process.stdin;
  if (!input.isTTY || !process.stderr.isTTY) throw new Error('Run setup in an interactive terminal or use setup --dry-run.');
  const output = hidden ? new Writable({ write(_data, _encoding, done) { done(); } }) : process.stderr;
  process.stderr.write(label);
  const rl = readline.createInterface({ input, output, terminal: true, historySize: 0 });
  return new Promise((resolve, reject) => {
    rl.once('SIGINT', () => rl.close());
    rl.once('close', () => {
      if (hidden) process.stderr.write('\n');
      reject(new Error('Setup cancelled.'));
    });
    rl.question('', value => {
      resolve(value.trim());
      rl.close();
    });
  });
}

function clientConfig(settings, env) {
  const variables = { LARK_APP_ID: settings.app };
  if (env.LARK_SCOPE_FILE) variables.LARK_SCOPE_FILE = env.LARK_SCOPE_FILE;
  if (env.LARK_DOMAIN) variables.LARK_DOMAIN = settings.domain;
  if (env.LARK_OAUTH_PORT) variables.LARK_OAUTH_PORT = String(settings.port);
  if (env.LARK_DOWNLOAD_DIR) variables.LARK_DOWNLOAD_DIR = settings.downloadDir;
  if (settings.readOnly) variables.LARK_READONLY = '1';
  if (settings.groups?.length) variables.LARK_TOOL_GROUPS = settings.groups.join(',');
  const args = ['-y', name + '@' + version, 'mcp'];
  return [
    'Codex (~/.codex/config.toml)',
    '[mcp_servers.lark-nocli]',
    'command = "npx"',
    'args = ' + JSON.stringify(args),
    '[mcp_servers.lark-nocli.env]',
    ...Object.entries(variables).map(([key, value]) => key + ' = ' + JSON.stringify(value)),
    '',
    'Claude (merge into your MCP configuration)',
    JSON.stringify({ mcpServers: { 'lark-nocli': { command: 'npx', args, env: variables } } }, null, 2),
  ].join('\n');
}

async function setup({ args, env, register, store, login, prompt = ask, print = console.log }) {
  const preview = args.length === 1 && args[0] === '--dry-run';
  if (args.length && !preview) throw new Error('Usage: lark-nocli-assistant setup [--dry-run]');
  const app = env.LARK_APP_ID || (preview ? 'cli_YOURAPPID' : await prompt('Lark App ID: '));
  const settings = readSettings({ ...env, LARK_APP_ID: app });
  if (!Object.values(DOMAINS).includes(settings.domain)) throw new Error('For setup, use LARK_DOMAIN=lark or feishu.');
  const scopes = env.LARK_SCOPE_FILE
    ? require('../permissions/profile.cjs').readProfile(env.LARK_SCOPE_FILE)
    : ['offline_access', ...require('../lark_user_scopes.json').scopes.user];
  const tools = register(settings, scopes);
  if (!tools.length) throw new Error('No supported tools for this profile. Run check-scopes before sign-in.');
  print('Using ' + settings.domain + ' with ' + scopes.length + ' requested scopes and ' + tools.length + ' tools.');
  print('Register http://localhost:' + settings.port + '/callback in your internal app before sign-in.');
  if (!preview) {
    const secret = await prompt('App Secret (hidden, Enter to use saved secret): ', true);
    if (secret) await store(settings.app, secret);
  }
  print(clientConfig(settings, env));
  if (preview) return;
  await login(settings.app, { scopes, tools });
}

module.exports = { setup, help, clientConfig };
