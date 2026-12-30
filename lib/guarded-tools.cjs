'use strict';

const { cellsApi, address } = require('./sheets.cjs');
const { kinds, span } = require('./sheet-layout.cjs');
const { listScope } = require('./mail.cjs');
const sheetScopes = ['sheets:spreadsheet:read', 'sheets:spreadsheet:write_only'];
const docScopes = ['docx:document:write_only', 'docx:document:readonly'];
const modify = 'mail:user_mailbox.message:modify';
const box = '/mail/v1/user_mailboxes/me';
const docs = '/docs_ai/v1/documents/';

// Every tool here deletes, recalls, invites or rolls back. Each one opens a window that
// names the target, and does nothing until the user types "confirmed" there.
function guardedTools(z, add, id, askUser) {
  const guarded = (name, scopes, description, schema, describe, run) => add(name, scopes, true,
    description + ' Opens a window where the user must type "confirmed". Tell the user first what will change. Never type it for them.',
    schema, async (context, a) => {
      await askUser(await describe(context, a));
      return run(context, a);
    });
  // The window shows names read from Lark. If a name cannot be read, it shows the ID.
  const named = (request, pick, fallback) => {
    let timer;
    const slow = new Promise(resolve => { timer = setTimeout(resolve, 5000); });
    return Promise.race([request.then(pick), slow]).then(name => name || fallback, () => fallback).finally(() => clearTimeout(timer));
  };

  const book = { spreadsheet_token: id }, tab = { ...book, sheet_id: id };
  const bookName = (api, a) => named(api('GET', '/sheets/v3/spreadsheets/' + a.spreadsheet_token),
    d => d.spreadsheet?.title, a.spreadsheet_token);
  const tabName = (api, a, sheet = a.sheet_id) => named(api('GET', '/sheets/v3/spreadsheets/' + a.spreadsheet_token + '/sheets/query'),
    d => d.sheets?.find(s => s.sheet_id === sheet)?.title, sheet);
  const inSheet = async (api, a, what, sheet) => [what, 'Spreadsheet: ' + await bookName(api, a),
    ...(sheet ? ['Tab: ' + await tabName(api, a, sheet)] : [])];
  const range = z.string().max(180).regex(address).describe('Sheet ID and explicit A1 coordinates, e.g. abc123!A1:C4.');
  const split = a => a.range.split('!');
  const call = (api, a, tool, input) => cellsApi(api, a.spreadsheet_token, a.sheet_id, tool, input);

  guarded('sheets.v2.sheet.delete', sheetScopes, 'Delete a whole tab and everything on it.', tab,
    ({ api }, a) => inSheet(api, a, 'Delete this whole tab.', a.sheet_id),
    ({ api }, a) => call(api, a, 'modify_workbook_structure', { operation: 'delete' }));
  guarded('sheets.v2.dimension.delete', sheetScopes, 'Delete rows or columns. The ones after them move up or left.',
    { ...tab, axis: z.enum(['ROWS', 'COLUMNS']), position: z.number().int().min(1).max(10000000).describe('First row or column, from one.'),
      count: z.number().int().min(1).max(5000).default(1) },
    ({ api }, a) => inSheet(api, a, 'Delete ' + a.axis.toLowerCase() + ' ' + span(a) + '.', a.sheet_id),
    ({ api }, a) => call(api, a, 'modify_sheet_structure', { operation: 'delete', range: span(a) }));
  guarded('sheets.v2.cells.clear', sheetScopes, 'Clear the values, the formatting or both in a range.',
    { ...book, range, clear: z.enum(['contents', 'formats', 'all']).default('contents') },
    ({ api }, a) => inSheet(api, a, 'Clear ' + { contents: 'values', formats: 'formatting', all: 'values and formatting' }[a.clear] +
      ' in ' + split(a)[1] + '.', split(a)[0]),
    ({ api }, a) => cellsApi(api, a.spreadsheet_token, split(a)[0], 'clear_cell_range', { range: split(a)[1], clear_type: a.clear }));
  guarded('sheets.v2.dropdown.delete', sheetScopes, 'Remove the dropdown from a range of at most 5000 cells.', { ...book, range },
    ({ api }, a) => inSheet(api, a, 'Remove the dropdown from ' + split(a)[1] + '.', split(a)[0]),
    ({ api }, a) => {
      const [sheet, coords] = split(a);
      const { rows, columns } = size(coords);
      if (rows * columns > 5000) throw Error('Use at most 5000 cells per call.');
      return cellsApi(api, a.spreadsheet_token, sheet, 'set_cell_range', { range: coords,
        cells: Array.from({ length: rows }, () => Array.from({ length: columns }, () => ({ data_validation: null }))) });
    });
  guarded('sheets.v2.object.delete', sheetScopes,
    'Delete a chart, filter, filter view, pivot table, conditional format, sparkline group or floating image. Get its ID from sheets_v2_object_list.',
    { ...tab, kind: z.enum(Object.keys(kinds)), object_id: id.optional().describe('Required, except for filter.') },
    ({ api }, a) => {
      if (a.kind !== 'filter' && !a.object_id) throw Error('Supply the object_id.');
      return inSheet(api, a, 'Delete the ' + a.kind.replace('_', ' ') + (a.object_id ? ' ' + a.object_id : '') + '.', a.sheet_id);
    },
    // A tab has at most one filter, and Lark uses the tab ID for it.
    ({ api }, a) => call(api, a, kinds[a.kind][1], { operation: 'delete', [kinds[a.kind][2]]: a.kind === 'filter' ? a.sheet_id : a.object_id }));
  const version = z.string().regex(/^\d+$/);
  guarded('sheets.v2.history.restore', sheetScopes,
    'Restore a whole workbook to an earlier version. This also undoes later edits by other people. Get the version from sheets_v2_history_list. Check progress with sheets_v2_history_restoreStatus.',
    { ...book, history_version_id: version },
    ({ api }, a) => inSheet(api, a, 'Restore the whole workbook to version ' + a.history_version_id + '. Later edits by everyone are undone.'),
    ({ api }, a) => cellsApi(api, a.spreadsheet_token, undefined, 'history_revert', { history_version_id: a.history_version_id }));
  add('sheets.v2.history.restoreStatus', sheetScopes[0], false, 'Check whether a workbook restore has finished.',
    { ...book, transaction_id: z.string().min(1).max(200) },
    ({ api }, a) => cellsApi(api, a.spreadsheet_token, undefined, 'history_revert_status', { transaction_id: a.transaction_id }));

  const doc = { document_id: id };
  const revision_id = z.number().int().positive().describe('Current revision from docx_document_read.');
  const inDoc = async (api, a, what) => [what, 'Doc: ' + await named(api('GET', '/docx/v1/documents/' + a.document_id),
    d => d.document?.title, a.document_id)];
  const finished = result => {
    if (String(result.result ?? 'success').toLowerCase() === 'failed') throw Error('Document update failed. Read the document before retrying.');
    return result;
  };
  guarded('docx.document.deleteBlocks', docScopes, 'Delete blocks from a Doc by ID. Read the Doc with block_ids first.',
    { ...doc, block_ids: z.array(id).min(1).max(100), revision_id },
    ({ api }, a) => inDoc(api, a, 'Delete ' + a.block_ids.length + (a.block_ids.length === 1 ? ' block' : ' blocks') + ' from this Doc.'),
    async ({ api }, a) => finished(await api('PUT', docs + a.document_id,
      { command: 'block_delete', block_id: a.block_ids.join(','), format: 'xml', revision_id: a.revision_id })));
  guarded('docx.document.overwrite', docScopes, 'Replace the whole content of a Doc. Images, comments and embedded items can be lost.',
    { ...doc, content: z.string().min(1).max(1000000), format: z.enum(['markdown', 'xml']).default('markdown'), revision_id },
    ({ api }, a) => inDoc(api, a, 'Replace the whole content of this Doc.'),
    async ({ api }, a) => finished(await api('PUT', docs + a.document_id,
      { command: 'overwrite', content: a.content, format: a.format, revision_id: a.revision_id })));
  guarded('docx.document.deleteCover', docScopes, 'Remove a Doc\'s cover image.', doc,
    ({ api }, a) => inDoc(api, a, 'Remove the cover image from this Doc.'),
    ({ api }, a) => api('PATCH', '/docx/v1/documents/' + a.document_id, { update_cover: { cover: null } }));
  guarded('docx.document.restore', docScopes,
    'Restore a Doc to an earlier version. This also undoes later edits by other people. Get the version from docx_document_history. If a task_id returns, check it with docx_document_restoreStatus.',
    { ...doc, history_version_id: version },
    ({ api }, a) => inDoc(api, a, 'Restore this Doc to version ' + a.history_version_id + '. Later edits by everyone are undone.'),
    // Do not wait here. The client may already have waited for the typed confirmation.
    ({ api }, a) => api('POST', docs + a.document_id + '/history/revert', { history_version_id: a.history_version_id, wait_timeout_ms: 5000 }));
  add('docx.document.restoreStatus', docScopes[1], false, 'Check whether a Doc restore has finished.',
    { ...doc, task_id: z.string().min(1).max(200) },
    ({ api }, a) => api('GET', docs + a.document_id + '/history/revert_status', undefined, { task_id: a.task_id }));

  const fileVersion = { file_token: id, version: version.describe('From drive_v1_file_versions, not the tag.') };
  const metadata = 'drive:drive.metadata:readonly';
  const inFile = async (api, a, what) => [what, 'File: ' + await named(api('POST', '/drive/v1/metas/batch_query',
    { request_docs: [{ doc_token: a.file_token, doc_type: 'file' }] }), d => d.metas?.[0]?.title, a.file_token)];
  guarded('drive.v1.file.versionDelete', ['drive:file:upload', metadata], 'Permanently delete one earlier version of an uploaded Drive file.', fileVersion,
    ({ api }, a) => inFile(api, a, 'Permanently delete version ' + a.version + ' of this file.'),
    ({ api }, a) => api('POST', '/drive/v1/files/' + a.file_token + '/version_del', { version: a.version }));
  guarded('drive.v1.file.versionRestore', ['drive:file:upload', metadata], 'Restore an uploaded Drive file to an earlier version.', fileVersion,
    ({ api }, a) => inFile(api, a, 'Restore this file to version ' + a.version + '.'),
    ({ api }, a) => api('POST', '/drive/v1/files/' + a.file_token + '/revert', { version: a.version }));

  const wikiNode = async (api, token) => {
    const { node } = await api('GET', '/wiki/v2/spaces/get_node', undefined, { token });
    if (!node?.space_id || !node.node_token) throw Error('Wiki page unavailable.');
    return node;
  };
  guarded('wiki.v2.spaceNode.delete', ['wiki:node:create', 'wiki:node:read'],
    'Delete a Wiki page. Pages under it move up one level unless include_children is true. If a task_id returns, check it with wiki_v2_spaceNode_deleteStatus.',
    { node_token: id, include_children: z.boolean().default(false) },
    async ({ api }, a) => {
      const node = await wikiNode(api, a.node_token);
      return [a.include_children && node.has_child ? 'Delete this Wiki page and every page under it.' : 'Delete this Wiki page.',
        'Page: ' + (node.title || node.node_token)];
    },
    async ({ api }, a) => {
      const node = await wikiNode(api, a.node_token);
      return api('DELETE', '/wiki/v2/spaces/' + node.space_id + '/nodes/' + node.node_token,
        { include_children: a.include_children, obj_type: 'wiki' });
    });
  add('wiki.v2.spaceNode.deleteStatus', ['wiki:node:create', 'wiki:node:read'], false, 'Check whether a Wiki page deletion has finished.',
    { task_id: z.string().regex(/^[A-Za-z0-9_-]+$/) },
    ({ api }, a) => api('GET', '/wiki/v2/tasks/' + a.task_id, undefined, { task_type: 'delete_node' }));

  const mailId = z.string().regex(/^[a-zA-Z0-9_+-][a-zA-Z0-9_+/-]{0,1023}={0,2}$/);
  const path = value => '/' + encodeURIComponent(value);
  const mailIds = z.array(mailId).min(1).max(20).optional();
  const subject = (api, value) => named(api('GET', box + '/messages' + path(value), undefined, { format: 'metadata' }),
    d => d.message?.subject, value);
  guarded('mail.v1.message.trash', [listScope, modify], 'Move up to 20 emails or conversations to the trash.',
    { message_ids: mailIds, thread_ids: mailIds },
    async ({ api }, a) => {
      if (Boolean(a.message_ids) === Boolean(a.thread_ids)) throw Error('Supply either message_ids or thread_ids.');
      const ids = a.message_ids || a.thread_ids, kind = a.message_ids ? 'email' : 'conversation';
      const shown = a.message_ids ? await Promise.all(ids.slice(0, 5).map(m => subject(api, m))) : await Promise.all(ids.slice(0, 5).map(t => named(
        api('GET', box + '/threads' + path(t) + '/messages', undefined, { format: 'metadata' }), d => d.items?.[0]?.subject, t)));
      return ['Move ' + ids.length + ' ' + kind + (ids.length === 1 ? '' : 's') + ' to the trash.', ...shown.map(s => '- ' + s),
        ...(ids.length > 5 ? ['and ' + (ids.length - 5) + ' more'] : [])];
    },
    ({ api }, a) => api('POST', box + (a.message_ids ? '/messages' : '/threads') + '/batch_trash',
      a.message_ids ? { message_ids: a.message_ids } : { thread_ids: a.thread_ids }));
  guarded('mail.v1.item.delete', [listScope, modify], 'Permanently delete one email draft, mail label or email template.',
    { kind: z.enum(['draft', 'label', 'template']), item_id: mailId },
    async ({ api }, a) => ['Permanently delete this email ' + a.kind + '.', 'Name: ' + await named(
      api('GET', box + '/' + a.kind + 's' + path(a.item_id)),
      d => a.kind === 'draft' ? d.draft?.message?.subject : d[a.kind]?.name, a.item_id)],
    ({ api }, a) => api('DELETE', box + '/' + a.kind + 's' + path(a.item_id)));
  guarded('mail.v1.message.recall', [listScope, modify],
    'Recall an email you sent. Recipients may already have read it. Check progress with mail_v1_message_delivery and report recall.',
    { message_id: mailId },
    async ({ api }, a) => ['Recall this sent email from its recipients.', 'Subject: ' + await subject(api, a.message_id)],
    ({ api }, a) => api('POST', box + '/messages' + path(a.message_id) + '/recall'));

  guarded('im.v1.chat.inviteLink', 'im:chat:read', 'Create a link that lets people join a group chat.',
    { chat_id: z.string().regex(/^oc_[A-Za-z0-9_-]+$/), valid_for: z.enum(['week', 'year', 'permanently']).default('week') },
    async ({ api }, a) => ['Create an invite link for this group chat. ' + (a.valid_for === 'permanently' ? 'It never expires.' : 'It lasts one ' + a.valid_for + '.'),
      'Chat: ' + await named(api('GET', '/im/v1/chats/' + a.chat_id), d => d.name, a.chat_id)],
    ({ api }, a) => api('POST', '/im/v1/chats/' + a.chat_id + '/link', { validity_period: a.valid_for }));
}

const column = text => [...text].reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0);
function size(coords) {
  const [from, to = from] = coords.split(':').map(cell => /^([A-Z]+)(\d+)$/.exec(cell));
  const rows = to[2] - from[2] + 1, columns = column(to[1]) - column(from[1]) + 1;
  if (rows < 1 || columns < 1) throw Error('Give the range from its top left to its bottom right cell.');
  return { rows, columns };
}

module.exports = { guardedTools };
