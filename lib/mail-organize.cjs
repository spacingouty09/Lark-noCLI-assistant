'use strict';

const { listScope, bodyScope } = require('./mail.cjs');
const modify = 'mail:user_mailbox.message:modify';
const box = '/mail/v1/user_mailboxes/me';

// Trashing, deleting and recalling are in guarded-tools.cjs. Sending is not offered.
function organizeTools(z, add) {
  const mailId = z.string().regex(/^[a-zA-Z0-9_+-][a-zA-Z0-9_+/-]{0,1023}={0,2}$/);
  const confirm = z.literal(true).describe('Only after the user authorizes this change.');
  const page = { page_token: z.string().min(1).optional() };
  const words = z.array(z.string().min(1).max(200)).min(1).max(20).optional();
  const time = z.string().datetime({ offset: true }).optional();
  const path = id => '/' + encodeURIComponent(id);
  const get = (api, route, params) => api('GET', box + route, undefined, params);

  add('mail.v1.message.search', listScope, false,
    'Search your mailbox by words, sender, recipient, subject, folder, label, date, unread or attachment. Use the returned message_biz_id with mail_v1_message_get.',
    { query: z.string().max(50).optional(), from: words, to: words, cc: words, subject: z.string().min(1).max(200).optional(),
      folder: words.describe('Such as inbox, sent or archive.'), label: words, unread: z.boolean().optional(), has_attachment: z.boolean().optional(),
      after: time, before: time, page_size: z.number().int().min(1).max(15).default(15), ...page }, ({ api }, a) => {
      const filter = Object.fromEntries(Object.entries({ from: a.from, to: a.to, cc: a.cc, subject: a.subject, folder: a.folder,
        label: a.label, is_unread: a.unread, has_attachment: a.has_attachment,
        create_time: a.after || a.before ? { start_time: a.after, end_time: a.before } : undefined }).filter(([, v]) => v !== undefined));
      if (!a.query && !Object.keys(filter).length) throw Error('Supply a query or a filter.');
      return api('POST', box + '/search', { query: a.query, ...(Object.keys(filter).length && { filter }) },
        { page_size: a.page_size, page_token: a.page_token });
    });
  add('mail.v1.thread.browse', listScope, false, 'List conversations in one folder or with one label. Read one with mail_v1_thread_list.',
    { folder_id: z.string().min(1).max(512).optional(), label_id: z.string().min(1).max(512).optional(), only_unread: z.boolean().optional(),
      page_size: z.number().int().min(1).max(20).default(10), ...page }, ({ api }, a) => {
      if (a.folder_id && a.label_id) throw Error('Supply folder_id or label_id, not both.');
      return get(api, '/threads', a.label_id ? a : { ...a, folder_id: a.folder_id || 'INBOX' });
    });
  add('mail.v1.label.list', listScope, false, 'List your mail labels with their IDs, colors and unread counts.', {},
    ({ api }) => get(api, '/labels'));
  add('mail.v1.message.delivery', listScope, false,
    'Check delivery of an email you sent for each recipient, or the progress of a recall you already started in Lark.',
    { message_id: mailId, report: z.enum(['delivery', 'recall']).default('delivery') },
    ({ api }, a) => get(api, '/messages' + path(a.message_id) + (a.report === 'recall' ? '/recall' : '/send_status')));
  add('mail.v1.attachment.links', [listScope, bodyScope], false,
    'Get temporary download links for an email\'s attachments. Keep the links private, and do not open files unless the user asks.',
    { message_id: mailId, filename: z.string().min(1).max(255).optional().describe('Only this attachment.') }, async ({ api }, a) => {
      const route = '/messages' + path(a.message_id);
      const { message } = await get(api, route, { format: 'full' });
      const files = (message?.attachments || []).filter(f => f.id && (!a.filename || f.filename === a.filename));
      if (!files.length) throw Error('No matching attachment.');
      if (files.length > 20) throw Error('Name one attachment. This email has more than 20.');
      const links = await get(api, route + '/attachments/download_url', { attachment_ids: files.map(f => f.id) });
      const byId = new Map((links.download_urls || []).map(l => [l.attachment_id, l.download_url]));
      return { attachments: files.map(f => ({ filename: f.filename, size: f.size, is_inline: f.is_inline, download_url: byId.get(f.id) ?? null })) };
    });
  add('mail.v1.template.list', listScope, false, 'List your email templates, or read one in full by template_id.',
    { template_id: mailId.optional() }, ({ api }, a) => get(api, '/templates' + (a.template_id ? path(a.template_id) : '')));

  const labels = z.array(z.string().min(1).max(512)).min(1).max(20).optional();
  add('mail.v1.message.organize', modify, true,
    'Label, flag, mark read or unread, archive or move up to 20 emails or conversations. UNREAD and FLAGGED are labels, so remove UNREAD to mark as read. For the trash use mail_v1_message_trash.',
    { message_ids: z.array(mailId).min(1).max(20).optional(), thread_ids: z.array(mailId).min(1).max(20).optional(),
      add_labels: labels, remove_labels: labels, move_to: z.string().min(1).max(512).optional().describe('INBOX, ARCHIVED, SPAM or a custom folder ID.'), confirm },
    ({ api }, a) => {
      if (Boolean(a.message_ids) === Boolean(a.thread_ids)) throw Error('Supply either message_ids or thread_ids.');
      if (!a.add_labels && !a.remove_labels && !a.move_to) throw Error('Supply a label or folder change.');
      const system = s => /^(unread|important|other|flagged)$/i.test(s) ? s.toUpperCase() : s;
      const add_label_ids = a.add_labels?.map(system), remove_label_ids = a.remove_labels?.map(system);
      if ([...add_label_ids || [], ...remove_label_ids || [], a.move_to || ''].some(s => /^(trash|read_receipt_request)$/i.test(s.trim())))
        throw Error('Use mail_v1_message_trash for the trash. Read receipts are not supported.');
      if (add_label_ids?.some(l => remove_label_ids?.includes(l))) throw Error('A label cannot be both added and removed.');
      const folder = a.move_to && /^(inbox|archived|spam)$/i.test(a.move_to) ? a.move_to.toUpperCase() : a.move_to;
      return api('POST', box + (a.message_ids ? '/messages' : '/threads') + '/batch_modify',
        { ...(a.message_ids ? { message_ids: a.message_ids } : { thread_ids: a.thread_ids }), add_label_ids, remove_label_ids, add_folder: folder });
    });
  add('mail.v1.label.save', modify, true, 'Create a mail label, or rename or recolor one by label_id.',
    { label_id: mailId.optional(), name: z.string().trim().min(1).max(255).optional(),
      color: z.string().regex(/^[a-z_]{3,20}$/).optional().describe('Such as blue, indigo, purple or violet.'), confirm }, ({ api }, a) => {
      if (!a.name && (!a.label_id || !a.color)) throw Error('Supply a name, or a label_id and color.');
      const label = { name: a.name, background_color: a.color };
      return a.label_id ? api('PATCH', box + '/labels' + path(a.label_id), { label }) : api('POST', box + '/labels', { label });
    });
  const address = z.array(z.strictObject({ mail_address: z.string().email().max(254), name: z.string().max(200).optional() })).max(50).optional();
  add('mail.v1.template.save', [listScope, modify], true,
    'Create an email template, or change the supplied fields of one by template_id. Saves only, and never emails anyone.',
    { template_id: mailId.optional(), name: z.string().trim().min(1).max(100).optional(), subject: z.string().max(1000).optional(),
      body: z.string().min(1).max(500000).optional(), html: z.boolean().optional().describe('True if body is HTML. Default false for a new body.'),
      to: address, cc: address, bcc: address, confirm }, async ({ api }, a) => {
      const change = Object.fromEntries(Object.entries({ name: a.name, subject: a.subject, template_content: a.body,
        tos: a.to, ccs: a.cc, bccs: a.bcc }).filter(([, v]) => v !== undefined));
      if (a.body !== undefined) change.is_plain_text_mode = !a.html;
      if (!Object.keys(change).length) throw Error('Supply at least one change.');
      if (!a.template_id) {
        if (!a.name || !a.body) throw Error('A new template needs a name and body.');
        return api('POST', box + '/templates', { template: change });
      }
      // Lark replaces the whole template, so keep the fields the user did not change.
      const { template } = await get(api, '/templates' + path(a.template_id));
      if (!template?.name) throw Error('Template unavailable.');
      const { template_id, create_time, ...current } = template;
      return api('PUT', box + '/templates' + path(a.template_id), { template: { ...current, ...change } });
    });
}

module.exports = { organizeTools };
