'use strict';

// Every user permission in the bundled profiles, with all the tools that need it.
// When a permission is added, list every Lark function it allows and build them together:
//   1. Look the permission up in Lark's own CLI (npx @larksuite/cli schema, field _meta.scopes) and API docs.
//   2. Build a tool for each function that has none, or extend an existing tool.
//   3. Put functions that delete, send, invite or roll back under ask. Build them only after the owner agrees.
//   4. Add the permission here. test/coverage.test.cjs fails until this list matches the code.
// Last reviewed against @larksuite/cli 1.0.102.
module.exports = {
  'bitable:app:readonly': {
    tools: [
      'bitable.v1.app.get', 'bitable.v1.appDashboard.list', 'bitable.v1.appRole.list',
      'bitable.v1.appRoleMember.list', 'bitable.v1.appTable.list', 'bitable.v1.appTableField.list',
      'bitable.v1.appTableForm.get', 'bitable.v1.appTableFormField.list', 'bitable.v1.appTableRecord.batchGet',
      'bitable.v1.appTableRecord.get', 'bitable.v1.appTableRecord.list', 'bitable.v1.appTableRecord.search',
      'bitable.v1.appTableView.get', 'bitable.v1.appTableView.list', 'bitable.v1.appWorkflow.list',
      'bitable.v1.record.comment',
    ],
  },
  'board:whiteboard:node:create': {
    tools: [
      'board.document.updateDiagram', 'board.v1.whiteboard.updateTheme', 'board.v1.whiteboardNode.create',
      'board.v1.whiteboardNode.createDiagram',
    ],
  },
  'board:whiteboard:node:read': {
    tools: [
      'board.v1.whiteboard.downloadAsImage', 'board.v1.whiteboard.exportSvg', 'board.v1.whiteboard.theme',
      'board.v1.whiteboardNode.list',
    ],
  },
  'board:whiteboard:node:update': {
    tools: [
      'board.document.updateDiagram',
    ],
  },
  'ccm:html:download': {
    tools: [
      'ccm.html.download',
    ],
  },
  'ccm:html:publish': {
    tools: [
      'ccm.html.publish',
    ],
  },
  'docs:document.comment:create': {
    tools: [
      'bitable.v1.record.comment', 'drive.v1.fileComment.create', 'drive.v1.fileComment.createAnchored',
      'drive.v1.fileCommentReply.create', 'drive.v1.fileCommentReply.react',
    ],
  },
  'docs:document.comment:update': {
    tools: [
      'drive.v1.fileComment.patch', 'drive.v1.fileCommentReply.update',
    ],
  },
  'docs:document.content:read': {
    tools: [],
    note: 'Lets the Doc reading tools return content. No function of its own.',
  },
  'docs:document.media:download': {
    tools: [
      'drive.v1.media.batchGetTmpDownloadUrl',
    ],
  },
  'docs:document.media:upload': {
    tools: [
      'drive.v1.media.upload',
    ],
  },
  'docs:document.subscription': {
    tools: [
      'drive.v1.fileSubscription.create', 'drive.v1.fileSubscription.patch',
    ],
  },
  'docs:document.subscription:read': {
    tools: [
      'drive.v1.fileSubscription.get',
    ],
  },
  'docs:document:copy': {
    tools: [
      'drive.v1.file.copy',
    ],
  },
  'docs:document:export': {
    tools: [
      'drive.v1.exportTask.create', 'drive.v1.exportTask.download', 'drive.v1.exportTask.get',
    ],
  },
  'docs:document:import': {
    tools: [
      'drive.v1.importTask.create', 'drive.v1.importTask.get',
    ],
  },
  'docs:permission.member:auth': {
    tools: [
      'drive.v1.permissionMember.auth',
    ],
  },
  'docs:permission.member:create': {
    tools: [
      'drive.v1.permissionMember.create',
    ],
    note: 'Sharing already needs confirm_share.',
  },
  'docs:permission.member:retrieve': {
    tools: [
      'drive.v1.permissionMember.list',
    ],
  },
  'docx:document.block:convert': {
    tools: [
      'docx.v1.document.convert',
    ],
  },
  'docx:document:create': {
    tools: [
      'docx.document.createFilled', 'docx.v1.document.create',
    ],
  },
  'docx:document:readonly': {
    tools: [
      'board.document.updateDiagram', 'ccm.html.download', 'ccm.html.publish', 'docx.document.createFilled',
      'docx.document.edit', 'docx.document.history', 'docx.document.read', 'docx.document.setCover',
      'docx.user.changes', 'docx.user.mentions', 'docx.user.watch', 'docx.v1.document.get',
      'docx.v1.document.rawContent', 'docx.v1.documentBlock.list',
    ],
  },
  'docx:document:write_only': {
    tools: [
      'board.document.updateDiagram', 'ccm.html.publish', 'docx.document.createFilled', 'docx.document.edit',
      'docx.document.setCover', 'docx.v1.documentBlock.patch', 'docx.v1.documentBlockChildren.create',
    ],
    ask: [
      'delete blocks', 'replace a whole Doc', 'remove the cover', 'restore an earlier Doc version',
    ],
  },
  'drive:document.content:read': {
    tools: [
      'docx.user.changes', 'docx.user.watch',
    ],
  },
  'drive:document.mention:read': {
    tools: [
      'docx.user.mentions', 'docx.user.watch',
    ],
  },
  'drive:drive.metadata:readonly': {
    tools: [
      'drive.v1.file.statistics', 'drive.v1.meta.batchQuery',
    ],
  },
  'drive:file:download': {
    tools: [
      'drive.v1.directory.upload', 'drive.v1.file.download', 'drive.v1.file.preview', 'drive.v1.file.versionDownload',
      'drive.v1.file.versions',
    ],
  },
  'drive:file:upload': {
    tools: [
      'drive.v1.directory.upload', 'drive.v1.file.rename', 'drive.v1.file.replace', 'drive.v1.file.upload',
    ],
    ask: [
      'delete a file version', 'restore a file version',
    ],
  },
  'im:chat:read': {
    tools: [
      'im.v1.chat.get', 'im.v1.chat.list', 'im.v1.chat.mySettings', 'im.v2.chat.search',
    ],
    ask: [
      'create an invite link for a group chat',
    ],
  },
  'im:message.group_msg:get_as_user': {
    tools: [],
    note: 'Extends im.user.history and im.user.message to group chats.',
  },
  'im:message.p2p_msg:get_as_user': {
    tools: [],
    note: 'Extends im.user.history and im.user.message to direct messages.',
  },
  'im:message.reactions:read': {
    tools: [
      'im.v1.message.reactions',
    ],
  },
  'im:message:readonly': {
    tools: [
      'im.user.history', 'im.user.message', 'im.v1.file.folder', 'im.v1.message.download', 'im.v1.message.readStatus',
      'im.v1.message.readers', 'im.v1.pin.list',
    ],
  },
  'mail:user_mailbox.message.address:read': {
    tools: [
      'mail.v1.draft.get', 'mail.v1.draft.update',
    ],
  },
  'mail:user_mailbox.message.body:read': {
    tools: [
      'mail.v1.attachment.links', 'mail.v1.draft.get', 'mail.v1.draft.update', 'mail.v1.message.get',
      'mail.v1.message.previews',
    ],
  },
  'mail:user_mailbox.message.subject:read': {
    tools: [
      'mail.v1.draft.get', 'mail.v1.draft.list', 'mail.v1.draft.update',
    ],
  },
  'mail:user_mailbox.message:modify': {
    tools: [
      'mail.v1.draft.create', 'mail.v1.draft.update', 'mail.v1.label.save', 'mail.v1.message.organize',
      'mail.v1.template.save',
    ],
    ask: [
      'move mail or conversations to the trash', 'delete a draft, label or template', 'recall a sent email',
    ],
  },
  'mail:user_mailbox.message:readonly': {
    tools: [
      'mail.v1.attachment.links', 'mail.v1.draft.get', 'mail.v1.draft.list', 'mail.v1.draft.update',
      'mail.v1.label.list', 'mail.v1.message.byCard', 'mail.v1.message.delivery', 'mail.v1.message.get',
      'mail.v1.message.list', 'mail.v1.message.metadata', 'mail.v1.message.previews', 'mail.v1.message.search',
      'mail.v1.template.list', 'mail.v1.template.save', 'mail.v1.thread.browse', 'mail.v1.thread.list',
    ],
  },
  'mail:user_mailbox:readonly': {
    tools: [],
    note: 'Adds the verified sender to mail.v1.draft.create.',
  },
  'mindnote:node:create': {
    tools: [
      'mindnote.v1.node.create',
    ],
  },
  'mindnote:node:read': {
    tools: [
      'mindnote.v1.node.list',
    ],
  },
  'offline_access': {
    tools: [],
    note: 'Keeps the sign-in renewable. No function of its own.',
  },
  'search:docs:read': {
    tools: [
      'docx.builtin.search', 'search.v2.docWiki.search',
    ],
  },
  'search:message': {
    tools: [
      'search.v2.message.create',
    ],
  },
  'sheets:spreadsheet.meta:read': {
    tools: [
      'sheets.v3.spreadsheet.get',
    ],
  },
  'sheets:spreadsheet.meta:write_only': {
    tools: [
      'sheets.v3.spreadsheet.patch',
    ],
  },
  'sheets:spreadsheet:create': {
    tools: [
      'sheets.v3.spreadsheet.create',
    ],
  },
  'sheets:spreadsheet:read': {
    tools: [
      'sheets.v2.cells.appendLinks', 'sheets.v2.cells.find', 'sheets.v2.cells.image', 'sheets.v2.cells.inspect',
      'sheets.v2.cells.merge', 'sheets.v2.cells.note', 'sheets.v2.cells.replace', 'sheets.v2.chart.create',
      'sheets.v2.csv.get', 'sheets.v2.csv.write', 'sheets.v2.dimension.move', 'sheets.v2.dimension.update',
      'sheets.v2.dropdown.set', 'sheets.v2.formula.check', 'sheets.v2.history.changes', 'sheets.v2.history.list',
      'sheets.v2.object.list', 'sheets.v2.object.save', 'sheets.v2.range.copy', 'sheets.v2.range.fill',
      'sheets.v2.range.sort', 'sheets.v2.sheet.appearance', 'sheets.v2.sheet.copy', 'sheets.v2.sheet.create',
      'sheets.v2.sheet.freeze', 'sheets.v2.sheet.layout', 'sheets.v2.sheet.update', 'sheets.v2.values.batchGet',
      'sheets.v3.sheet.query',
    ],
  },
  'sheets:spreadsheet:write_only': {
    tools: [
      'sheets.v2.cells.appendLinks', 'sheets.v2.cells.image', 'sheets.v2.cells.merge', 'sheets.v2.cells.note',
      'sheets.v2.cells.replace', 'sheets.v2.chart.create', 'sheets.v2.csv.write', 'sheets.v2.dimension.insert',
      'sheets.v2.dimension.move', 'sheets.v2.dimension.update', 'sheets.v2.dropdown.set', 'sheets.v2.object.save',
      'sheets.v2.range.copy', 'sheets.v2.range.fill', 'sheets.v2.range.sort', 'sheets.v2.sheet.appearance',
      'sheets.v2.sheet.copy', 'sheets.v2.sheet.create', 'sheets.v2.sheet.freeze', 'sheets.v2.sheet.update',
      'sheets.v2.styles.batchUpdate', 'sheets.v2.values.batchUpdate',
    ],
    ask: [
      'delete a tab', 'delete rows or columns', 'clear cells or formatting', 'remove a dropdown',
      'delete a chart, filter, filter view, pivot table, conditional format, sparkline or floating image',
      'restore an earlier workbook version',
    ],
  },
  'space:document:retrieve': {
    tools: [
      'drive.v1.directory.upload', 'drive.v1.file.list',
    ],
  },
  'space:folder:create': {
    tools: [
      'drive.v1.directory.upload', 'drive.v1.file.createFolder',
    ],
  },
  'task:task:read': {
    tools: [
      'task.v2.subtask.list', 'task.v2.task.get', 'task.v2.task.list', 'task.v2.task.related', 'task.v2.task.search',
    ],
  },
  'task:task:writeonly': {
    tools: [
      'task.v2.subtask.create', 'task.v2.task.create', 'task.v2.task.patch',
    ],
  },
  'wiki:node:create': {
    tools: [
      'wiki.v2.spaceNode.create',
    ],
    ask: [
      'delete a Wiki page',
    ],
  },
  'wiki:node:read': {
    tools: [
      'wiki.v2.space.getNode',
    ],
  },
  'wiki:node:retrieve': {
    tools: [
      'wiki.v2.spaceNode.list',
    ],
  },
  'wiki:space:read': {
    tools: [
      'wiki.v2.space.get',
    ],
  },
  'wiki:space:retrieve': {
    tools: [
      'wiki.v2.space.list',
    ],
  },
};
