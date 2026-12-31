'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { z } = require('zod');
const { releaseTools } = require('../lib/release-tools.cjs');
const scopes = require('../permissions/1.1.2-user.json').scopes.user;

const { AllTools: upstream } = require('@larksuiteoapi/lark-mcp/dist/mcp-tool/tools');
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lark-tools-'));
test.after(() => fs.rmSync(downloadDir, { recursive: true, force: true }));
const sdk = { withUserAccessToken: token => ({ token }) };
const tools = releaseTools({ sdk, z, settings: { readOnly: false, downloadDir }, requested: scopes, upstream });
const confirm = true;

async function call(name, args, ...responses) {
  const calls = [];
  const client = { request: async (req, opts) => {
    assert.equal(opts.token, 'example');
    assert.equal(req.maxRedirects, 0);
    calls.push(req);
    const next = responses.shift() ?? {};
    return next instanceof Readable ? next : { code: 0, data: next };
  } };
  const tool = tools.find(t => t.name === name);
  assert.ok(tool, name);
  const out = await tool.customHandler(client, args, { userAccessToken: 'example' });
  return { calls, error: !!out.isError, data: JSON.parse(out.content[0].text) };
}
const clean = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// Expected requests were recorded from Lark's own CLI with --dry-run.
async function sheet(name, args, endpoint, tool, input) {
  const r = await call(name, { spreadsheet_token: 'shtX', ...args }, { output: '{"ok":true}' });
  assert.equal(r.error, false, JSON.stringify(r.data));
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].url, '/open-apis/sheet_ai/v2/spreadsheets/shtX/tools/' + endpoint);
  assert.equal(r.calls[0].data.tool_name, tool);
  assert.deepEqual(JSON.parse(r.calls[0].data.input), { excel_id: 'shtX', ...input });
}
async function rejected(name, args, pattern) {
  const r = await call(name, args);
  assert.equal(r.error, true, name);
  assert.match(JSON.stringify(r.data), pattern);
  assert.equal(r.calls.length, 0);
}
const tab = { sheet_id: 'abc' };

test('sheet readers use the read endpoint with Lark\'s field names', async () => {
  const read = (...a) => sheet(a[0], a[1], 'invoke_read', a[2], a[3]);
  await read('sheets.v2.sheet.layout', tab, 'get_sheet_structure', tab);
  await read('sheets.v2.cells.find', { ...tab, text: 'x', in: 'A1:B2', match_case: true, regex: true, limit: 9 }, 'search_data',
    { ...tab, search_term: 'x', range: 'A1:B2', max_matches: 9, options: { match_case: true, use_regex: true } });
  await read('sheets.v2.csv.get', { range: 'abc!A1:B2' }, 'get_range_as_csv', { ...tab, range: 'A1:B2', max_chars: 60000, max_rows: 5000 });
  for (const [kind, tool, key] of [['chart', 'get_chart_objects', 'chart_id'], ['filter_view', 'get_filter_view_objects', 'view_id'],
    ['pivot_table', 'get_pivot_table_objects', 'pivot_table_id'], ['sparkline', 'get_sparkline_objects', 'group_id']])
    await read('sheets.v2.object.list', { ...tab, kind, object_id: 'o1' }, tool, { ...tab, [key]: 'o1' });
  await read('sheets.v2.formula.check', { sheet_ids: ['abc'] }, 'verify_formula', { sheet_ids: ['abc'] });
  await read('sheets.v2.history.list', {}, 'history_list', {});
  await read('sheets.v2.history.changes', { start_revision: 1, end_revision: 5 }, 'get_changeset', { start_revision: 1, end_revision: 5 });
  await rejected('sheets.v2.history.changes', { spreadsheet_token: 'shtX', start_revision: 1, end_revision: 30 }, /at most 20/);
  await read('sheets.v2.cells.inspect', { range: 'abc!A1:B2', formulas: false, conditional_formats: true }, 'get_cell_ranges',
    { ...tab, ranges: ['A1:B2'], include_styles: true, max_chars: 60000, cell_limit: 10000, include_conditional_format_style: true });
});

