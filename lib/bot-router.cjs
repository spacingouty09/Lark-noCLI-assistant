'use strict';

const { createHash } = require('node:crypto');

const { preview, getQuote, taskFlow } = require('./bot-mail.cjs');
const { draftFlow, command } = require('./bot-drafts.cjs');
const IM = 'im.message.receive_v1';
const COMMENT = 'drive.notice.comment_add_v1';
const hash = id => createHash('sha256').update(id).digest('hex').slice(0, 32);

function plainMessage(m, bot) {
  let body;
  try { body = JSON.parse(m.content); } catch { return ''; }
  let text = '';
  if (m.message_type === 'text' && typeof body?.text === 'string') text = body.text;
  if (m.message_type === 'post' && Array.isArray(body?.content)) {
    text = [body.title, ...body.content.map(row => row.map(e =>
      e.tag === 'text' ? e.text : e.tag === 'a' ? [e.text, e.href].join(' ') : ''
    ).join(''))].filter(Boolean).join('\n');
  }
  for (const mention of m.mentions || []) {
    if (mention.id?.open_id === bot && mention.key) text = text.replaceAll(mention.key, '');
  }
  return text.trim();
}

// SDK dispatch merges the v2 event header into the payload. Ignore lookalike
// display names, forwarded text and mentions of other bots.
function classify(type, event, { app, bot, owner }) {
  if (!owner || !bot || !app || event?.app_id !== app) return;
  if (type === IM) {
    const { sender, message: m } = event;
    if (sender?.sender_type !== 'user' || sender.sender_id?.open_id !== owner || !m?.message_id) return;
    const direct = m.chat_type === 'p2p';
    if (!direct && !(m.chat_type === 'group' && m.mentions?.some(e => e.id?.open_id === bot))) return;
    const context = direct ? {} : { chat_id: m.chat_id, message_id: m.message_id };
    if (direct && m.parent_id) Object.assign(context, { parent_id: m.parent_id, chat_id: m.chat_id });
    if (direct && m.message_type === 'interactive') {
      // Never interpret a card as a standalone instruction.
      if (!preview(m.content)) return;
      context.mailCard = true;
    }
    return { id: hash('message:' + m.message_id), source: direct ? 'dm' : 'group',
      text: plainMessage(m, bot), context };
  }
  if (type !== COMMENT) return;
  const meta = event.notice_meta;
  if (event.is_mentioned !== true || meta?.from_user_id?.open_id !== owner ||
      (meta.to_user_id?.open_id && meta.to_user_id.open_id !== bot) ||
      (meta.notice_type === 'add_reply' && !event.reply_id) || !meta.file_token || !event.comment_id || !['add_comment','add_reply'].includes(meta.notice_type)) return;
  const context = { file_token: meta.file_token, file_type: meta.file_type,
    comment_id: event.comment_id, reply_id: event.reply_id };
  return { id: hash('comment:' + JSON.stringify(context)), source: 'comment', context };
}

async function readComment(client, ctx, owner) {
  const { file_token, file_type, comment_id, reply_id } = ctx;
  let page_token;
  for (let i = 0; i < 10; i++) {
    const result = await client.drive.v1.fileCommentReply.list({
      path: { file_token, comment_id }, params: { file_type, user_id_type: 'open_id', page_size: 50, page_token },
    });
    if (result.code !== 0 || !result.data) throw Error('Comment unavailable');
    const replies = result.data.items || [];
    const target = reply_id ? replies.find(r => r.reply_id === reply_id) : replies[0];
    if (target) {
      if (target.user_id !== owner) throw Error('Comment author mismatch');
      return (target.content?.elements || []).map(e => e.text_run?.text || e.docs_link?.url || '').join('').trim();
    }
    if (!reply_id || !result.data.has_more || !result.data.page_token) break;
    page_token = result.data.page_token;
  }
  throw Error('Comment missing');
}

