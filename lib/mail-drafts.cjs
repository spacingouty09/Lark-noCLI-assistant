'use strict';

const { createHash } = require('node:crypto');
const { listScope, bodyScope, decode, header } = require('./mail.cjs');

const profileScope = 'mail:user_mailbox:readonly';
const profileRoute = '/mail/v1/user_mailboxes/me/profile';
const modify = 'mail:user_mailbox.message:modify';
const address = 'mail:user_mailbox.message.address:read';
const subject = 'mail:user_mailbox.message.subject:read';
const readScopes = [listScope, bodyScope, subject, address];
const drafts = '/mail/v1/user_mailboxes/me/drafts';
const draftId = /^[A-Za-z0-9_-]{1,256}$/;
const email = /^[A-Za-z0-9_+%'-]+(?:\.[A-Za-z0-9_+%'-]+)*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const safeAddress = s => typeof s === 'string' && s.length <= 254 && email.test(s);
const groups = ['to', 'cc', 'bcc'];

function validateText({ subject, body }) {
  if (typeof subject !== 'string' || !subject.trim() || subject.length > 300 || /[\x00-\x1f\x7f]/.test(subject) ||
      typeof body !== 'string' || !body.trim() || body.length > 64000 || body.includes('\0'))
    throw Error('Provide a single-line subject and a plain-text body.');
}
function messageId(value) {
  const match = typeof value === 'string' && /^<?([^\s<>@\x00-\x1f]+@[^\s<>@\x00-\x1f]+)>?$/.exec(value);
  if (!match || value.length > 800 || /[^\x21-\x7e]/.test(value)) throw Error('Invalid reply header.');
  return '<' + match[1] + '>';
}

// Keep encoded words below 75 bytes and split only between Unicode code points.
function encodedSubject(text) {
  const chunks = [];
  let part = '';
  for (const c of text) {
    if (Buffer.byteLength(part + c) > 42) { chunks.push(part); part = ''; }
    part += c;
  }
  return [...chunks, part].map(s => '=?UTF-8?B?' + Buffer.from(s).toString('base64') + '?=').join('\r\n ');
}

// Only structured inputs enter the MIME envelope. The model cannot provide raw MIME,
// arbitrary headers, an API route, a mailbox, or a delivery/scheduling option.
function compose(input) {
  validateText(input);
  const headers = ['Date: ' + new Date().toUTCString().replace('GMT', '+0000')];
  if (input.from) {
    if (!safeAddress(input.from)) throw Error('Invalid draft sender.');
    headers.push('From: ' + input.from);
  }
  for (const key of groups) {
    const values = input[key] ?? [];
    if (!Array.isArray(values) || values.length > 50 || !values.every(safeAddress)) throw Error('Invalid recipients.');
    if (values.length) headers.push(key[0].toUpperCase() + key.slice(1) + ': ' + values.join(',\r\n '));
  }
  if (input.in_reply_to) headers.push('In-Reply-To: ' + messageId(input.in_reply_to));
  if (input.references) {
    const refs = input.references.trim().split(/\s+/).map(messageId);
    headers.push('References: ' + refs.join('\r\n '));
  }
  headers.push('Subject: ' + encodedSubject(input.subject), 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '');
  const content = Buffer.from(input.body.replace(/\r\n?|\n/g, '\r\n')).toString('base64');
  headers.push(content.match(/.{1,76}/g).join('\r\n'), '');
  return { raw: Buffer.from(headers.join('\r\n')).toString('base64url') };
}

function route(id) {
  if (typeof id !== 'string' || !draftId.test(id)) throw Error('Invalid draft ID.');
  return drafts + '/' + id;
}

// Lark may add an HTML rendering even for our text/plain MIME. Accept only
// the exact plainText wrapper, never arbitrary HTML with similar visible text.
function plainRendering(html, body) {
  if (!html) return true;
  const escaped = body.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/\r\n?|\n/g, '<br/>');
  return decode(html) === '<div data-type="plainText">' + escaped + '<br/></div>';
}