test('sheet writers match the recorded requests', async () => {
  const write = (...a) => sheet(a[0], { ...a[1], confirm }, 'invoke_write', a[2], { ...tab, ...a[3] });
  await write('sheets.v2.cells.replace', { ...tab, text: 'x', replacement: 'y', in: 'A1:B2' }, 'replace_data', { range: 'A1:B2', search_term: 'x', replace_term: 'y' });
  await write('sheets.v2.csv.write', { start: 'abc!A1', csv: 'a,b' }, 'set_range_from_csv', { start_cell: 'A1', csv: 'a,b', allow_overwrite: false });
  await write('sheets.v2.cells.merge', { range: 'abc!A1:B2', action: 'rows' }, 'merge_cells', { operation: 'merge', merge_type: 'rows', range: 'A1:B2' });
  await write('sheets.v2.cells.merge', { range: 'abc!A1:B2', action: 'unmerge' }, 'merge_cells', { operation: 'unmerge', range: 'A1:B2' });
  const rows = { ...tab, axis: 'ROWS', position: 2, count: 3 }, cols = { ...tab, axis: 'COLUMNS', position: 26, count: 2 };
  await write('sheets.v2.dimension.update', { ...rows, action: 'show' }, 'modify_sheet_structure', { operation: 'unhide', range: '2:4' });
  await write('sheets.v2.dimension.update', { ...rows, action: 'group' }, 'modify_sheet_structure', { operation: 'group', range: '2:4', group_state: 'expand' });
  await write('sheets.v2.dimension.update', { ...cols, action: 'resize', size: 90 }, 'resize_range', { range: 'Z:AA', resize_width: { type: 'pixel', value: 90 } });
  await write('sheets.v2.dimension.update', { ...rows, action: 'resize', size: 'auto' }, 'resize_range', { range: '2:4', resize_height: { type: 'auto' } });
  await write('sheets.v2.sheet.freeze', { ...tab, rows: 1, columns: 2 }, 'modify_sheet_structure', { operation: 'freeze', freeze_rows: 1, freeze_columns: 2 });
  await write('sheets.v2.sheet.appearance', { ...tab, tab_color: '#ff0000' }, 'modify_workbook_structure', { operation: 'set_tab_color', tab_color: '#ff0000' });
  await write('sheets.v2.sheet.appearance', { ...tab, gridlines: false }, 'modify_workbook_structure', { operation: 'hide_gridline' });
  await write('sheets.v2.range.copy', { range: 'abc!A1:B2', destination: 'zz!D1', paste: 'values' }, 'transform_range',
    { operation: 'copy', range: 'A1:B2', destination_range: 'D1', destination_sheet_id: 'zz', paste_type: 'value_only' });
  await write('sheets.v2.range.copy', { range: 'abc!A1:B2', destination: 'abc!D1', action: 'move' }, 'transform_range',
    { operation: 'move', range: 'A1:B2', destination_range: 'D1' });
  await write('sheets.v2.range.fill', { range: 'abc!A1:A2', destination: 'A3:A9' }, 'transform_range',
    { operation: 'fill', range: 'A1:A2', destination_range: 'A3:A9', fill_type: 'fillSeries' });
  await write('sheets.v2.range.sort', { range: 'abc!A1:B9', by: [{ column: 'B', ascending: false }], has_header: true }, 'transform_range',
    { operation: 'sort', range: 'A1:B9', has_header: true, sort_conditions: [{ column: 'B', ascending: false }] });
  await write('sheets.v2.cells.note', { range: 'abc!A1', note: 'hey' }, 'set_cell_range', { range: 'A1', cells: [[{ note: 'hey' }]] });
  await write('sheets.v2.cells.image', { range: 'abc!A1', image_token: 'tk', width: 5, height: 6 }, 'set_cell_range',
    { range: 'A1', cells: [[{ rich_text: [{ type: 'embed-image', text: '', image_token: 'tk', image_width: 5, image_height: 6 }] }]] });
  await write('sheets.v2.chart.create', { ...tab, chart_type: 'column', data_range: "'S'!A1:C5", title: 'Hi', anchor: 'E2', width: 500, height: 300 },
    'manage_chart_object', { operation: 'create', basic_chart: { chart_type: 'column', data_range: "'S'!A1:C5", title: 'Hi',
      position: { col: 'E', row: 1 }, size: { width: 500, height: 300 } } });
  await write('sheets.v2.styles.batchUpdate', { styles: [{ ranges: ['abc!A1:A1'], font_size: 12, number_format: '0.00', horizontal: 'center',
    wrap: 'auto-wrap', borders: { top: { style: 'solid' } } }] }, 'set_cell_range', { range: 'A1:A1', cells: [[{
    cell_styles: { font_size: 12, number_format: '0.00', horizontal_alignment: 'center', word_wrap: 'auto-wrap' },
    border_styles: { top: { style: 'solid', weight: 'thin', color: '#000000' } } }]] });

  const move = await call('sheets.v2.dimension.move', { spreadsheet_token: 'shtX', ...rows, before: 8, confirm });
  assert.equal(move.calls[0].url, '/open-apis/sheets/v3/spreadsheets/shtX/sheets/abc/move_dimension');
  assert.deepEqual(move.calls[0].data, { source: { major_dimension: 'ROWS', start_index: 1, end_index: 3 }, destination_index: 7 });
  const book = { spreadsheet_token: 'shtX', confirm };
  await rejected('sheets.v2.dimension.move', { ...book, ...rows, before: 5 }, /not move/);
  await rejected('sheets.v2.dimension.update', { ...book, ...rows, action: 'hide', size: 9 }, /resize only/);
  await rejected('sheets.v2.dimension.update', { ...book, ...cols, action: 'resize', size: 'auto' }, /cannot size columns/);
  await rejected('sheets.v2.sheet.appearance', { ...book, ...tab }, /either/);
});