// The only recipient comes from the local owner binding. No reply-to-chat,
// comment write API, or model-supplied recipient is accepted.
async function direct(client, owner, text, uuid) {
  if (!/^ou_[A-Za-z0-9_-]+$/.test(owner) || !text?.trim()) throw Error('Invalid direct message');
  const result = await client.im.v1.message.create({
    params: { receive_id_type: 'open_id' },
    data: { receive_id: owner, msg_type: 'text', uuid,
      content: JSON.stringify({ text: Array.from(text).slice(0, 6000).join('') }) },
  });
  if (result.code !== 0 || !result.data?.message_id) throw Error('Private delivery failed');
}

function router({ config, client, answer, api, draft, compose, now, save, seen = [], report = () => {} }) {
  const ids = new Set(seen);
  let tail = Promise.resolve();
  let pending = 0;
  const history = new Map();
  const edits = taskFlow({ api, scopes: config.scopes || [], draft, now });
  const mail = draftFlow({ api, scopes: config.scopes || [], compose, now });
  async function respond(task) {
    let output;
    const key = task.source === 'dm' ? 'dm' : task.source === 'group' ?
      task.context.chat_id : task.context.comment_id;
    const recent = history.get(key);
    try {
      if (task.source === 'comment') task.text = await readComment(client, task.context, config.owner);
      if (task.context.mailCard) output = 'I received a Lark Mail preview. Reply directly to the card with what you want me to do. The preview may be incomplete.';
      else if (!task.text) output = 'Please send a text question or add one after the @mention.';
      else if (task.text === '/reset') {
        history.clear();
        edits.clear();
        mail.clear();
        output = 'Cleared the bot’s conversation memory.';
      } else if (task.text.length > 12000) output = 'Please shorten your question to 12,000 characters.';
      else {
        if (task.source === 'dm' && task.context.parent_id && (!task.text.startsWith('/') || command.test(task.text))) {
          const { chat_id, parent_id } = task.context;
          try { task.context.quotedMail = await getQuote(api, config.owner, chat_id, parent_id, config.scopes); }
          catch { report('quote_read_failed'); }
          if (!task.context.quotedMail) task.context.quoteUnavailable = true;
        }
        output = await mail.handle(task);
        if (task.source === 'dm' && task.text === '/cancel') edits.clear();
        if (output === undefined) output = await edits.handle(task);
      }
      if (output === undefined) {
        const previous = !task.context.parent_id && recent && Date.now() - recent.time < 1800000 ? recent.turns : [];
        output = await answer({ ...task, previous });
        if (task.context.quotedMail?.partial && output?.trim())
          output = (task.context.quotedMail.body ? 'Truncated email body. ' : 'Partial email preview. ') + output;
        if (!output?.trim()) throw Error('Empty answer');
        history.delete(key);
        history.set(key, { time: Date.now(), turns: [...previous,
          { question: task.text.slice(0, 1600), answer: output.slice(0, 2400) }].slice(-3) });
        if (history.size > 32) history.delete(history.keys().next().value);
      }
    } catch {
      report(task.source === 'comment' && task.text === undefined ? 'comment_read_failed' : 'codex_failed');
      output = task.source === 'comment' && task.text === undefined
        ? 'I received your mention but could not read that comment. Check my access to the document or paste the question here.'
        : 'I could not get a response from Codex on your Mac. Please try again.';
    }
    const label = { dm: '', group: 'Group mention\n', comment: 'Document mention\n' }[task.source];
    await direct(client, config.owner, label + output, task.id);
    report('sent_' + task.source);
  }
  function receive(type, event) {
    const task = classify(type, event, config);
    if (!task || ids.has(task.id)) return;
    if (pending >= 20) throw Error('Queue full');
    ids.add(task.id);
    if (ids.size > 1500) ids.delete(ids.values().next().value);
    try { save([...ids]); } catch (e) { ids.delete(task.id); throw e; }
    pending++;
    report('received_' + task.source);
    // Acknowledge Lark promptly, independently of Codex latency.
    tail = tail.then(() => respond(task)).catch(() => {
      ids.delete(task.id);
      try { save([...ids]); } catch { /* Keep the queue usable on a storage error. */ }
      report('delivery_failed');
    }).finally(() => { pending--; });
  }
  return { receive, drain: () => tail };
}

module.exports = { IM, COMMENT, classify, readComment, direct, router };
