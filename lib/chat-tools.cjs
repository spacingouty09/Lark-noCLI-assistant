'use strict';

const chats = 'im:chat:read';
const read = 'im:message:readonly';
const messages = '/im/v1/messages/';
const { stream } = require('./file-tools.cjs');

// Reads only. Nothing here posts, reacts, pins or marks a message as read.
function chatTools(z, add, id, { download, downloadDir }) {
  const chat_id = z.string().regex(/^oc_[A-Za-z0-9_-]+$/);
  const message_id = z.string().regex(/^om_[A-Za-z0-9_-]+$/);
  const user_id = z.string().regex(/^ou_[A-Za-z0-9_-]+$/);
  const page = { page_size: z.number().int().min(1).max(50).default(20), page_token: z.string().optional() };
  add('im.v2.chat.search', chats, false, 'Find group chats you can see by name or member. Returns chat IDs.',
    { query: z.string().min(1).max(200).optional(), member_ids: z.array(user_id).min(1).max(50).optional(), ...page }, ({ api }, a) => {
      if (!a.query && !a.member_ids) throw Error('Supply a query or member_ids.');
      return api('POST', '/im/v2/chats/search', { query: a.query, ...(a.member_ids && { filter: { member_ids: a.member_ids } }) },
        { page_size: a.page_size, page_token: a.page_token });
    });
  add('im.v1.chat.mySettings', chats, false, 'Read your own mute settings for up to 50 chats, and your nickname when you ask about one chat.',
    { chat_ids: z.array(chat_id).min(1).max(50) }, async ({ api }, a) => {
      const settings = await api('POST', '/im/v1/chat_user_setting/batch_query', { chat_ids: a.chat_ids });
      return a.chat_ids.length > 1 ? settings : { ...settings, ...await api('GET', '/im/v1/chats/' + a.chat_ids[0] + '/nickname') };
    });
  add('im.v1.message.readStatus', read, false, 'Check whether you have read up to 50 messages. Does not mark them as read.',
    { message_ids: z.array(message_id).min(1).max(50) },
    ({ api }, a) => api('POST', messages + 'read_status', { message_ids: a.message_ids }));
  add('im.v1.message.readers', read, false, 'List who has read one message.', { message_id, ...page },
    ({ api }, { message_id: m, ...params }) => api('GET', messages + m + '/read_users', undefined, { user_id_type: 'open_id', ...params }));
  add('im.v1.message.reactions', 'im:message.reactions:read', false, 'List emoji reactions on up to 20 messages.',
    { message_ids: z.array(message_id).min(1).max(20), limit: z.number().int().min(1).max(50).default(10) },
    ({ api }, a) => api('POST', messages + 'reactions/batch_query',
      { queries: a.message_ids.map(m => ({ message_id: m })), page_size_per_message: a.limit }, { user_id_type: 'open_id' }));
  const time = z.string().regex(/^\d{13}$/).optional().describe('Unix milliseconds.');
  add('im.v1.pin.list', read, false, 'List pinned messages in a chat.', { chat_id, start_time: time, end_time: time, ...page },
    ({ api }, a) => api('GET', '/im/v1/pins', undefined, a));
  add('im.v1.message.download', read, false,
    'Save an image, file, audio or video from a chat message to a new local folder. Take the key from the message content.',
    { message_id, file_key: id, type: z.enum(['image', 'file']).describe('Use file for audio and video.'),
      filename: z.string().min(1).max(150).optional() },
    async ({ client, auth }, a) => download(await stream(client, auth, messages + a.message_id + '/resources/' + a.file_key, { type: a.type }),
      downloadDir, a.filename || (a.type === 'image' ? 'image' : 'attachment')));
  add('im.v1.file.folder', read, false, 'List the files inside a folder shared in a chat message.',
    { message_id, file_key: id, recursive: z.boolean().default(false) },
    ({ api }, a) => api('GET', '/im/v1/files/' + a.file_key + '/folder', undefined,
      { srcid: a.message_id, srctype: 'message', recursive: a.recursive }));
}

module.exports = { chatTools };
