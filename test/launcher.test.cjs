'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const launcher = path.join(__dirname, '../lark-app.cjs');
const run = (args, env, script) => spawnSync(process.execPath, script ? ['-e', script] : [launcher, ...args], {
  encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
});

test('MCP mode keeps SDK logs off stdout', () => {
  const script = `
    const { keepStdoutForProtocol } = require(${JSON.stringify(launcher)});
    keepStdoutForProtocol();
    const sdk = require('@larksuiteoapi/node-sdk');
    console.log('log line'); console.info('info line'); console.dir({ a: 1 });
    new sdk.Client({ appId: 'cli_test', appSecret: 'x', domain: 'http://127.0.0.1:9' })
      .request({ method: 'GET', url: '/x' }).catch(() => process.stdout.write('{"jsonrpc":"2.0"}'));`;
  const result = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 20000, cwd: path.dirname(launcher) });
  assert.equal(result.stdout, '{"jsonrpc":"2.0"}');
  assert.match(result.stderr, /log line/);
  assert.match(result.stderr, /info line/);
});

test('bad settings stop the launcher before it reads the Keychain', () => {
  const missing = run([], {});
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /LARK_APP_ID/);
  const domain = run([], { LARK_APP_ID: 'cli_test1', LARK_DOMAIN: 'http://example.test' });
  assert.equal(domain.status, 1);
  assert.match(domain.stderr, /LARK_DOMAIN/);
  const port = run([], { LARK_APP_ID: 'cli_test1', LARK_OAUTH_PORT: '80' });
  assert.match(port.stderr, /LARK_OAUTH_PORT/);
});