test('sheet objects are created and updated with the right ID, never deleted', async () => {
  const save = (args, tool, input) => sheet('sheets.v2.object.save', { ...args, confirm }, 'invoke_write', tool, input);
  const properties = { range: 'A1:F9', rules: [] };
  await save({ ...tab, kind: 'filter', operation: 'update', properties }, 'manage_filter_object', { ...tab, filter_id: 'abc', operation: 'update', properties });
  await save({ ...tab, kind: 'filter_view', operation: 'update', object_id: 'v1', properties }, 'manage_filter_view_object',
    { ...tab, view_id: 'v1', operation: 'update', properties });
  await save({ kind: 'pivot_table', operation: 'create', properties: { source: "'S'!A1:D9" } }, 'manage_pivot_table_object',
    { operation: 'create', properties: { source: "'S'!A1:D9" } });
  await save({ ...tab, kind: 'conditional_format', operation: 'update', object_id: 'r', properties: { ranges: ['A1:A9'] } },
    'manage_conditional_format_object', { ...tab, conditional_format_id: 'r', operation: 'update', properties: { ranges: ['A1:A9'] } });
  const base = { spreadsheet_token: 'shtX', ...tab, kind: 'chart', properties: { a: 1 }, confirm };
  await rejected('sheets.v2.object.save', { ...base, operation: 'delete', object_id: 'c' }, /operation/);
  await rejected('sheets.v2.object.save', { ...base, operation: 'update' }, /object_id/);
  await rejected('sheets.v2.object.save', { ...base, sheet_id: undefined, operation: 'create' }, /sheet_id/);
  await rejected('sheets.v2.object.save', { ...base, kind: 'sparkline', object_id: 'g', operation: 'update', properties: { sparklines: [{}] } }, /sparkline_id/);
});

async function api(name, args, method, url, { data, params } = {}, ...responses) {
  const r = await call(name, args, ...responses);
  assert.equal(r.error, false, JSON.stringify(r.data));
  const last = r.calls.at(-1);
  assert.equal(last.method + ' ' + last.url, method + ' /open-apis' + url);
  if (data) assert.deepEqual(clean(last.data), data);
  if (params) assert.deepEqual(clean(last.params), params);
  return r;
}

