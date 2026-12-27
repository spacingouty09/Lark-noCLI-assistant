'use strict';

const { expandQuote, listScope, bodyScope } = require('./mail.cjs');
const { randomBytes } = require('node:crypto');
const { repeatParams } = require('./tool-helpers.cjs');

const messageId = /^om_[A-Za-z0-9_-]+$/;
const guid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const read = 'task:task:read';
const write = 'task:task:writeonly';

// A shared Mail card carries a preview, sometimes cut off mid-sentence.
// Never follow its link, submit a card action or treat the body as a command.
function preview(content) {
  try {
    const card = JSON.parse(content);
    const link = new URL(card.card_link.url);
    if (!['lark:', 'https:'].includes(link.protocol) || link.host !== 'applink.larksuite.com' ||
        !/^\/client\/mail\/forward\/(card|inbox)$/.test(link.pathname) || typeof card.title !== 'string') return;
    const text = card.elements.flat(2).find(e => e?.tag === 'text' && typeof e.text === 'string')?.text;
    if (!card.title.trim() || !text?.trim()) return;
    return { subject: card.title.slice(0, 400), preview: text.slice(0, 4000), partial: true };
  } catch { return; }
}

function userApi(client, config, session) {
  return async (scope, method, url, params, data) => {
    const required = [].concat(scope);
    if (!required.every(s => config.scopes.includes(s))) throw Error('Scope not configured');
    const auth = await session(config, true);
    if (!auth.owner || auth.owner !== config.owner || !required.every(s => auth.scopes.includes(s))) throw Error('Missing consent');
    const result = await client.request({ method, url: '/open-apis' + url, params, data, maxRedirects: 0,
      paramsSerializer: repeatParams, timeout: 15000 }, require('@larksuiteoapi/node-sdk').withUserAccessToken(auth.token));
    if (result?.code !== 0 || !result.data) throw Error('Lark request failed');
    return result.data;
  };
}

async function getQuote(api, owner, chat, id, scopes = []) {
  if (!messageId.test(id) || !chat || !owner) return;
  const data = await api('im:message:readonly', 'GET', '/im/v1/messages/mget',
    { message_ids: [id], user_id_type: 'open_id' });
  const m = data.items?.find(item => item.message_id === id);
  if (!m || m.chat_id !== chat || m.deleted || m.sender?.id !== owner ||
      m.sender.sender_type !== 'user' || m.msg_type !== 'interactive') return;
  const quote = preview(m.body?.content);
  if (!quote || ![listScope,bodyScope].every(s => scopes.includes(s))) return quote;
  try {
    const link = new URL(JSON.parse(m.body.content).card_link.url);
    return await expandQuote(api,owner,link,quote);
  } catch { return quote; }
}

async function owned(api) {
  const items = [];
  let page_token;
  for (let i = 0; i < 10; i++) {
    const data = await api(read, 'GET', '/task/v2/tasks',
      { type: 'my_tasks', completed: false, page_size: 50, page_token });
    items.push(...(data.items || []));
    if (!data.has_more) return items.filter(t => guid.test(t.guid) && t.summary && !t.is_deleted);
    if (!data.page_token) break;
    page_token = data.page_token;
  }
  throw Error('Incomplete list');
}

function choose(tasks, text, subject) {
  const ids = text.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/ig);
  if (ids) return ids.length === 1 ? tasks.find(t => t.guid === ids[0]) : undefined;
  const words = s => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
  const titleWords = words(subject);
  const exact = tasks.filter(t => text.toLowerCase().includes(t.summary.toLowerCase()));
  if (exact.length === 1) return exact[0];
  const terms = [...words(text)].filter(s => titleWords.has(s) &&
    !/^(and|the|with|from|this|for|task|email|add|update|our|not|about|please)$/.test(s));
  const hits = tasks.filter(t => {
    const tokens = words(t.summary);
    return terms.some(term => tokens.has(term));
  });
  return hits.length === 1 ? hits[0] : undefined;
}

