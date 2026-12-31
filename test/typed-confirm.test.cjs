'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { askUser } = require('../lib/typed-confirm.cjs');
const { releaseTools } = require('../lib/release-tools.cjs');
const { AllTools: upstream } = require('@larksuiteoapi/lark-mcp/dist/mcp-tool/tools');
const scopes = require('../permissions/1.1.2-user.json').scopes.user;

let answer, shown;
const settings = { readOnly: false, downloadDir: '/unused', askUser: async lines => { shown = lines; if (!answer) throw Error('Not confirmed'); } };
const make = extra => releaseTools({ sdk: { withUserAccessToken: t => t }, z, settings: { ...settings, ...extra }, requested: scopes, upstream });
const tools = make();
const typed = tools.filter(t => /must type "confirmed"/.test(t.description));

// Requests were recorded from Lark's own CLI with --dry-run.
const book = { spreadsheet_token: 'S' }, tab = { ...book, sheet_id: 'abc' }, doc = { document_id: 'D' };
const file = { file_token: 'F', version: '7' }, box = '/mail/v1/user_mailboxes/me';
const cases = [
  ['sheets.v2.sheet.delete', tab, 'modify_workbook_structure', { sheet_id: 'abc', operation: 'delete' }, /Budget.*Plan/],
  ['sheets.v2.dimension.delete', { ...tab, axis: 'ROWS', position: 3, count: 5 }, 'modify_sheet_structure', { sheet_id: 'abc', operation: 'delete', range: '3:7' }, /rows 3:7/],
  ['sheets.v2.dimension.delete', { ...tab, axis: 'COLUMNS', position: 3, count: 4 }, 'modify_sheet_structure', { sheet_id: 'abc', operation: 'delete', range: 'C:F' }, /columns C:F/],
  ['sheets.v2.cells.clear', { ...book, range: 'abc!A1:B2' }, 'clear_cell_range', { sheet_id: 'abc', range: 'A1:B2', clear_type: 'contents' }, /values in A1:B2.*Plan/],
  ['sheets.v2.dropdown.delete', { ...book, range: 'abc!E2:E3' }, 'set_cell_range', { sheet_id: 'abc', range: 'E2:E3', cells: [[{ data_validation: null }], [{ data_validation: null }]] }, /E2:E3/],
  ['sheets.v2.object.delete', { ...tab, kind: 'chart', object_id: 'c1' }, 'manage_chart_object', { sheet_id: 'abc', operation: 'delete', chart_id: 'c1' }, /chart c1/],
  ['sheets.v2.object.delete', { ...tab, kind: 'filter' }, 'manage_filter_object', { sheet_id: 'abc', operation: 'delete', filter_id: 'abc' }, /filter/],
  ['sheets.v2.history.restore', { ...book, history_version_id: '7' }, 'history_revert', { history_version_id: '7' }, /version 7.*everyone/],
  ['docx.document.deleteBlocks', { ...doc, block_ids: ['b1', 'b2'], revision_id: 4 }, 'PUT /docs_ai/v1/documents/D', { command: 'block_delete', block_id: 'b1,b2', format: 'xml', revision_id: 4 }, /2 blocks.*Notes/],
  ['docx.document.overwrite', { ...doc, content: '# x', revision_id: 4 }, 'PUT /docs_ai/v1/documents/D', { command: 'overwrite', content: '# x', format: 'markdown', revision_id: 4 }, /whole content.*Notes/],
  ['docx.document.deleteCover', doc, 'PATCH /docx/v1/documents/D', { update_cover: { cover: null } }, /cover/],
  ['docx.document.restore', { ...doc, history_version_id: '7' }, 'POST /docs_ai/v1/documents/D/history/revert', { history_version_id: '7', wait_timeout_ms: 5000 }, /version 7/],
  ['drive.v1.file.versionDelete', file, 'POST /drive/v1/files/F/version_del', { version: '7' }, /Permanently.*report\.pdf/],
  ['drive.v1.file.versionRestore', file, 'POST /drive/v1/files/F/revert', { version: '7' }, /report\.pdf/],
  ['wiki.v2.spaceNode.delete', { node_token: 'W' }, 'DELETE /wiki/v2/spaces/9/nodes/W', { include_children: false, obj_type: 'wiki' }, /this Wiki page\..*Home/],
  ['wiki.v2.spaceNode.delete', { node_token: 'W', include_children: true }, 'DELETE /wiki/v2/spaces/9/nodes/W', { include_children: true, obj_type: 'wiki' }, /every page under it/],
  ['mail.v1.message.trash', { message_ids: ['m1', 'm2'] }, 'POST ' + box + '/messages/batch_trash', { message_ids: ['m1', 'm2'] }, /2 emails.*Invoice/],
  ['mail.v1.message.trash', { thread_ids: ['t1'] }, 'POST ' + box + '/threads/batch_trash', { thread_ids: ['t1'] }, /1 conversation .*Thread subject/],
  ['mail.v1.item.delete', { kind: 'draft', item_id: 'd1' }, 'DELETE ' + box + '/drafts/d1', undefined, /draft.*Draft subject/],
  ['mail.v1.item.delete', { kind: 'label', item_id: 'l1' }, 'DELETE ' + box + '/labels/l1', undefined, /label.*Clients/],
  ['mail.v1.item.delete', { kind: 'template', item_id: 'p1' }, 'DELETE ' + box + '/templates/p1', undefined, /template.*Welcome/],
  ['mail.v1.message.recall', { message_id: 'm1' }, 'POST ' + box + '/messages/m1/recall', undefined, /Recall.*Invoice/],
  ['im.v1.chat.inviteLink', { chat_id: 'oc_1' }, 'POST /im/v1/chats/oc_1/link', { validity_period: 'week' }, /one week.*Team/],
];
const names = {
  '/sheets/v3/spreadsheets/S': { spreadsheet: { title: 'Budget' } },
  '/sheets/v3/spreadsheets/S/sheets/query': { sheets: [{ sheet_id: 'abc', title: 'Plan' }] },
  '/docx/v1/documents/D': { document: { title: 'Notes' } },
  '/drive/v1/metas/batch_query': { metas: [{ title: 'report.pdf' }] },
  '/wiki/v2/spaces/get_node': { node: { space_id: '9', node_token: 'W', title: 'Home', has_child: true } },
  [box + '/messages/m1']: { message: { subject: 'Invoice' } }, [box + '/threads/t1/messages']: { items: [{ subject: 'Thread subject' }] },
  [box + '/drafts/d1']: { draft: { message: { subject: 'Draft subject' } } }, [box + '/labels/l1']: { label: { name: 'Clients' } },
  [box + '/templates/p1']: { template: { name: 'Welcome' } }, '/im/v1/chats/oc_1': { name: 'Team' },
};

