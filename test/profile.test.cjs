'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProfile, isolateProfile } = require('../permissions/profile.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lark-profile-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

function write(name, scopes) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify({ scopes }));
  return file;
}

test('reads, de-duplicates and sorts user scopes', () => {
  const warnings = [];
  const file = write('ok.json', { user: ['wiki:space:read', 'offline_access', 'wiki:space:read'], tenant: [] });
  assert.deepEqual(readProfile(file, { warn: w => warnings.push(w) }), ['offline_access', 'wiki:space:read']);
  assert.deepEqual(warnings, []);
});

test('warns when offline_access is missing', () => {
  const warnings = [];
  readProfile(write('no-offline.json', { user: ['wiki:space:read'], tenant: [] }), { warn: w => warnings.push(w) });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /offline_access/);
});

test('rejects relative paths, unknown scopes and empty selections', () => {
  assert.throws(() => readProfile('scopes.json'), /absolute/);
  assert.throws(() => readProfile(write('bad.json', { user: ['not:a:scope'], tenant: [] })), /invalid user/);
  assert.throws(() => readProfile(write('shape.json', { user: [] })), /user and tenant arrays/);
  assert.throws(() => readProfile(write('empty.json', { user: [], tenant: [] })), /at least one/);
});

test('isolateProfile gives each app and selection its own token folder', () => {
  const folder = scopes => {
    const config = { STORAGE_DIR: '/data/lark-mcp' };
    isolateProfile(config, 'cli_a1', scopes);
    return config.STORAGE_DIR;
  };
  assert.equal(folder(['a', 'b']), folder(['a', 'b']));
  assert.notEqual(folder(['a', 'b']), folder(['a']));
  assert.match(folder(['a']), /^\/data\/lark-mcp\/permission-profiles\/[0-9a-f]{64}$/);
});

test('console export can be checked before login and never enables tenant tools', () => {
  const file = write('console.json', { user: ['search:docs:read'], tenant: ['drive:drive'] });
  const r = require('node:child_process').spawnSync(process.execPath,
    [path.join(__dirname, '../lark-app.cjs'), 'check-scopes', file],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /Tenant permissions/);
  assert.deepEqual(JSON.parse(r.stdout).tools, ['docx.builtin.search', 'search.v2.docWiki.search']);
});

test('custom profiles expose only the selected baseline and new capabilities', () => {
  const { registerAppTools } = require('../lark-app.cjs');
  const list = (scopes, readOnly = false) => registerAppTools({ readOnly }, scopes);
  assert.deepEqual(list(['drive:file:upload']), ['drive.v1.file.upload', 'drive.v1.file.rename', 'drive.v1.file.replace']);
  assert.deepEqual(list(['drive:file:upload'], true), []);
  assert.deepEqual(list(['docs:permission.member:auth']), ['drive.v1.permissionMember.auth']);
  assert.deepEqual(list(['wiki:node:read']), ['wiki.v2.space.getNode']);
  assert.deepEqual(list(['offline_access']), []);
  assert.deepEqual(list(['ccm:html:publish']), []);
});

test('custom exports cannot request the Mail send scope',()=>{
  const file=write('send.json',{user:['mail:user_mailbox.message:send','offline_access'],tenant:[]});
  assert.throws(()=>readProfile(file),/sending is disabled/);
});
