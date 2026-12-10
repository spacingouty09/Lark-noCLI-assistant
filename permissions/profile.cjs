'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const catalog = require('./catalog');

function readProfile(file) {
  if (!path.isAbsolute(file)) throw new Error('LARK_SCOPE_FILE must be an absolute path.');
  const { scopes } = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const identity of ['user', 'tenant']) {
    if (!Array.isArray(scopes?.[identity])) throw new Error('Expected user and tenant arrays in the scope file.');
    const allowed = new Set(catalog.filter(row => row.identities.includes(identity) && !row.tags.includes('offline')).map(row => row.id));
    if (scopes[identity].some(scope => !allowed.has(scope))) {
      throw new Error('The scope file contains an unavailable or invalid ' + identity + ' permission.');
    }
  }
  const user = [...new Set(scopes.user)].sort();
  if (!user.length) throw new Error('Select at least one user permission for the personal connector.');
  return user;
}

function isolateProfile(authConfig, app, scopes) {
  // The upstream stdio server otherwise reuses the last user grant for this App ID.
  const key = crypto.createHash('sha256').update(JSON.stringify([app, scopes])).digest('hex');
  authConfig.STORAGE_DIR = path.join(authConfig.STORAGE_DIR, 'permission-profiles', key);
}

module.exports = { readProfile, isolateProfile };
