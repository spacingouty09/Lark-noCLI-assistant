'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { AllTools: upstream } = require('../node_modules/@larksuiteoapi/lark-mcp/dist/mcp-tool/tools');
const { releaseTools, write } = require('../lib/release-tools.cjs');
const { registerAppTools } = require('../lark-app.cjs');
const { scopes } = require('../lark_user_scopes.json');
const sdk = { withUserAccessToken: token => ({ token }) };
const tools = (readOnly = false, requested = scopes.user) => releaseTools({
  sdk, z, settings: { readOnly }, requested, upstream,
});
const all = tools();
function fixture(name, ...responses) {
  const calls = [];
  const client = { request: async (request, auth) => {
    assert.equal(auth.token, 'test-user');
    calls.push(request);
    return { code: 0, data: responses.shift() || {} };
  } };
  const tool = all.find(t => t.name === name);
  const invoke = (args, token = 'test-user') => tool.customHandler(client, args, { userAccessToken: token });
  return { calls, invoke };
}
const output = result => JSON.parse(result.content[0].text);

test('profile and read-only gating for all new tools', () => {
  assert.equal(scopes.user.length, 42);
  assert.deepEqual(scopes.tenant, []);
  assert.equal(tools(false, []).length, 0);
  const reads = tools(true).map(t => t.name);
  assert.ok(reads.includes('ccm.html.download'));
  for (const name of [...Object.values(write).flat(), 'drive.v1.media.upload', 'drive.v1.fileCommentReply.create',
    'ccm.html.publish', 'board.document.updateDiagram', 'board.v1.whiteboardNode.create',
    'bitable.v1.record.comment', 'board.v1.whiteboard.updateTheme', 'board.v1.whiteboardNode.createDiagram']) {
    assert.ok(all.some(t => t.name === name), name);
    assert.ok(!reads.includes(name), name);
  }
  assert.ok(all.every(t => t.accessTokens.join() === 'user' && !/delete|transferOwner|permissionMember.update/.test(t.name)));
  assert.deepEqual(tools(false, ['search:docs:read']).map(t => t.name).sort(), ['docx.builtin.search', 'search.v2.docWiki.search']);
});

test('v2 sends both filters by default, honors source selection, and preserves paging', async () => {
  const { calls, invoke } = fixture('search.v2.docWiki.search', { has_more: false });
  assert.deepEqual(output(await invoke({ query: 'abc' })).res_units, []);
  assert.deepEqual(calls[0].data, { query: 'abc', doc_filter: {}, wiki_filter: {} });
  const data = { query: 'abc', wiki_filter: { space_ids: ['space'] }, page_token: 'next', page_size: 4 };
  await invoke(data);
  assert.deepEqual(calls[1].data, data);
  assert.ok((await invoke({ query: 'abc', page_size: 21 })).isError);
  assert.ok((await invoke({ query: 'abc' }, '')).isError);
  assert.equal(calls.length, 2);
});

test('original search tool uses only v2, maps types, owners, offsets and cursors', async () => {
  const unit = token => ({ title_highlighted: '<em>test</em>', entity_type: 'DOC', result_meta: { doc_types: 'DOCX', token } });
  const { calls, invoke } = fixture('docx.builtin.search',
    { res_units: [unit('a')], has_more: true, page_token: 'next' },
    { res_units: [unit('b')], has_more: false });
  const res = output(await invoke({ data: { search_key: 'abc', offset: 1, count: 1, docs_types: ['doc'], owner_ids: ['ou_x'] } }));
  assert.equal(res.docs_entities[0].docs_token, 'b');
  assert.equal(res.docs_entities[0].title, 'test');
  assert.equal(calls[1].data.page_token, 'next');
  assert.deepEqual(calls[0].data.doc_filter, { creator_ids: ['ou_x'], doc_types: ['DOC', 'DOCX'] });
  assert.ok(calls.every(c => c.url === '/open-apis/search/v2/doc_wiki/search' && c.method === 'POST'));
});

test('HTML source is inert, and a stale or mismatched target is never replaced', async () => {
  const doc = { document: { content: '<html5-block id="b" data-ref="r"/>', revision_id: 12,
    reference_map: { 'html5-block': { r: { data: '<p>source</p>' } } } } };
  const read = fixture('ccm.html.download', doc);
  assert.equal(output(await read.invoke({ document_id: 'd', ref: 'r' })).html, '<p>source</p>');
  const { calls, invoke } = fixture('ccm.html.publish', doc, doc, doc, { result: 'success' });
  const args = { document_id: 'd', html: '<b>Demo</b>', block_id: 'b', revision_id: 12 };
  assert.ok((await invoke({ ...args, revision_id: 11 })).isError);
  assert.ok((await invoke({ ...args, block_id: 'other' })).isError);
  assert.ok(!(await invoke(args)).isError);
  assert.deepEqual(calls.map(c => c.method), ['POST', 'POST', 'POST', 'PUT']);
  assert.equal(calls[3].data.reference_map['html5-block'].html5_1.data, args.html);
});