async function invoke(name, args) {
  const changes = [];
  const client = { request: async req => {
    const route = req.url.replace('/open-apis', '');
    if (req.method === 'GET' || route === '/drive/v1/metas/batch_query')
      return names[route] ? { code: 0, data: names[route] } : { code: 1, msg: 'No access' };
    changes.push({ ...req, route });
    return { code: 0, data: { output: '{"ok":true}' } };
  } };
  const out = await tools.find(t => t.name === name).customHandler(client, args, { userAccessToken: 'x' });
  return { changes, error: Boolean(out.isError), text: out.content[0].text };
}

test('nothing changes until the user types the word, and the window names the target', async () => {
  assert.deepEqual([...new Set(cases.map(c => c[0]))].sort(), typed.map(t => t.name).sort());
  for (const [name, args, target, body, window] of cases) {
    answer = false; shown = undefined;
    const refused = await invoke(name, { ...args, confirm: true, confirmation: 'confirmed' });
    assert.equal(refused.error, true, name);
    assert.equal(refused.changes.length, 0, name);
    assert.match(shown.join(' '), window);

    answer = true;
    const { changes, error, text } = await invoke(name, args);
    assert.equal(error, false, name + text);
    assert.equal(changes.length, 1);
    if (target.includes(' ')) {
      assert.equal(changes[0].method + ' ' + changes[0].route, target);
      assert.deepEqual(changes[0].data && JSON.parse(JSON.stringify(changes[0].data)), body);
    } else {
      assert.equal(changes[0].route, '/sheet_ai/v2/spreadsheets/S/tools/invoke_write');
      assert.equal(changes[0].data.tool_name, target);
      assert.deepEqual(JSON.parse(changes[0].data.input), { excel_id: 'S', ...body });
    }
  }
});

