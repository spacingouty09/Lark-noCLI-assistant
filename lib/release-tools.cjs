'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { safeFilename, errorResult, repeatParams } = require('./tool-helpers.cjs');
const { makeUploadTool } = require('./drive-upload.cjs');
const { searchTools } = require('./search.cjs');
const { documentTools } = require('./document-tools.cjs');

// Explicit allowlist. Do not enable whole upstream projects (many contain delete tools).
const read = {
  'docx:document.block:convert': ['docx.v1.document.convert'],
  'docs:document:import': ['drive.v1.importTask.get'],
  'docs:document.subscription:read': ['drive.v1.fileSubscription.get'],
  'docs:permission.member:auth': ['drive.v1.permissionMember.auth'],
  'docs:permission.member:retrieve': ['drive.v1.permissionMember.list'],
  'docs:document.media:download': ['drive.v1.media.batchGetTmpDownloadUrl'],
  'board:whiteboard:node:read': ['board.v1.whiteboardNode.list'],
  'bitable:app:readonly': [
    'app.get', 'appTable.list', 'appTableField.list', 'appTableView.list', 'appTableView.get',
    'appTableRecord.list', 'appTableRecord.get', 'appTableRecord.batchGet', 'appTableRecord.search',
    'appRole.list', 'appRoleMember.list', 'appTableForm.get', 'appTableFormField.list',
    'appDashboard.list', 'appWorkflow.list',
  ].map(s => 'bitable.v1.' + s),
};
const write = {
  'docs:document:copy': ['drive.v1.file.copy'],
  'docs:document:import': ['drive.v1.importTask.create'],
  'docs:document.comment:create': ['drive.v1.fileComment.create'],
  'docs:document.comment:update': ['drive.v1.fileComment.patch', 'drive.v1.fileCommentReply.update'],
  'docs:document.subscription': ['drive.v1.fileSubscription.create', 'drive.v1.fileSubscription.patch'],
  'docs:permission.member:create': ['drive.v1.permissionMember.create'],
};

async function download(response, root, name) {
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const folder = await fs.mkdtemp(path.join(root, 'file-'));
  try {
    const target = path.join(folder, safeFilename(name));
    await pipeline(response.getReadableStream(), require('node:fs').createWriteStream(target, { flags: 'wx', mode: 0o600 }));
    return { saved_path: target };
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true });
    throw error;
  }
}

