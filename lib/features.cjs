'use strict';

// What people choose in the Lark card. Each feature carries every permission it needs, so any
// single choice works alone. test/features.test.cjs fails if a permission or tool has no feature.
// Write names and details for someone who has never seen a Lark permission.
const browseWiki = ['wiki:space:retrieve', 'wiki:space:read', 'wiki:node:read', 'wiki:node:retrieve'];
const readDocs = ['docx:document:readonly', 'docs:document.content:read'];
const readSheets = ['sheets:spreadsheet.meta:read', 'sheets:spreadsheet:read'];
const readMail = ['mail:user_mailbox.message:readonly', 'mail:user_mailbox.message.body:read',
  'mail:user_mailbox.message.subject:read', 'mail:user_mailbox.message.address:read'];

const FEATURES = [
  { id: 'find', group: 'Docs and Wiki', name: 'Search Docs and Wiki', detail: 'Find pages by keyword and browse Wiki spaces.',
    scopes: ['search:docs:read', ...browseWiki] },
  { id: 'docs_read', group: 'Docs and Wiki', name: 'Read Docs and Wiki pages', detail: 'Open pages, their images and their edit history.',
    scopes: [...readDocs, ...browseWiki, 'docs:document.media:download'] },
  { id: 'docs_write', group: 'Docs and Wiki', name: 'Create and edit Docs and Wiki pages', detail: 'Write, change, copy and delete content.',
    scopes: [...readDocs, 'docx:document:create', 'docx:document:write_only', 'docx:document.block:convert',
      'docs:document.media:upload', 'docs:document:copy', 'wiki:node:create', ...browseWiki] },
  { id: 'comments', group: 'Docs and Wiki', name: 'Comment on Docs', detail: 'Add comments, reply and mark them resolved.',
    scopes: ['docs:document.comment:create', 'docs:document.comment:update', 'docs:document.subscription', 'docs:document.subscription:read'] },
  { id: 'activity', group: 'Docs and Wiki', name: 'See changes and mentions in Docs', detail: 'Check what changed and where you were mentioned.',
    scopes: [...readDocs, 'drive:document.content:read', 'drive:document.mention:read'] },
  { id: 'web_blocks', group: 'Docs and Wiki', name: 'Put web pages inside Docs', detail: 'Add a small web page to a Doc, or save one.',
    scopes: [...readDocs, 'docx:document:write_only', 'ccm:html:publish', 'ccm:html:download'] },

  { id: 'files_read', group: 'Files', name: 'Find and download files', detail: 'Browse Drive folders, download files and export Docs or Sheets.',
    scopes: ['space:document:retrieve', 'drive:drive.metadata:readonly', 'drive:file:download', 'docs:document:export'] },
  { id: 'files_write', group: 'Files', name: 'Upload and organize files', detail: 'Upload, rename, replace, import and make folders.',
    scopes: ['space:document:retrieve', 'drive:drive.metadata:readonly', 'drive:file:download', 'drive:file:upload',
      'space:folder:create', 'docs:document:import'] },
  { id: 'sharing', group: 'Files', name: 'Share files with people', detail: 'See who has access and give access to others.',
    scopes: ['docs:permission.member:auth', 'docs:permission.member:retrieve', 'docs:permission.member:create'] },

  { id: 'chats', group: 'Chats and mail', name: 'Search and read your chats', detail: 'Includes direct messages and groups. Cannot send messages.',
    scopes: ['search:message', 'im:chat:read', 'im:message:readonly', 'im:message.group_msg:get_as_user',
      'im:message.p2p_msg:get_as_user', 'im:message.reactions:read'] },
  { id: 'mail_read', group: 'Chats and mail', name: 'Read your email', detail: 'Search and open mail.', scopes: readMail },
  { id: 'mail_write', group: 'Chats and mail', name: 'Draft and organize email', detail: 'Save drafts, label, move, trash and recall mail. Cannot send email.',
    scopes: [...readMail, 'mail:user_mailbox.message:modify', 'mail:user_mailbox:readonly'] },

  { id: 'sheets_read', group: 'Sheets, Base and tasks', name: 'Read Sheets', detail: 'Open spreadsheets and read their cells.', scopes: readSheets },
  { id: 'sheets_write', group: 'Sheets, Base and tasks', name: 'Create and edit Sheets', detail: 'Change cells, tabs, charts and layout, or delete them.',
    scopes: [...readSheets, 'sheets:spreadsheet:create', 'sheets:spreadsheet:write_only', 'sheets:spreadsheet.meta:write_only'] },
  { id: 'base_read', group: 'Sheets, Base and tasks', name: 'Read and comment on Base', detail: 'Look through tables and records, and comment on a record.',
    scopes: ['bitable:app:readonly', 'docs:document.comment:create'] },
  { id: 'tasks_read', group: 'Sheets, Base and tasks', name: 'See your tasks', detail: 'List, search and open tasks.', scopes: ['task:task:read'] },
  { id: 'tasks_write', group: 'Sheets, Base and tasks', name: 'Create and update tasks', detail: 'Add tasks and subtasks, change them or complete them.',
    scopes: ['task:task:read', 'task:task:writeonly'] },

  { id: 'boards_read', group: 'Whiteboards and mind maps', name: 'View whiteboards', detail: 'Read a board or save it as a picture.',
    scopes: ['board:whiteboard:node:read'] },
  { id: 'boards_write', group: 'Whiteboards and mind maps', name: 'Draw on whiteboards', detail: 'Add shapes and diagrams, or replace a diagram in a Doc.',
    scopes: ['board:whiteboard:node:read', 'board:whiteboard:node:create', 'board:whiteboard:node:update',
      ...readDocs, 'docx:document:write_only'] },
  { id: 'minds_read', group: 'Whiteboards and mind maps', name: 'View mind maps', detail: 'Read MindNote maps.', scopes: ['mindnote:node:read'] },
  { id: 'minds_write', group: 'Whiteboards and mind maps', name: 'Add to mind maps', detail: 'Add ideas to MindNote maps.',
    scopes: ['mindnote:node:read', 'mindnote:node:create'] },
];