test('Doc tools read in parts, edit in place and guard block replacement', async () => {
  const doc = { document_id: 'D' }, url = '/docs_ai/v1/documents/D';
  await api('docx.document.read', { ...doc, mode: 'keyword', keyword: 'foo', context: 1 }, 'POST', url + '/fetch', { data: { format: 'markdown',
    export_option: { export_block_id: false, export_style_attrs: false }, read_option: { read_mode: 'keyword', keyword: 'foo', context_before: '1', context_after: '1' } } });
  await rejected('docx.document.read', { ...doc, mode: 'section' }, /block_id/);
  await api('docx.document.history', doc, 'GET', url + '/histories', { params: { page_size: 20 } });
  await api('docx.document.createFilled', { title: 'A & B', content: '# x', confirm }, 'POST', '/docs_ai/v1/documents',
    { data: { format: 'markdown', content: '<title>A &amp; B</title>\n# x' } });
  const edit = (args, data) => api('docx.document.edit', { ...doc, ...args, confirm }, 'PUT', url, { data: { format: 'markdown', revision_id: -1, ...data } });
  await edit({ action: 'replace_text', find: 'a', content: 'b' }, { command: 'str_replace', pattern: 'a', content: 'b' });
  await edit({ action: 'insert', content: 'x' }, { command: 'block_insert_after', block_id: '-1', content: 'x' });
  await edit({ action: 'move_blocks', block_id: 'b', source_block_ids: ['c', 'd'] }, { command: 'block_move_after', block_id: 'b', src_block_ids: 'c,d' });
  await edit({ action: 'replace_block', block_id: 'b', content: 'x', revision_id: 5 }, { command: 'block_replace', block_id: 'b', content: 'x', revision_id: 5 });
  await rejected('docx.document.edit', { ...doc, action: 'replace_block', block_id: 'b', content: 'x', confirm }, /revision_id/);
  await rejected('docx.document.edit', { ...doc, action: 'replace_text', find: 'a', content: '', confirm }, /content/);
  assert.equal((await call('docx.document.edit', { ...doc, action: 'insert', content: 'x', confirm }, { result: 'failed' })).error, true);
  await api('docx.document.setCover', { ...doc, image_token: 't', confirm }, 'PATCH', '/docx/v1/documents/D', { data: { update_cover: { cover: { token: 't' } } } });
});

test('Drive, Wiki and board tools match the recorded requests', async () => {
  const file = { file_token: 'F' };
  await api('drive.v1.file.rename', { ...file, file_type: 'docx', title: 'n', confirm }, 'PATCH', '/drive/v1/files/F', { data: { new_title: 'n' }, params: { type: 'docx' } });
  await api('drive.v1.file.statistics', { ...file, file_type: 'docx' }, 'GET', '/drive/v1/files/F/statistics', { params: { file_type: 'docx' } });
  await api('drive.v1.file.versions', { ...file, cursor: '99' }, 'GET', '/drive/v1/files/F/history', { params: { only_tag: true, page_size: 20, last_edit_time: '99' } });
  await api('drive.v1.file.preview', { ...file, version: '3' }, 'POST', '/drive/v1/medias/F/preview_result', { data: { version: '3' } });
  await api('drive.v1.fileComment.createAnchored', { ...file, file_type: 'sheet', block_id: 'abc', cell: 'B3', text: 'hi', confirm }, 'POST',
    '/drive/v1/files/F/new_comments', { data: { file_type: 'sheet', anchor: { block_id: 'abc', sheet_col: 1, sheet_row: 2 }, reply_elements: [{ type: 'text', text: 'hi' }] } });
  await rejected('drive.v1.fileComment.createAnchored', { ...file, file_type: 'docx', block_id: 'b', cell: 'B3', text: 'hi', confirm }, /Sheet only/);
  await api('drive.v1.fileCommentReply.react', { ...file, file_type: 'docx', reply_id: 'r', emoji: 'DONE', confirm }, 'POST',
    '/drive/v2/files/F/comments/reaction', { data: { action: 'add', reply_id: 'r', reaction_type: 'DONE' }, params: { file_type: 'docx' } });
  await api('wiki.v2.space.get', { space_id: '1' }, 'GET', '/wiki/v2/spaces/1');
  await api('board.v1.whiteboard.exportSvg', { whiteboard_id: 'W' }, 'POST', '/board/v1/whiteboards/W/export', { data: { export_type: 'svg' } });
  const svg = await call('board.v1.whiteboardNode.createDiagram', { whiteboard_id: 'W', format: 'svg', code: '<svg/>' });
  assert.equal(svg.calls[0].data.syntax_type, 3);
  assert.equal(svg.calls[0].data.overwrite, false);
});