function releaseTools({ sdk, z, settings, requested, upstream }) {
  const enabled = new Set(requested);
  const tools = [];
  const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
  const filename = z.string().min(1).max(150).optional();
  function add(name, scopes, mutates, description, schema, run) {
    if (mutates && settings.readOnly) return;
    if (![].concat(scopes).every(s => enabled.has(s))) return;
    tools.push({
      name, project: name.split('.')[0], accessTokens: ['user'], description, schema,
      async customHandler(client, args, { userAccessToken } = {}) {
        try {
          if (!userAccessToken) throw new Error('Sign in to Lark first.');
          const input = z.object(schema).parse(args);
          if (name.startsWith('mail.v1.draft.') && Object.keys(args).some(key =>
            key !== 'useUAT' && !Object.hasOwn(schema, key))) throw Error('Unsupported draft options.');
          const auth = sdk.withUserAccessToken(userAccessToken);
          const api = async (method, route, data, params) => {
            const out = await client.request({ url: '/open-apis' + route, method, params, data,
              maxRedirects: 0, timeout: 30000, paramsSerializer: repeatParams }, auth);
            if (out?.code !== 0) throw { response: { data: { code: out?.code, msg: out?.msg || 'Invalid Lark response' } } };
            return out.data || {};
          };
          const result = await run({ api, client, auth }, input);
          return { content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (e) {
          return errorResult(e);
        }
      },
    });
  }

  for (const group of settings.readOnly ? [read] : [read, write]) {
    for (const [scope, names] of Object.entries(group)) {
      if (!enabled.has(scope)) continue;
      for (const name of names) {
        const tool = upstream.find(t => t.name === name);
        if (!tool?.accessTokens.includes('user')) throw new Error('Missing user tool ' + name);
        const description = name === 'drive.v1.permissionMember.create'
          ? 'Grant a new collaborator access. Only after explicit user approval of the file, recipient, permission level, notification and any child-page access.'
          : tool.description;
        if (name === 'drive.v1.permissionMember.create') {
          add(name, scope, true, description,
            { ...tool.schema, path: z.object({ token: id }), confirm_share: z.literal(true) },
            ({ api }, a) => api('POST', '/drive/v1/permissions/' + a.path.token + '/members', a.data, a.params));
        } else {
          tools.push({ ...tool, description, accessTokens: ['user'] });
        }
      }
    }
  }
  require('./drive-batch.cjs').driveBatchTools(z,add,id,settings,enabled);
  require('./mail.cjs').mailTools(z, add);
  require('./mail-drafts.cjs').draftTools(z, add, enabled);
  require('./sheets.cjs').sheetTools(z, add, id, enabled);
  require('./tasks-mindnote.cjs').taskAndMindnoteTools(z, add, id, enabled);
  require('./sheet-layout.cjs').sheetLayoutTools(z, add, id);
  require('./mail-organize.cjs').organizeTools(z, add);
  const files = { download, downloadDir: settings.downloadDir };
  require('./file-tools.cjs').fileTools(z, add, id, files);
  require('./chat-tools.cjs').chatTools(z, add, id, files);
  require('./guarded-tools.cjs').guardedTools(z, add, id, settings.askUser || require('./typed-confirm.cjs').askUser);
  searchTools(z, add);
  documentTools(z, add, id);
  if (!settings.readOnly && enabled.has('docs:document.media:upload')) {
    tools.push(makeUploadTool(sdk, z, true));
  }
  if (!settings.readOnly && enabled.has('drive:file:upload')) tools.push(makeUploadTool(sdk, z, false, true));
  if (enabled.has('docs:document.media:download') || enabled.has('bitable:app:readonly')) {
    add('drive.v1.media.download', [], false, 'Save an accessible attachment or image to a new local folder.',
      { file_token: id, filename, extra: z.string().optional() },
      async ({ client, auth }, a) => download(await client.drive.v1.media.download({
        path: { file_token: a.file_token }, params: a.extra ? { extra: a.extra } : {},
      }, auth), settings.downloadDir, a.filename || 'attachment'));
  }
  add('drive.v1.fileCommentReply.create', 'docs:document.comment:create', true,
    'Post a text reply to a specific existing comment. Use the underlying file token for a Wiki page.',
    { file_token: id, comment_id: id, file_type: z.enum(['doc', 'docx', 'sheet', 'file', 'slides', 'bitable', 'apps']),
      text: z.string().trim().min(1).max(10000) },
    ({ api }, a) => api('POST', '/drive/v1/files/' + a.file_token + '/comments/' + a.comment_id + '/replies',
      { content: { elements: [{ type: 'text_run', text_run: { text: a.text } }] } }, { file_type: a.file_type }));
  add('bitable.v1.record.comment', ['docs:document.comment:create', 'bitable:app:readonly'], true,
    'Post a text comment on a Base record. Supply the Base app, table, view and record identifiers.',
    { app_token: id, table_id: id, record_id: id, view_id: id, text: z.string().trim().min(1).max(10000) },
    ({ api }, a) => api('POST', '/drive/v1/files/' + a.app_token + '/new_comments',
      { file_type: 'bitable', anchor: { block_id: a.table_id, base_record_id: a.record_id, base_view_id: a.view_id },
        reply_elements: [{ type: 'text', text: a.text }] }));
  const board = { whiteboard_id: id };
  const boardPath = a => '/board/v1/whiteboards/' + a.whiteboard_id;
  const create = 'board:whiteboard:node:create', view = 'board:whiteboard:node:read';
  add('board.v1.whiteboard.downloadAsImage', view, false, 'Save a board image to a private local folder.',
    { ...board, filename }, async ({ client, auth }, a) => download(await client.board.v1.whiteboard.downloadAsImage(
      { path: { whiteboard_id: a.whiteboard_id } }, auth), settings.downloadDir, a.filename || 'board.png'));
  add('board.v1.whiteboard.theme', view, false, 'Read the board theme.', board,
    ({ api }, a) => api('GET', boardPath(a) + '/theme'));
  add('board.v1.whiteboard.updateTheme', create, true, 'Set a board theme without replacing its nodes.',
    { ...board, theme: z.enum(['classic', 'minimalist_gray', 'retro', 'vibrant_color', 'minimalist_blue', 'default']) },
    ({ api }, a) => api('POST', boardPath(a) + '/update_theme', { theme: a.theme }));
  const key = { client_token: z.string().min(10).optional().describe('Reuse this value for retries of the same operation.') };
  add('board.v1.whiteboardNode.create', create, true, 'Append Lark whiteboard nodes. Existing nodes are preserved.',
    { ...board, ...key, nodes: z.array(z.record(z.string(), z.unknown())).min(1) },
    ({ api }, a) => api('POST', boardPath(a) + '/nodes', { nodes: a.nodes, overwrite: false }, { client_token: a.client_token }));
  add('board.v1.whiteboardNode.createDiagram', create, true,
    'Append a diagram from Mermaid, PlantUML or SVG without overwriting the board.',
    { ...board, ...key, format: z.enum(['mermaid', 'plantuml', 'svg']), code: z.string().min(1) },
    ({ api }, a) => api('POST', boardPath(a) + '/nodes/plantuml',
      { plant_uml_code: a.code, syntax_type: { plantuml: 1, mermaid: 2, svg: 3 }[a.format], diagram_type: 0, parse_mode: 1, overwrite: false },
      { client_token: a.client_token }));
  return tools;
}

module.exports = { releaseTools, read, write };
