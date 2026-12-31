'use strict';

const os = require('node:os');
const path = require('node:path');

const DOMAINS = { lark: 'https://open.larksuite.com', feishu: 'https://open.feishu.cn' };
const DEFAULT_PORT = 16387;

function parseDomain(value) {
  const text = (value || '').trim();
  if (!text) return DOMAINS.lark;
  if (DOMAINS[text.toLowerCase()]) return DOMAINS[text.toLowerCase()];
  let url;
  try {
    url = new URL(text);
  } catch {
    url = undefined;
  }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Set LARK_DOMAIN to lark, feishu, or an https:// origin such as https://open.feishu.cn.');
  }
  return url.origin;
}

function parsePort(value) {
  const text = (value || '').trim();
  if (!text) return DEFAULT_PORT;
  const port = /^\d{4,5}$/.test(text) ? Number(text) : NaN;
  if (!(port >= 1024 && port <= 65535)) throw new Error('Set LARK_OAUTH_PORT to a port from 1024 to 65535.');
  return port;
}

function parseDownloadDir(value, home = os.homedir()) {
  const text = (value || '').trim();
  if (!text) return path.join(home, 'Documents', 'Codex', 'Lark Downloads');
  const expanded = text === '~' ? home : text.startsWith('~/') ? path.join(home, text.slice(2)) : text;
  if (!path.isAbsolute(expanded)) throw new Error('Set LARK_DOWNLOAD_DIR to an absolute path.');
  return path.resolve(expanded);
}

function parseFlag(name, value) {
  const text = (value || '').trim().toLowerCase();
  if (['', '0', 'false', 'no', 'off'].includes(text)) return false;
  if (['1', 'true', 'yes', 'on'].includes(text)) return true;
  throw new Error('Set ' + name + ' to 1 or 0.');
}

// Tools grouped by app, for clients that load every tool at once.
const GROUPS = { docs: ['docx', 'ccm'], drive: ['drive', 'search.v2.docWiki'], wiki: ['wiki'], base: ['bitable'], boards: ['board'],
  chat: ['im', 'search.v2.message'], mail: ['mail'], sheets: ['sheets'], tasks: ['task'], mindnotes: ['mindnote'] };

function parseGroups(value) {
  const names = [...new Set((value || '').toLowerCase().split(/[\s,]+/).filter(Boolean))];
  if (names.some(name => !Object.hasOwn(GROUPS, name)))
    throw new Error('Set LARK_TOOL_GROUPS to a comma-separated list of ' + Object.keys(GROUPS).join(', ') + '.');
  return names;
}

const inGroups = (tool, groups) => !groups?.length ||
  groups.some(group => GROUPS[group].some(prefix => tool.startsWith(prefix + '.')));

function readSettings(env = process.env) {
  const app = (env.LARK_APP_ID || '').trim();
  if (!/^cli_[a-zA-Z0-9]+$/.test(app)) throw new Error('Set LARK_APP_ID to your internal Lark app ID.');
  return {
    app,
    domain: parseDomain(env.LARK_DOMAIN),
    port: parsePort(env.LARK_OAUTH_PORT),
    downloadDir: parseDownloadDir(env.LARK_DOWNLOAD_DIR),
    readOnly: parseFlag('LARK_READONLY', env.LARK_READONLY),
    groups: parseGroups(env.LARK_TOOL_GROUPS),
  };
}

module.exports = { DOMAINS, DEFAULT_PORT, parseDomain, parsePort, parseDownloadDir, parseFlag, parseGroups, inGroups, GROUPS, readSettings };
