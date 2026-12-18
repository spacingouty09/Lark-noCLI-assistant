'use strict';

const path = require('node:path');

const MAX_ERROR_BYTES = 64 * 1024;
const MAX_NAME_BYTES = 200;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

function truncateBytes(text, max) {
  let out = '';
  for (const char of text) {
    if (Buffer.byteLength(out + char) > max) break;
    out += char;
  }
  return out;
}

// A single safe file name: no folders, control or reserved characters, or leading dots.
function safeFilename(name) {
  let leaf = String(name || '').split(/[\\/]/).pop();
  leaf = leaf.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').replace(/[. ]+$/, '');
  if (!leaf) return 'download';
  leaf = leaf.replace(/^\.+/, '_');
  if (WINDOWS_RESERVED.test(leaf)) leaf = '_' + leaf;
  if (Buffer.byteLength(leaf) > MAX_NAME_BYTES) {
    const ext = path.extname(leaf);
    const keep = Buffer.byteLength(ext) <= 20 ? ext : '';
    leaf = truncateBytes(leaf.slice(0, leaf.length - keep.length), MAX_NAME_BYTES - Buffer.byteLength(keep)) + keep;
  }
  return leaf;
}

// Repeat array values (message_ids=a&message_ids=b), as the Lark API expects.
function repeatParams(params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of [].concat(value)) {
      if (item !== undefined && item !== null) query.append(key, String(item));
    }
  }
  return query.toString();
}

async function readBody(body) {
  if (body === undefined || body === null) return undefined;
  if (typeof body[Symbol.asyncIterator] === 'function' && typeof body.on === 'function') {
    const chunks = [];
    let size = 0;
    for await (const chunk of body) {
      const buffer = Buffer.from(chunk);
      chunks.push(buffer.subarray(0, MAX_ERROR_BYTES - size));
      size += buffer.length;
      if (size >= MAX_ERROR_BYTES) break;
    }
    body = Buffer.concat(chunks);
  }
  if (body instanceof ArrayBuffer) body = Buffer.from(body);
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return body.trim() ? { msg: body.slice(0, 2000) } : undefined;
    }
  }
  return body;
}

// Turn a thrown SDK/HTTP error into an MCP tool error that keeps Lark's code and msg.
// Upstream lark-mcp reads `code` from this text to offer a fresh sign-in link.
async function errorResult(error) {
  let detail;
  try {
    detail = await readBody(error?.response?.data);
  } catch {
    detail = undefined;
  }
  if (!detail || typeof detail !== 'object') {
    detail = { msg: error?.message || String(error) };
    if (error?.response?.status) detail.http_status = error.response.status;
  }
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(detail) }] };
}

module.exports = { safeFilename, repeatParams, readBody, errorResult };
