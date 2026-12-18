'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const sdk = require('@larksuiteoapi/node-sdk');
const { z } = require('zod');
const { makeUploadTool } = require('../lib/drive-upload.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-test-'));
const small = path.join(dir, '报告.pdf');
const large = path.join(dir, 'large.bin');
const block = 4 * 1024 * 1024;
const bytes = Buffer.from([0, 41, 255, 13, 10]);
const calls = [];
const tool = makeUploadTool(sdk, z);
let client, failAt;
const call = (args, token = 'user-test') => tool.customHandler(client, args, { userAccessToken: token });
const server = http.createServer(async (req, res) => {
  const action = req.url.split('/').pop();
  const data = { action, url: req.url, auth: req.headers.authorization };
  if (req.headers['content-type'].startsWith('multipart/form-data')) {
    const form = await new Response(req, { headers: req.headers }).formData();
    const { file, ...fields } = Object.fromEntries(form);
    data.fields = fields;
    data.bytes = Buffer.from(await file.arrayBuffer());
  } else {
    data.fields = await new Response(req).json();
  }
  calls.push(data);
  const answer = action === 'upload_prepare' ? { upload_id: 'up', block_size: block, block_num: 6 }
    : action === 'upload_part' ? undefined : { file_token: 'saved' };
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(action === failAt ? { code: 999, msg: 'private-details' } : { code: 0, data: answer }));
});

before(async () => {
  fs.writeFileSync(small, bytes);
  fs.writeFileSync(large, Buffer.concat([Buffer.alloc(5 * block, 9), bytes]));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  client = new sdk.Client({ appId: 'cli_test', appSecret: 'dummy',
    domain: 'http://127.0.0.1:' + server.address().port,
    logger: { error() {}, warn() {}, info() {}, debug() {}, trace() {} } });
});
beforeEach(() => { calls.length = 0; failAt = ''; });
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('uploads exact bytes and Unicode filename to My Space with user auth', async () => {
  const result = await call({ file_path: small });
  assert.deepEqual(JSON.parse(result.content[0].text), { file_token: 'saved', file_name: '报告.pdf', size: 5 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/open-apis/drive/v1/files/upload_all');
  assert.equal(calls[0].auth, 'Bearer user-test');
  assert.deepEqual(calls[0].fields, { parent_type: 'explorer', parent_node: '', file_name: '报告.pdf', size: '5' });
  assert.deepEqual(calls[0].bytes, bytes);
});

test('uses numbered parts and the specified destination and name for files over 20 MiB', async () => {
  const result = await call({ file_path: large, filename: 'new.bin', folder_token: 'folder123' });
  assert.equal(JSON.parse(result.content[0].text).file_token, 'saved');
  assert.deepEqual(calls.map(c => c.action), ['upload_prepare', ...Array(6).fill('upload_part'), 'upload_finish']);
  assert.ok(calls.every(c => c.auth === 'Bearer user-test'));
  assert.deepEqual(calls[0].fields, { parent_type: 'explorer', parent_node: 'folder123', file_name: 'new.bin', size: 5 * block + 5 });
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(calls[i + 1].fields, { upload_id: 'up', seq: String(i), size: String(i === 5 ? 5 : block) });
    assert.equal(calls[i + 1].bytes.length, i === 5 ? 5 : block);
  }
  assert.deepEqual(calls[6].bytes, bytes);
  assert.deepEqual(calls[7].fields, { upload_id: 'up', block_num: 6 });
});

test('does not finish or retry rejected parts and does not expose raw response data', async () => {
  failAt = 'upload_part';
  const result = await call({ file_path: large });
  assert.equal(result.isError, true);
  assert.doesNotMatch(JSON.stringify(result), /private-details|user-test/);
  assert.deepEqual(calls.map(c => c.action), ['upload_prepare', 'upload_part']);
});

test('rejects invalid input and missing user credentials before making requests', async () => {
  assert.equal((await call({ file_path: small }, '')).isError, true);
  for (const args of [{ file_path: dir }, { file_path: 'relative.pdf' },
    { file_path: small, filename: '../escape' }, { file_path: small, folder_token: '../folder' }]) {
    assert.equal((await call(args)).isError, true);
  }
  assert.equal(calls.length, 0);
});

test('media uploads require a destination except for import staging and use the media endpoint', async () => {
  const media = makeUploadTool(sdk, z, true);
  const upload = args => media.customHandler(client, { file_path: small, ...args }, { userAccessToken: 'user-test' });
  assert.ok((await upload({ parent_type: 'docx_image' })).isError);
  await upload({ parent_type: 'docx_file', parent_node: 'block123' });
  assert.equal(calls[0].url, '/open-apis/drive/v1/medias/upload_all');
  assert.equal(calls[0].fields.parent_node, 'block123');
  assert.deepEqual(calls[0].bytes, bytes);
  await upload({ parent_type: 'ccm_import_open', extra: '{"obj_type":"docx"}' });
  assert.equal(calls[1].fields.extra, '{"obj_type":"docx"}');
});
