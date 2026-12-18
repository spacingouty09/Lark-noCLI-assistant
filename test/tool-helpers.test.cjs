'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { safeFilename, repeatParams, errorResult } = require('../lib/tool-helpers.cjs');

test('safeFilename keeps one plain file name', () => {
  assert.equal(safeFilename(undefined), 'download');
  assert.equal(safeFilename('report.pdf'), 'report.pdf');
  assert.equal(safeFilename('../../etc/passwd'), 'passwd');
  assert.equal(safeFilename('..\\..\\boot.ini'), 'boot.ini');
  assert.equal(safeFilename('..'), 'download');
  assert.equal(safeFilename('.hidden'), '_hidden');
  assert.equal(safeFilename('a:b<c>d|e?f*g"h\x00i'), 'a_b_c_d_e_f_g_h_i');
  assert.equal(safeFilename('notes. '), 'notes');
  assert.equal(safeFilename('CON.txt'), '_CON.txt');
});

test('safeFilename keeps long names under 200 bytes with the extension', () => {
  const name = safeFilename('文'.repeat(150) + '.xlsx');
  assert.ok(Buffer.byteLength(name) <= 200);
  assert.ok(name.endsWith('.xlsx'));
});

test('repeatParams repeats arrays and skips empty values', () => {
  assert.equal(repeatParams({ message_ids: ['om_a', 'om_b'], page_size: 5, page_token: undefined }),
    'message_ids=om_a&message_ids=om_b&page_size=5');
});

const textOf = result => JSON.parse(result.content[0].text);

test('errorResult keeps the Lark code from a JSON error body', async () => {
  const result = await errorResult({ message: 'Request failed with status code 400', response: { status: 400, data: { code: 99991679, msg: 'scope' } } });
  assert.equal(result.isError, true);
  assert.deepEqual(textOf(result), { code: 99991679, msg: 'scope' });
});

test('errorResult reads a streamed error body (downloads)', async () => {
  const data = Readable.from([Buffer.from('{"code":1061004,'), Buffer.from('"msg":"forbidden"}')]);
  const result = await errorResult({ message: 'x', response: { status: 403, data } });
  assert.deepEqual(textOf(result), { code: 1061004, msg: 'forbidden' });
});

test('errorResult falls back to the message and HTTP status', async () => {
  assert.deepEqual(textOf(await errorResult(new Error('connect ECONNREFUSED'))), { msg: 'connect ECONNREFUSED' });
  assert.deepEqual(textOf(await errorResult({ message: 'Bad Gateway', response: { status: 502, data: '' } })),
    { msg: 'Bad Gateway', http_status: 502 });
  assert.deepEqual(textOf(await errorResult({ message: 'x', response: { status: 500, data: '<html>oops</html>' } })),
    { msg: '<html>oops</html>' });
});