test('board append ignores overwrite, diagram edits require confirmation and target checks', async () => {
  const { calls, invoke } = fixture('board.v1.whiteboardNode.createDiagram');
  await invoke({ whiteboard_id: 'b', format: 'mermaid', code: 'graph LR; A-->B', overwrite: true });
  assert.equal(calls[0].data.overwrite, false);
  assert.equal(calls[0].data.syntax_type, 2);
  const edit = fixture('board.document.updateDiagram', { document: { revision_id: 2, content: '<whiteboard id="wb"/>' } });
  const args = { document_id: 'd', block_id: 'wb', revision_id: 2, code: 'a --> b', format: 'mermaid' };
  assert.ok((await edit.invoke(args)).isError);
  assert.equal(edit.calls.length, 0);
  await edit.invoke({ ...args, confirm_replace_diagram: true });
  assert.equal(edit.calls[1].data.block_id, 'wb');
  assert.equal(edit.calls[1].data.command, 'block_replace');
});

test('document snapshots, mentions, and threaded replies use the correct paths', async () => {
  const rev = fixture('docx.user.changes', { document: { revision_id: 3 } });
  assert.equal(output(await rev.invoke({ document_id: 'd', since_revision: 2 })).changed, true);
  const mentions = fixture('docx.user.mentions', { items: [{ block_id: 'b', text: {
    elements: [{ mention_user: { user_id: 'ou_u' } }] } }], has_more: true, page_token: 'p' });
  assert.equal(output(await mentions.invoke({ document_id: 'd' })).mentions[0].user_id, 'ou_u');
  const reply = fixture('drive.v1.fileCommentReply.create');
  const args = { file_token: 'd', file_type: 'docx', comment_id: '123', text: 'Hi' };
  assert.ok((await reply.invoke({ ...args, file_token: '../bad' })).isError);
  await reply.invoke(args);
  assert.equal(reply.calls[0].url, '/open-apis/drive/v1/files/d/comments/123/replies');
  assert.equal(reply.calls[0].data.content.elements[0].text_run.text, 'Hi');
});

test('repeated registration keeps just one search implementation and no duplicates', () => {
  for (const readOnly of [false, true, false]) {
    const names = registerAppTools({ readOnly }, scopes.user);
    assert.equal(new Set(names).size, names.length);
    for (const name of names) assert.equal(upstream.filter(t => t.name === name).length, 1, name);
    assert.equal(names.includes('drive.v1.permissionMember.create'), !readOnly);
    assert.equal(names.includes('drive.v1.file.upload'), !readOnly);
  }
});

test('watch reports only added mentions, including duplicates across pages', async () => {
  const block = user => ({ block_id: 'b', text: { elements: [{ mention_user: { user_id: user } }] } });
  const { invoke, calls } = fixture('docx.user.watch',
    { document: { revision_id: 5 } },
    { items: [block('u1')] },
    { items: [block('u1')], has_more: true, page_token: 'continue' },
    { items: [block('u1'), block('u2')] });
  const result = output(await invoke({ document_id: 'doc', since_revision: 3 }));
  assert.equal(result.changed, true);
  assert.deepEqual(result.added_mentions.map(m => m.user_id), ['u1', 'u2']);
  assert.equal(calls[1].params.document_revision_id, 3);
  assert.equal(calls[3].params.document_revision_id, 5);
  assert.equal(calls[3].params.page_token, 'continue');
});

test('adding a collaborator requires a specific target and explicit confirmation', async () => {
  const { invoke, calls } = fixture('drive.v1.permissionMember.create');
  const args = { path: { token: 'doc' }, params: { type: 'docx', need_notification: false },
    data: { member_type: 'openid', member_id: 'ou_test', perm: 'view' } };
  assert.ok((await invoke(args)).isError);
  assert.equal(calls.length, 0);
  const result = await invoke({ ...args, confirm_share: true });
  assert.ok(!result.isError, result.content[0].text);
  assert.equal(calls[0].url, '/open-apis/drive/v1/permissions/doc/members');
  assert.deepEqual(calls[0].data, args.data);
});

test('Base comments target a single record, table and view', async () => {
  const { invoke, calls } = fixture('bitable.v1.record.comment');
  await invoke({ app_token: 'app', table_id: 'tbl', record_id: 'rec', view_id: 'view', text: 'example' });
  assert.deepEqual(calls[0].data.anchor, { block_id: 'tbl', base_record_id: 'rec', base_view_id: 'view' });
  assert.equal(calls[0].url, '/open-apis/drive/v1/files/app/new_comments');
});