function chosen(ids) {
  const wanted = new Set(ids);
  return FEATURES.filter(feature => wanted.has(feature.id));
}

// offline_access has no feature of its own. It keeps the sign-in from ending after two hours.
function scopesFor(ids) {
  const features = chosen(ids);
  return features.length ? [...new Set(['offline_access', ...features.flatMap(feature => feature.scopes)])].sort() : [];
}

const text = content => ({ tag: 'plain_text', content });
const markdown = content => ({ tag: 'markdown', content });
const card = (title, elements, template = 'blue') => ({
  schema: '2.0', config: { update_multi: true }, header: { title: text(title), template }, body: { elements } });
const list = ids => chosen(ids).map(feature => '- ' + feature.name).join('\n');

function pickerCard(selected = [], notice) {
  const ticked = new Set(selected);
  const groups = [...new Set(FEATURES.map(feature => feature.group))];
  return card('What should your assistant be able to do in Lark?', [
    ...(notice ? [markdown('**' + notice + '**')] : []),
    markdown('Tick the features you want. Your assistant only sees what your own Lark account can already open.'),
    { tag: 'form', name: 'features', elements: [
      ...groups.flatMap(group => [markdown('**' + group + '**'), ...FEATURES.filter(feature => feature.group === group)
        .map(feature => ({ tag: 'checker', name: feature.id, checked: ticked.has(feature.id),
          text: text(feature.name + '. ' + feature.detail) }))]),
      { tag: 'button', name: 'request', type: 'primary', form_action_type: 'submit', text: text('Continue') },
    ] },
  ]);
}

const chosenCard = ids => card('Your choices', [markdown(list(ids)), markdown('The next message opens Lark’s own page to ask for these.')], 'grey');

const linkCard = (ids, url) => card('Ask for these features', [
  markdown(list(ids)),
  markdown('Lark opens its own page with everything filled in. Check it and confirm. The link works once, for 10 minutes.'),
  { tag: 'button', type: 'primary', text: text('Open the request in Lark'), behaviors: [{ type: 'open_url', default_url: url }] },
]);

const doneCard = ids => card('Lark has your request', [
  markdown(list(ids)),
  markdown('If your company reviews app changes, your admin needs to approve this first. After that, go back to your computer and follow the last step shown there.'),
], 'green');

// Lark sends one value per tick box, keyed by its name.
const readForm = values => FEATURES.filter(({ id }) => values?.[id] === true || values?.[id] === 'true').map(({ id }) => id);

module.exports = { FEATURES, chosen, scopesFor, pickerCard, chosenCard, linkCard, doneCard, readForm };
