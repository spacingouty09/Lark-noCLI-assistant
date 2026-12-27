'use strict';

const { randomBytes } = require('node:crypto');
const { profileScope, profileRoute, createDraft, getDraft, updateDraft, modify, readScopes, draftId, safeAddress, validateText } = require('./mail-drafts.cjs');

const command = /^\/draft(?:\s|$)/i;
const request = /^(?:please\s+)?(?:draft|compose|write)\s+(?:(?:me|a|an|the)\s+)*(?:e-?mail|reply|response)\b|^(?:请|帮我|请帮我)?(?:起草|草拟|写)(?:一封|一份|个)?(?:邮件|回复)/i;
const usage = 'DM /draft [to=name@example.com] instructions or /edit-draft ID instructions. I can only save a draft, never send email.';

function draftFlow({ api, scopes, compose, now = Date.now }) {
  let pending, timer;
  const clear = () => {
    clearTimeout(timer);
    pending = undefined;
  };
  const call = (method, url, data, params) => api(url === profileRoute ? profileScope : method === 'GET' ? readScopes : modify, method, url, params, data);
  async function handle({ source, text, context }) {
    if (source !== 'dm') return;
    if (text === '/cancel' && pending) {
      clear();
      return 'Cancelled the email draft preview.';
    }
    if (/^\/save-draft\b/.test(text)) {
      if (!pending || pending.expires <= now() || text !== '/save-draft ' + pending.code)
        return 'No matching active preview. Request a new email draft.';
      const { data } = pending;
      clear(); // Consume before the write. Never replay an ambiguous POST.
      try {
        const result = data.draft_id ? await updateDraft(call, data) : await createDraft(call, data, scopes.includes(profileScope));
        return ['Saved in Lark Mail Drafts. No email sent.', result.open_draft, 'Draft ID: ' + result.draft_id].filter(Boolean).join('\n');
      } catch {
        return 'Could not verify the save. Check Lark Mail Drafts before retrying. No email sent.';
      }
    }
    const edit = /^\/edit-draft(?:\s|$)/i.test(text);
    if (!edit && !command.test(text) && !request.test(text)) return;
    clear();
    if (!scopes.includes(modify)) return command.test(text) || edit
      ? 'Saving email drafts needs the new Mail permission and sign-in. I can still compose text in chat.' : undefined;
    if (context.quoteUnavailable && !edit) return 'I could not read the quoted Mail card. Reply directly to the card or start a fresh DM.';
    let old, instructions = text.replace(command,'').trim();
    const quote = edit ? undefined : context.quotedMail;
    let to = [], in_reply_to;
    if (edit) {
      const [,id,...words] = text.split(/\s+/);
      if (!id || !draftId.test(id) || !words.length) return usage;
      if (!readScopes.every(s => scopes.includes(s))) return 'Draft editing needs Mail read permissions.';
      try { old = await getDraft(call,id); } catch { return 'Could not read that draft. Check the ID and your Mail access.'; }
      if (!old.editable || old.body.length > 4000) return 'Please edit this long or complex draft directly in Lark Mail.';
      instructions = words.join(' ');
      to = (old.to || []).map(a => a.mail_address);
    } else {
      const explicit = /^to=(\S+)\s*/i.exec(instructions);
      if (explicit) {
        if (!safeAddress(explicit[1])) return usage;
        to = [explicit[1]];
        instructions = instructions.slice(explicit[0].length);
      } else if (quote?.replyAddress && safeAddress(quote.replyAddress)) {
        to = [quote.replyAddress];
        in_reply_to = quote.smtpMessageId;
      }
    }
    if (!instructions.trim()) return usage;
    try {
      // The isolated model only proposes text. Never accept recipients or control fields from its output.
      const { subject, body } = JSON.parse(await compose({ text: instructions, quotedMail: quote,
        existingDraft: old && { subject: old.subject, body: old.body } }));
      validateText({subject,body});
      const data = old ? { draft_id: old.draft_id, revision: old.revision, subject, body }
        : { subject, body, to, in_reply_to };
      const code = randomBytes(5).toString('hex');
      const lines = [old ? 'Edit draft ' + old.draft_id : 'New email draft',
        quote?.partial && 'Based on a partial email. Check the missing context.',
        'To: ' + (to.join(', ') || '(blank, add in Lark Mail)'),
        ...['cc','bcc'].filter(k => old?.[k]?.length).map(k => k + ': ' + old[k].map(a=>a.mail_address).join(', ')),
        'Subject: ' + subject, '', body, '', 'DM /save-draft ' + code + ' within 10 minutes to save only, or /cancel.'];
      const preview = lines.filter(l => typeof l === 'string').join('\n');
      if (preview.length > 5800) return 'This draft is too long to preview safely. Request a shorter version.';
      pending = { data, code, expires: now() + 600000 };
      timer = setTimeout(clear, 600000);
      timer.unref();
      return preview;
    } catch { return 'Could not prepare a plain-text email preview. No changes saved.'; }
  }
  return { clear, handle };
}
module.exports = { draftFlow, command };
