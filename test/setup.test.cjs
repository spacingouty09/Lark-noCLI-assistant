'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { setup } = require('../lib/setup.cjs');
const { version } = require('../package.json');

test('setup uses the system keyring and passes only selected settings to clients', async () => {
  const calls = [];
  const output = [];
  const file = path.resolve(__dirname, '../lark_user_scopes.json');
  const env = {
    LARK_DOMAIN: 'feishu', LARK_READONLY: '1', LARK_OAUTH_PORT: '18001',
    LARK_SCOPE_FILE: file, APP_SECRET: 'unrelated-value', USER_ACCESS_TOKEN: 'sensitive-value',
  };
  await setup({
    args: [], env, print: text => output.push(text),
    register(settings, scopes) {
      assert.equal(settings.readOnly, true);
      assert.ok(scopes.includes('search:docs:read'));
      return ['search'];
    },
    prompt(_label, hidden) { return hidden ? 'test-input' : 'cli_example'; },
    store(app, value) { calls.push(['store', app, value]); },
    login(app, profile) { calls.push(['login', app, profile.tools]); },
  });
  assert.deepEqual(calls, [['store', 'cli_example', 'test-input'], ['login', 'cli_example', ['search']]]);
  const text = output.join('\n');
  assert.doesNotMatch(text, /test-input|unrelated-value|sensitive-value/);
  assert.match(text, /localhost:18001\/callback/);
  const config = JSON.parse(text.slice(text.indexOf('{'))).mcpServers['lark-local'];
  assert.deepEqual(config.args, ['-y', 'lark-nocli-assistant@' + version, 'mcp']);
  assert.deepEqual(config.env, { LARK_APP_ID: 'cli_example', LARK_SCOPE_FILE: file,
    LARK_DOMAIN: 'https://open.feishu.cn', LARK_OAUTH_PORT: '18001', LARK_READONLY: '1' });
});

test('preview never prompts, stores a secret or logs in', async () => {
  await setup({ args: ['--dry-run'], env: {}, print() {}, register: () => ['search'],
    prompt: assert.fail, store: assert.fail, login: assert.fail });
});

test('setup rejects unknown arguments, untrusted origins and unsupported profiles before storing anything', async () => {
  const opts = { args: [], env: { LARK_APP_ID: 'cli_example' }, register: () => [], prompt: assert.fail };
  await assert.rejects(setup({ ...opts, args: ['--secret'] }), /Usage/);
  await assert.rejects(setup({ ...opts, env: { ...opts.env, LARK_DOMAIN: 'https://example.org' } }), /LARK_DOMAIN/);
  await assert.rejects(setup(opts), /No supported tools/);
});

test('setup refuses noninteractive secret input and keeps help offline', () => {
  const run = (...args) => spawnSync(process.execPath, [path.resolve(__dirname, '../lark-app.cjs'), 'setup', ...args],
    { input: 'test-input\n', env: { PATH: process.env.PATH }, encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /interactive terminal/);
  assert.doesNotMatch(result.stdout + result.stderr, /test-input/);
  assert.match(run('--help').stdout, /--dry-run/);
});