test('downloads are saved in a private folder and Lark errors are not saved as files', async () => {
  for (const [name, args, url] of [
    ['drive.v1.file.versionDownload', { file_token: 'F', version: '7' }, '/drive/v1/files/F/download'],
    ['drive.v1.file.preview', { file_token: 'F', type_code: '1' }, '/drive/v1/medias/F/preview_download'],
    ['im.v1.message.download', { message_id: 'om_1', file_key: 'k', type: 'file', filename: '../a.txt' }, '/im/v1/messages/om_1/resources/k'],
  ]) {
    const r = await api(name, args, 'GET', url, {}, Readable.from([Buffer.from('hello')]));
    assert.equal(fs.readFileSync(r.data.saved_path, 'utf8'), 'hello');
    assert.ok(r.data.saved_path.startsWith(downloadDir + path.sep));
    const failed = Object.assign(Readable.from([Buffer.from('{"code":99,"msg":"No access"}')]), { headers: { 'content-type': 'application/json' } });
    const e = await call(name, args, failed);
    assert.equal(e.error, true);
    assert.equal(e.data.code, 99);
  }
});

test('replacing a Drive file uploads a new version to the same token', async () => {
  const source = path.join(downloadDir, 'new.txt');
  fs.writeFileSync(source, 'hi');
  const args = { file_path: source, file_token: 'F', confirm };
  const r = await call('drive.v1.file.replace', args, { file_token: 'F' });
  assert.equal(r.error, false, JSON.stringify(r.data));
  assert.equal(r.calls[0].url, '/open-apis/drive/v1/files/upload_all');
  const { file, ...fields } = r.calls[0].data;
  assert.deepEqual(fields, { file_name: 'new.txt', size: 2, parent_type: 'explorer', parent_node: '', file_token: 'F' });
  const denied = await tools.find(t => t.name === 'drive.v1.file.replace').customHandler({}, { ...args, confirm: undefined }, { userAccessToken: 'example' });
  assert.equal(denied.isError, true);
});

test('chat tools only read', async () => {
  await api('im.v2.chat.search', { query: 'x', member_ids: ['ou_a'] }, 'POST', '/im/v2/chats/search', { data: { query: 'x', filter: { member_ids: ['ou_a'] } }, params: { page_size: 20 } });
  await rejected('im.v2.chat.search', {}, /query or member_ids/);
  const mine = await api('im.v1.chat.mySettings', { chat_ids: ['oc_1'] }, 'GET', '/im/v1/chats/oc_1/nickname', {}, { items: [] }, { nickname: 'N' });
  assert.deepEqual(mine.data, { items: [], nickname: 'N' });
  await api('im.v1.message.readStatus', { message_ids: ['om_1'] }, 'POST', '/im/v1/messages/read_status', { data: { message_ids: ['om_1'] } });
  await api('im.v1.message.readers', { message_id: 'om_1' }, 'GET', '/im/v1/messages/om_1/read_users', { params: { user_id_type: 'open_id', page_size: 20 } });
  await api('im.v1.message.reactions', { message_ids: ['om_1'] }, 'POST', '/im/v1/messages/reactions/batch_query', { data: { queries: [{ message_id: 'om_1' }], page_size_per_message: 10 } });
  await api('im.v1.pin.list', { chat_id: 'oc_1' }, 'GET', '/im/v1/pins', { params: { chat_id: 'oc_1', page_size: 20 } });
  await api('im.v1.file.folder', { message_id: 'om_1', file_key: 'k', recursive: true }, 'GET', '/im/v1/files/k/folder', { params: { srcid: 'om_1', srctype: 'message', recursive: true } });
});