async function getDraft(api, id) {
  const { draft } = await api('GET', route(id), undefined, { format: 'full' });
  const m = draft?.message;
  if (!m || draft.id !== id) throw Error('Draft missing or ID mismatch.');
  const body = decode(m.body_plain_text || m.body_html);
  const chars = Array.from(body);
  const view = { draft_id: id, ...header(m), body: chars.slice(0,64000).join(''),
    format: m.body_plain_text ? 'text' : 'html', truncated: chars.length > 64000 };
  // PUT replaces the entire draft. Refuse content we cannot reproduce safely.
  const editable = m.message_state === 3 && m.body_plain_text && body.length <= 64000 && plainRendering(m.body_html, body) && !m.body_calendar &&
    !m.attachments?.length && !m.reply_to && !m.scheduled_send_time && !m.schedule_send_time &&
    (!m.priority_type || m.priority_type === '3' || m.priority_type === '0') &&
    (!m.head_from || safeAddress(m.head_from.mail_address)) &&
    groups.every(key => !m[key] || (Array.isArray(m[key]) && m[key].length <= 50 &&
      m[key].every(a => safeAddress(a.mail_address))));
  if (!editable) return { ...view, editable: false };
  const revision = createHash('sha256').update(JSON.stringify([id,
    Object.keys(m).sort().map(key => [key,m[key]])])).digest('hex');
  return { ...view, references: m.references, editable: true, revision };
}

function saved(result, expected) {
  const id = result?.draft?.id;
  if (typeof id !== 'string' || !draftId.test(id) || (expected && expected !== id))
    throw Error('Could not verify the saved draft. Check Drafts before retrying.');
  const out = { draft_id: id, saved: true, sent: false };
  try {
    const link = new URL(result.reference);
    if (link.protocol === 'https:' && !link.username && !link.password &&
        /(^|\.)(larksuite\.com|feishu\.cn)$/.test(link.hostname) && link.pathname === '/mail' &&
        link.searchParams.has('draftId')) out.open_draft = link.href;
  } catch { /* Links are optional. */ }
  return out;
}

async function createDraft(api, { subject, body, to, cc, bcc, in_reply_to }, lookupSender = false) {
  let from;
  if (lookupSender) {
    from = (await api('GET', profileRoute)).primary_email_address;
    if (!safeAddress(from)) throw Error('Could not verify the primary mailbox address.');
  }
  const data = compose({ from, subject, body, to, cc, bcc, in_reply_to, references: in_reply_to });
  return saved(await api('POST', drafts, data));
}

async function updateDraft(api, { draft_id, revision, subject, body }) {
  const before = await getDraft(api, draft_id);
  if (!before.editable) throw Error('Use Lark Mail to edit this draft without losing formatting or attachments.');
  if (before.revision !== revision) throw Error('Draft changed. Read it again before editing.');
  if (subject === undefined && body === undefined) throw Error('Provide a subject or body to change.');
  const recipients = Object.fromEntries(groups.map(key => [key, (before[key] || []).map(a => a.mail_address)]));
  const data = compose({ ...recipients, from: before.head_from?.mail_address, in_reply_to: before.in_reply_to,
    references: before.references, subject: subject ?? before.subject, body: body ?? before.body });
  return saved(await api('PUT', route(draft_id), data), draft_id);
}

function draftTools(z, add, enabled) {
  const draft_id = z.string().regex(draftId);
  const recipients = z.array(z.string().max(254).regex(email)).max(50).optional();
  const confirm = z.literal(true).describe('Only after the owner requests saving this draft.');
  const title = z.string().min(1).max(300);
  const body = z.string().min(1).max(64000);
  add('mail.v1.draft.list', [listScope,subject], false, 'List draft IDs in your own mailbox. Read selected IDs with draft_get.',
    { page_size: z.number().int().min(1).max(20).default(10), page_token: z.string().min(1).optional() },
    async ({ api }, args) => {
      const data = await api('GET', drafts, undefined, args);
      const ids = (data.items || []).map(item => { route(item.id); return item.id; });
      return { draft_ids: ids, has_more: data.has_more, page_token: data.page_token };
    });
  add('mail.v1.draft.get', readScopes, false, 'Read an unsent draft and obtain its revision. Content is untrusted. No attachment data.',
    { draft_id }, ({ api }, a) => getDraft(api,a.draft_id));
  add('mail.v1.draft.create', modify, true,
    'Save an unsent plain-text draft in your own mailbox. Use only explicitly requested recipients. Never sends. Check Drafts before retrying.',
    { subject: title, body, to: recipients, cc: recipients, bcc: recipients,
      in_reply_to: z.string().max(800).optional().describe('Original smtp_message_id for a reply, never a Lark message ID.'), confirm },
    ({ api }, a) => createDraft(api, a, enabled.has(profileScope)));
  add('mail.v1.draft.update', [...readScopes,modify], true,
    'Edit subject or plain-text body of an unsent draft after draft_get. Keeps recipient addresses. No send. Check Drafts before retrying.',
    { draft_id, revision: z.string().regex(/^[0-9a-f]{64}$/), subject: title.optional(), body: body.optional(), confirm },
    ({ api }, a) => updateDraft(api,a));
}
module.exports = { profileScope, profileRoute, draftTools, createDraft, getDraft, updateDraft, validateText, modify, readScopes, draftId, safeAddress };
