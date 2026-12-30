'use strict';

const fs = require('node:fs');
const path = require('node:path');
const MAX_SINGLE = 20 * 1024 * 1024;

class UploadError extends Error {}

async function readBlock(file, start, length) {
  const bytes = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(bytes, offset, length - offset, start + offset);
    if (!bytesRead) throw new UploadError('The local file changed during upload.');
    offset += bytesRead;
  }
  return bytes;
}

// The SDK merges plain objects before passing them to Axios. Build FormData
// after that merge so the file part has a filename and the proper boundary.
function multipart({ file, ...fields }) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, String(value));
  body.append('file', new Blob([file]), 'upload.bin');
  return body;
}

async function upload(client, auth, handle, metadata, resource = 'files', options = {}) {
  async function send(action, data) {
    const request = {
      method: 'POST', url: '/open-apis/drive/v1/' + resource + '/' + action,
      maxRedirects: 0, data,
    };
    if (data.file) {
      request.headers = { 'Content-Type': 'multipart/form-data' };
      request.transformRequest = [multipart];
    }
    const dispatch = () => client.request(request, auth);
    const result = options.send ? await options.send(action, dispatch, data) : await dispatch();
    if (result?.code !== 0) {
      const code = Number.isInteger(result?.code) ? ' (' + result.code + ')' : '';
      throw new UploadError('Lark rejected ' + action + code + '. Check upload authorization and folder access.');
    }
    return result.data;
  }

  const { size } = metadata;
  if (size <= MAX_SINGLE) {
    return send('upload_all', { ...metadata, file: await readBlock(handle, 0, size) });
  }
  const { upload_id, block_size, block_num } = options.resume || await send('upload_prepare', metadata) || {};
  if (typeof upload_id !== 'string' || !upload_id || !Number.isSafeInteger(block_size) ||
      block_size < 1 || block_size > MAX_SINGLE || block_num !== Math.ceil(size / block_size)) {
    throw new UploadError('Lark returned invalid upload block information.');
  }
  const progress = { upload_id, block_size, block_num, next: options.resume?.next ?? 0 };
  if (!Number.isSafeInteger(progress.next) || progress.next < 0 || progress.next > block_num)
    throw new UploadError('Invalid next upload block.');
  await options.save?.(progress);
  for (let seq = progress.next; seq < block_num; seq++) {
    const position = seq * block_size;
    const length = Math.min(block_size, size - position);
    const file = await readBlock(handle, position, length);
    await send('upload_part', { upload_id, seq, size: length, file });
    await options.save?.({...progress, next: seq+1});
  }
  return send('upload_finish', { upload_id, block_num });
}

// replace saves the local file as a new version of an existing Drive file.
function makeUploadTool(sdk, z, media = false, replace = false) {
  const filename = z.string().min(1).max(255).regex(/^[^/\\\x00-\x1f]+$/)
    .refine(name => !['.', '..', ''].includes(name.trim()));
  const schema = {
    file_path: z.string().refine(path.isAbsolute).describe('Absolute path of the local file the user chose.'),
    ...(media ? {
      parent_type: z.enum(['docx_image', 'docx_file', 'doc_image', 'doc_file', 'sheet_image',
        'sheet_file', 'bitable_image', 'bitable_file', 'whiteboard', 'comment_image',
        'slide_img', 'slide_file', 'ccm_import_open']),
      parent_node: z.string().regex(/^[A-Za-z0-9_-]+$/).optional()
        .describe('Destination document or block token. Omit only for ccm_import_open.'),
      extra: z.string().max(4096).optional().describe('Lark upload metadata as JSON, e.g. import file extension or drive_route_token.'),
    } : replace ? {
      file_token: z.string().regex(/^[A-Za-z0-9_-]+$/).describe('Existing uploaded Drive file. Lark Docs, Sheets and Bases are not supported.'),
      confirm: z.literal(true).describe('Only after the user authorizes replacing this file.'),
    } : {
      folder_token: z.string().regex(/^[A-Za-z0-9_-]+$/).optional().describe('Destination folder token. Omit for My Space root.'),
    }),
    filename: filename.optional().describe('Optional new filename in Drive, including extension.'),
  };
  return {
    name: media ? 'drive.v1.media.upload' : replace ? 'drive.v1.file.replace' : 'drive.v1.file.upload', project: 'drive', accessTokens: ['user'], schema,
    description: media ? 'Upload a user-selected local file as document media or import input. Returns a media token, without inserting a block. For imports use parent_type ccm_import_open and extra with obj_type and file_extension.' :
      replace ? 'Save a local file of up to 20 MB as the new version of an existing Drive file. The link and access stay the same. The file takes the new filename. Older versions stay in drive_v1_file_versions.' :
      'Upload one local file to Lark Drive as the signed-in user. Only use a file and destination explicitly requested by the user. Files may inherit folder access.',
    async customHandler(client, args, { userAccessToken } = {}) {
      let handle;
      try {
        if (!userAccessToken) throw new UploadError('Sign in to Lark with upload access first.');
        const input = z.object(schema).safeParse(args);
        if (!input.success) throw new UploadError('Check the absolute file path, folder token and filename.');
        const { file_path, folder_token, file_token } = input.data;
        const file_name = input.data.filename ?? path.basename(file_path);
        if (!filename.safeParse(file_name).success) throw new UploadError('Choose a valid filename.');
        const flags = fs.constants;
        handle = await fs.promises.open(file_path, flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK);
        const stat = await handle.stat();
        if (!stat.isFile() || !stat.size) throw new UploadError('Choose a nonempty regular file.');
        if (replace && stat.size > MAX_SINGLE) throw new UploadError('Replace files of at most 20 MB.');
        const { parent_type, parent_node, extra } = input.data;
        if (media && parent_type !== 'ccm_import_open' && !parent_node) throw new UploadError('Missing media destination.');
        if (extra) JSON.parse(extra);
        const metadata = { file_name, size: stat.size, ...(media
          ? { parent_type, parent_node: parent_node || '', ...(extra && { extra }) }
          : { parent_type: 'explorer', parent_node: folder_token || '', ...(replace && { file_token }) }) };
        const result = await upload(client, sdk.withUserAccessToken(userAccessToken), handle, metadata, media ? 'medias' : 'files');
        if (!result?.file_token) throw new UploadError('Missing file token. Check Drive before retrying.');
        const text = JSON.stringify({ file_token: result.file_token, file_name, size: stat.size });
        return { content: [{ type: 'text', text }] };
      } catch (error) {
        // Never return raw SDK errors, which can include Authorization and file bytes.
        const text = error instanceof UploadError ? error.message :
          'Upload failed. Check the local file, Lark authorization and destination before retrying.';
        return { isError: true, content: [{ type: 'text', text }] };
      } finally {
        await handle?.close();
      }
    },
  };
}

module.exports = { makeUploadTool, upload };