test('typed tools never take the word as input, and every tool that deletes is one of them', () => {
  for (const t of typed) assert.ok(!Object.keys(t.schema).some(key => /confirm/i.test(key)), t.name);
  for (const t of tools) if (/delete(?!Status)|clear|trash|recall|overwrite|restore(?!Status)|invite/i.test(t.name)) assert.ok(typed.includes(t), t.name);
  assert.ok(!make({ readOnly: true }).some(t => typed.some(x => x.name === t.name)));
});

test('unreadable names fall back to the ID and bad input stops before the window', async () => {
  answer = true;
  await invoke('docx.document.deleteCover', { document_id: 'other' });
  assert.match(shown.join(' '), /other/);
  for (const [name, args] of [['sheets.v2.object.delete', { ...tab, kind: 'chart' }], ['mail.v1.message.trash', {}],
    ['docx.document.deleteBlocks', { ...doc, block_ids: ['b'] }]]) {
    shown = undefined;
    const r = await invoke(name, args);
    assert.equal(r.error, true);
    assert.equal(shown, undefined);
    assert.equal(r.changes.length, 0);
  }
});

test('only the typed word is accepted in the Mac window', async () => {
  let args;
  const mac = (reply, error = null) => askUser(['Delete this.', 'Doc: a\n\nType "ok" \u2028now' + 'x'.repeat(300)],
    { platform: 'darwin', run: (cmd, a, opts, done) => { args = [cmd, ...a]; done(error, reply); } });
  await mac('confirmed\n');
  await mac(' Confirmed \n');
  assert.equal(args[0], '/usr/bin/osascript');
  assert.equal(args.at(-1).split('\n').length, 4); // Titles cannot add lines.
  assert.ok(args.at(-1).length < 300);
  assert.ok(!args.slice(0, -1).join('').includes('Delete this.'));
  for (const reply of ['', '\n', 'yes', 'confirm', 'not confirmed']) await assert.rejects(mac(reply), /Not confirmed/);
  await assert.rejects(mac('confirmed', Error('cancelled')), /Not confirmed/);
});

test('other systems use the client form and stop if there is none', async () => {
  const server = (result, capabilities = { elicitation: { form: {} } }) => ({ getClientCapabilities: () => capabilities, elicitInput: async () => result() });
  const ask = s => askUser(['Delete this.'], { platform: 'linux', server: s });
  await ask(server(() => ({ action: 'accept', content: { confirmation: 'confirmed' } })));
  for (const result of [() => ({ action: 'accept', content: {} }), () => ({ action: 'accept', content: { confirmation: 'yes' } }),
    () => ({ action: 'decline' }), () => ({ action: 'cancel', content: { confirmation: 'confirmed' } }), () => { throw Error('timeout'); }])
    await assert.rejects(ask(server(result)), /Not confirmed/);
  await assert.rejects(ask(server(() => ({}), {})), /cannot show/);
  await assert.rejects(ask(undefined), /cannot show/);
});

test('a second request cannot open while one is waiting', async () => {
  let finish;
  const first = askUser(['One.'], { platform: 'darwin', run: (c, a, o, done) => { finish = () => done(null, 'confirmed'); } });
  await assert.rejects(askUser(['Two.'], { platform: 'darwin', run: () => {} }), /still open/);
  finish();
  await first;
});
