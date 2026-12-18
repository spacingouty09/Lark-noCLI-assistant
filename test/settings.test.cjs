'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { readSettings, parseDomain, parsePort, parseDownloadDir, parseFlag } = require('../lib/settings.cjs');

test('defaults keep the original behaviour', () => {
  const settings = readSettings({ LARK_APP_ID: 'cli_abc123' });
  assert.equal(settings.app, 'cli_abc123');
  assert.equal(settings.domain, 'https://open.larksuite.com');
  assert.equal(settings.port, 16387);
  assert.match(settings.downloadDir, /Documents[\\/]Codex[\\/]Lark Downloads$/);
  assert.equal(settings.readOnly, false);
});

test('app ID must look like a Lark app ID', () => {
  for (const value of [undefined, '', 'abc', 'cli_', 'cli_a b', 'cli_a;rm']) {
    assert.throws(() => readSettings({ LARK_APP_ID: value }), /LARK_APP_ID/);
  }
});

test('domain accepts lark, feishu and https origins only', () => {
  assert.equal(parseDomain('feishu'), 'https://open.feishu.cn');
  assert.equal(parseDomain('LARK'), 'https://open.larksuite.com');
  assert.equal(parseDomain('https://open.feishu.cn/'), 'https://open.feishu.cn');
  for (const bad of ['http://open.feishu.cn', 'https://x.test/path', 'https://u:p@x.test', 'https://x.test/?a=1', 'nope']) {
    assert.throws(() => parseDomain(bad), /LARK_DOMAIN/, bad);
  }
});

test('port must be 1024-65535', () => {
  assert.equal(parsePort(''), 16387);
  assert.equal(parsePort('18000'), 18000);
  for (const bad of ['80', '65536', '18000x', '-1', '1e4']) assert.throws(() => parsePort(bad), /LARK_OAUTH_PORT/, bad);
});

test('download folder expands ~ and must be absolute', () => {
  assert.equal(parseDownloadDir('~/Downloads/Lark', '/home/me'), path.join('/home/me', 'Downloads/Lark'));
  assert.equal(parseDownloadDir('/tmp/lark/../x', '/home/me'), path.resolve('/tmp/x'));
  assert.throws(() => parseDownloadDir('Downloads', '/home/me'), /absolute/);
});

test('read-only flag accepts common on/off words', () => {
  for (const on of ['1', 'true', 'YES', 'on']) assert.equal(parseFlag('LARK_READONLY', on), true);
  for (const off of [undefined, '', '0', 'false', 'no', 'off']) assert.equal(parseFlag('LARK_READONLY', off), false);
  assert.throws(() => parseFlag('LARK_READONLY', 'maybe'), /LARK_READONLY/);
});
