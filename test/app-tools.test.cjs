'use strict';

// Runs the custom tools against a local HTTP server that stands in for Lark.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const sdk = require('@larksuiteoapi/node-sdk');
const { z } = require('zod');
const { buildAppTools, toolNames, writeTools } = require('../lark-app.cjs');

const quiet = { error() {}, warn() {}, info() {}, debug() {}, trace() {} };
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lark-downloads-'));
const requests = [];
let reply = () => ({ status: 200, body: { code: 0, data: {} } });
let server;
let client;
let tools;

test.before(async () => {
  server = http.createServer((req, res) => {
    requests.push({ url: new URL(req.url, 'http://x'), auth: req.headers.authorization });
    const { status, body, raw } = reply(req);
    res.writeHead(status, { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' });
    res.end(raw ?? JSON.stringify(body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  client = new sdk.Client({ appId: 'cli_test', appSecret: 'secret', domain: 'http://127.0.0.1:' + server.address().port, logger: quiet });
  tools = Object.fromEntries(buildAppTools({ sdk, z, downloadDir }).map(tool => [tool.name, tool]));
});
test.after(() => {
  server.close();
  fs.rmSync(downloadDir, { recursive: true, force: true });
});
test.beforeEach(() => { requests.length = 0; });

const call = (name, args) => tools[name].customHandler(client, { ...args, useUAT: true }, { userAccessToken: 'u-test' });
const textOf = result => JSON.parse(result.content[0].text);

test('history passes sort and time filters, sends the user token, drops useUAT', async () => {
  const args = { container_id: 'oc_1', container_id_type: 'chat', sort_type: 'ByCreateTimeDesc', start_time: '1700000000', page_size: 10 };
  assert.ok(z.object(tools['im.user.history'].schema).safeParse(args).success);
  assert.ok(!z.object(tools['im.user.history'].schema).safeParse({ ...args, sort_type: 'newest' }).success);
  const result = await call('im.user.history', args);
  assert.equal(result.isError, false);
  const [{ url, auth }] = requests;
  assert.equal(url.pathname, '/open-apis/im/v1/messages');
  assert.equal(url.searchParams.get('sort_type'), 'ByCreateTimeDesc');
  assert.equal(url.searchParams.get('start_time'), '1700000000');
  assert.equal(url.searchParams.has('useUAT'), false);
  assert.equal(auth, 'Bearer u-test');
});

test('message reads repeat message_ids for several IDs', async () => {
  const schema = z.object(tools['im.user.message'].schema);
  assert.ok(schema.safeParse({ message_ids: 'om_a' }).success);
  assert.ok(schema.safeParse({ message_ids: ['om_a', 'om_b'] }).success);
  assert.ok(!schema.safeParse({ message_ids: ['bad'] }).success);
  await call('im.user.message', { message_ids: ['om_a', 'om_b'] });
  assert.deepEqual(requests[0].url.searchParams.getAll('message_ids'), ['om_a', 'om_b']);
});

test('HTTP errors come back with the Lark code, so upstream can offer a new sign-in', async () => {
  reply = () => ({ status: 400, body: { code: 99991679, msg: 'Unauthorized scope' } });
  const result = await call('im.user.history', { container_id: 'oc_1', container_id_type: 'chat' });
  assert.equal(result.isError, true);
  assert.equal(textOf(result).code, 99991679);
});

test('downloads save into a new private folder', async () => {
  reply = () => ({ status: 200, raw: 'file body' });
  const result = await call('drive.v1.file.download', { token: 'boxabc', filename: '../report.pdf' });
  const saved = result.content[0].text;
  assert.equal(path.dirname(path.dirname(saved)), downloadDir);
  assert.equal(path.basename(saved), 'report.pdf');
  assert.equal(fs.readFileSync(saved, 'utf8'), 'file body');
  assert.equal(fs.statSync(saved).mode & 0o777, 0o600);
  assert.equal(requests[0].url.pathname, '/open-apis/drive/v1/files/boxabc/download');
});

test('a refused download returns the Lark error and leaves no folder', async () => {
  const before = fs.readdirSync(downloadDir).length;
  reply = () => ({ status: 403, body: { code: 1061004, msg: 'forbidden' } });
  const result = await call('drive.v1.exportTask.download', { token: 'boxexp' });
  assert.equal(result.isError, true);
  assert.equal(textOf(result).code, 1061004);
  assert.equal(fs.readdirSync(downloadDir).length, before);
});

test('folder creation requires the user scope and a writable profile', () => {
  const name = 'drive.v1.file.createFolder';
  const scopes = require('../lark_user_scopes.json').scopes;
  assert.ok(toolNames([], false, scopes.user).includes(name));
  assert.ok(!toolNames([], true, scopes.user).includes(name));
  assert.ok(!toolNames([], false, ['drive:file:upload']).includes(name));
  assert.ok(!scopes.tenant.includes('space:folder:create'));
});

test('read-only mode leaves out every write tool', () => {
  const custom = Object.values(tools);
  const all = toolNames(custom, false);
  const readOnly = toolNames(custom, true);
  for (const name of writeTools) {
    assert.ok(all.includes(name));
    assert.ok(!readOnly.includes(name));
  }
  assert.ok(readOnly.includes('im.user.history'));
  assert.ok(readOnly.includes('drive.v1.file.download'));
});

test('finished exports work through the MCP adapter that unwraps response.data',async()=>{
  const { Readable }=require('node:stream');
  const tool=tools['drive.v1.exportTask.download'];
  const body=Buffer.from('fixture export');
  let url;
  const result=await tool.customHandler({request:async req=>{url=req.url;return Readable.from([body]);}},
    {token:'export1',filename:'book.xlsx'},{userAccessToken:'test'});
  assert.equal(url,'/open-apis/drive/v1/export_tasks/file/export1/download');
  assert.deepEqual(fs.readFileSync(result.content[0].text),body);
});