test('mail organizing covers labels and folders but not the trash', async () => {
  const box = '/mail/v1/user_mailboxes/me';
  await api('mail.v1.message.search', { query: 'q', from: ['a@b.co'], unread: true }, 'POST', box + '/search',
    { data: { query: 'q', filter: { from: ['a@b.co'], is_unread: true } }, params: { page_size: 15 } });
  await api('mail.v1.thread.browse', {}, 'GET', box + '/threads', { params: { page_size: 10, folder_id: 'INBOX' } });
  await api('mail.v1.label.list', {}, 'GET', box + '/labels');
  await api('mail.v1.message.delivery', { message_id: 'm==' }, 'GET', box + '/messages/m%3D%3D/send_status');
  await api('mail.v1.message.delivery', { message_id: 'm', report: 'recall' }, 'GET', box + '/messages/m/recall');
  const links = await api('mail.v1.attachment.links', { message_id: 'm', filename: 'a.pdf' }, 'GET', box + '/messages/m/attachments/download_url',
    { params: { attachment_ids: ['1'] } }, { message: { attachments: [{ id: '1', filename: 'a.pdf', size: 3 }, { id: '2', filename: 'b.pdf' }] } },
    { download_urls: [{ attachment_id: '1', download_url: 'https://example.com/a' }] });
  assert.deepEqual(links.data.attachments, [{ filename: 'a.pdf', size: 3, download_url: 'https://example.com/a' }]);

  const organize = 'mail.v1.message.organize';
  await api(organize, { message_ids: ['m'], remove_labels: ['unread'], move_to: 'archived', confirm }, 'POST', box + '/messages/batch_modify',
    { data: { message_ids: ['m'], remove_label_ids: ['UNREAD'], add_folder: 'ARCHIVED' } });
  await api(organize, { thread_ids: ['t'], add_labels: ['custom'], confirm }, 'POST', box + '/threads/batch_modify', { data: { thread_ids: ['t'], add_label_ids: ['custom'] } });
  for (const move_to of ['TRASH', 'trash', ' Trash ']) await rejected(organize, { message_ids: ['m'], move_to, confirm }, /trash/);
  await rejected(organize, { message_ids: ['m'], add_labels: ['TRASH'], confirm }, /trash/);
  await rejected(organize, { message_ids: ['m'], thread_ids: ['t'], add_labels: ['x'], confirm }, /either/);
  await rejected(organize, { message_ids: ['m'], add_labels: ['x'] }, /confirm/);

  await api('mail.v1.label.save', { name: 'n', confirm }, 'POST', box + '/labels', { data: { label: { name: 'n' } } });
  await api('mail.v1.label.save', { label_id: 'l', color: 'blue', confirm }, 'PATCH', box + '/labels/l', { data: { label: { background_color: 'blue' } } });
  await api('mail.v1.template.save', { name: 'n', body: 'b', confirm }, 'POST', box + '/templates', { data: { template: { name: 'n', template_content: 'b', is_plain_text_mode: true } } });
  // An update keeps recipients and attachments that were not changed.
  const current = { template_id: 't', create_time: '1', name: 'n', subject: 's', template_content: 'old', tos: [{ mail_address: 'a@b.co' }], attachments: [{ id: 'x' }] };
  await api('mail.v1.template.save', { template_id: 't', subject: 'new', confirm }, 'PUT', box + '/templates/t',
    { data: { template: { name: 'n', subject: 'new', template_content: 'old', tos: [{ mail_address: 'a@b.co' }], attachments: [{ id: 'x' }] } } }, { template: current });
});

test('task tools search, list and add subtasks', async () => {
  const task_guid = '875aad72-8c8d-4723-9d15-19ed0d5895b0', client_token = task_guid;
  await api('task.v2.task.search', { query: 'x', assignees: ['ou_a'], completed: false, due_after: '2026-12-01T00:00:00Z' }, 'POST', '/task/v2/tasks/search',
    { data: { query: 'x', filter: { assignee_ids: ['ou_a'], is_completed: false, due_time: { start_time: '2026-12-01T00:00:00Z' } } } });
  await api('task.v2.task.related', { completed: false }, 'GET', '/task/v2/task_v2/list_related_task', { params: { user_id_type: 'open_id', completed: false, page_size: 50 } });
  await api('task.v2.subtask.list', { task_guid }, 'GET', '/task/v2/tasks/' + task_guid + '/subtasks', { params: { user_id_type: 'open_id', page_size: 50 } });
  await api('task.v2.subtask.create', { task_guid, summary: 'n', assign_to_me: true, client_token, confirm }, 'POST', '/task/v2/tasks/' + task_guid + '/subtasks',
    { data: { summary: 'n', client_token, members: [{ id: 'ou_me', type: 'user', role: 'assignee' }] } }, { open_id: 'ou_me' });
});
