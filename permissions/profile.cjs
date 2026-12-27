'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const catalog = require('./catalog');

function readProfile(file, { warn = message => console.error(message) } = {}) {
  if (!path.isAbsolute(file)) throw new Error('LARK_SCOPE_FILE must be an absolute path.');
  const { scopes } = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const identity of ['user', 'tenant']) {
    if (!Array.isArray(scopes?.[identity])) throw new Error('Expected user and tenant arrays in the scope file.');
    const allowed = new Set(catalog.filter(row => row.identities.includes(identity) && !row.tags.includes('offline')).map(row => row.id));
    if (scopes[identity].some(scope => !allowed.has(scope))) {
      throw new Error('The scope file contains an unavailable or invalid ' + identity + ' permission.');
    }
  }
  if (scopes.tenant.length) warn('Tenant permissions in the export are ignored by this user-only connector.');
  const user = [...new Set(scopes.user)].sort();
  if (user.includes('mail:user_mailbox.message:send')) throw Error('Email sending is disabled. Remove the Mail send permission from this profile.');
  if (!user.length) throw new Error('Select at least one user permission for the personal connector.');
  if (!user.includes('offline_access')) {
    warn('Warning: LARK_SCOPE_FILE has no offline_access, so each Lark sign-in lasts about 2 hours and cannot refresh.');
  }
  return user;
}

function isolateProfile(authConfig, app, scopes) {
  // The upstream stdio server otherwise reuses the last user grant for this App ID.
  const key = crypto.createHash('sha256').update(JSON.stringify([app, scopes])).digest('hex');
  authConfig.STORAGE_DIR = path.join(authConfig.STORAGE_DIR, 'permission-profiles', key);
}

module.exports = { readProfile, isolateProfile };