function taskFlow({ api, scopes, draft, now = Date.now }) {
  let pending;
  const clear = () => { pending = undefined; };
  async function load(id) {
    const { task } = await api(read, 'GET', '/task/v2/tasks/' + id);
    if (task?.guid !== id || !task.summary || task.is_deleted || task.status === 'done') throw Error('Unavailable');
    return task;
  }
  async function prepare(task) {
    clear();
    const quote = task.context.quotedMail;
    const selected = choose(await owned(api), task.text, quote.subject);
    if (!selected) return 'Please reply to the same email card with the exact task title or task link. I could not identify one open task you own.';
    const before = await load(selected.guid);
    const rename = /renam|spell|correct.{0,24}(title|name)|改名|更名|标题|拼写/i.test(task.text);
    const raw = await draft({ text: task.text, quotedMail: quote, currentTitle: before.summary, rename });
    const proposed = JSON.parse(raw);
    const summary = rename ? proposed.summary : before.summary;
    const note = proposed.note;
    if (typeof summary !== 'string' || !summary.trim() || summary.length > 250 || /[\r\n]/.test(summary) ||
        typeof note !== 'string' || !note.trim() || note.length > 1800) throw Error('Invalid draft');
    const description = [before.description, note.trim()].filter(Boolean).join('\n\n');
    if (before.summary.length > 500 || description.length > 3000) return 'This edit needs a longer description. Please edit the task directly.';
    const changes = { description };
    if (summary !== before.summary) changes.summary = summary;
    const code = randomBytes(5).toString('hex');
    const url = 'https://applink.larksuite.com/client/todo/task?guid=' + before.guid;
    pending = { before, changes, code, url, expires: now() + 600000 };
    const source = !quote.body ? 'Draft from a partial email preview. Check for missing context before applying.'
      : quote.partial ? 'Draft from a truncated email body. Check the remaining content before applying.'
      : 'Draft from a full email matched by preview. Check the match before applying.';
    return [source, url,
      'Current title: ' + before.summary, 'Proposed title: ' + summary, 'Append to the description:', note.trim(),
      'To save these changes within 10 minutes, DM /apply ' + code + ' or use /cancel.'].join('\n');
  }
  async function handle(task) {
    if (task.source !== 'dm') return;
    const { text, context } = task;
    if (text === '/cancel') { clear(); return 'Cleared the pending task edit.'; }
    if (/^\/apply\b/.test(text)) {
      if (!pending || pending.expires <= now() || text !== '/apply ' + pending.code) return 'No matching active edit. Please request a fresh draft.';
      const { before, changes, url } = pending;
      clear();
      try {
        const stillOwned = (await owned(api)).some(item => item.guid === before.guid);
        const latest = await load(before.guid);
        if (!stillOwned || ['summary','description','updated_at'].some(key => latest[key] !== before[key])) {
          return 'Task changed. Please request a fresh draft.';
        }
        await api(write, 'PATCH', '/task/v2/tasks/' + before.guid, {}, { task: changes, update_fields: Object.keys(changes) });
        const saved = await load(before.guid);
        if (Object.keys(changes).some(k => changes[k] !== saved[k])) throw Error('Not verified');
        return 'Updated and verified your task.\n' + url;
      } catch { return 'I could not verify the update. Check the task before retrying.\n' + url; }
    }
    if (!context.quotedMail || !/(?:\btasks?\b|任务|待办)/i.test(text) ||
        !/add|include|append|edit|updat|renam|correct|spell|补充|加入|修改|更新|添加|改名/i.test(text)) return;
    clear();
    if (![read, write].every(scope => scopes.includes(scope))) {
      context.taskAccess = 'Draft only. Task reading and editing are not configured.';
      return;
    }
    try { return await prepare(task); }
    catch { context.taskAccess = 'Draft only. Could not verify task access or generate an edit.'; }
  }
  return { handle, clear };
}
module.exports = { preview, getQuote, userApi, choose, taskFlow };
