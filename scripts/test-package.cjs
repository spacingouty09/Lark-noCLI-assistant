'use strict';

// Exercise what npm consumers receive, including a hoisted SDK and native keyring.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { name, version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'lark-package-'));
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (key.startsWith('LARK_') || ['APP_SECRET', 'USER_ACCESS_TOKEN', 'NODE_AUTH_TOKEN', 'NPM_TOKEN'].includes(key)) delete env[key];
}
function npm(cwd, ...args) {
  return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  });
}

try {
  const [pack] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', sandbox));
  assert.equal(pack.filename, name + '-' + version + '.tgz');
  const expected = [
    'README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'package.json', 'lark-app.cjs', 'lark_user_scopes.json',
    'permissions/1.1.1-additions.json', 'permissions/1.1.1-user.json',
    'permissions/1.1.2-additions.json', 'permissions/1.1.2-user.json',
    'permissions/1.1.3-additions.json', 'permissions/1.1.3-user.json', 'permissions/1.1.3-test-user.json',
    'permissions/catalog.js', 'permissions/profile.cjs',
    'docs/lark-admin-setup.md', 'docs/bot.md', 'docs/tools.md', 'docs/troubleshooting.md', 'docs/publishing.md',
    ...['bot', 'bot-router', 'bot-mail', 'bot-drafts', 'mail', 'mail-drafts', 'sheets', 'tasks-mindnote', 'bot-codex', 'document-tools', 'drive-upload', 'drive-batch', 'sheet-links', 'sheet-layout', 'file-tools', 'chat-tools', 'mail-organize', 'guarded-tools', 'typed-confirm', 'release-tools', 'features', 'feature-picker', 'search', 'session', 'settings', 'setup', 'tool-helpers']
      .map(file => 'lib/' + file + '.cjs'),
  ];
  assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort());
  const tarball = path.join(sandbox, pack.filename);
  fs.writeFileSync(path.join(sandbox, 'package.json'), '{"private":true}');
  npm(sandbox, 'install', '--no-audit', '--no-fund', tarball);
  const run = (...args) => npm(sandbox, 'exec', '--offline', '--yes=false', '--', name, ...args);
  assert.equal(run('--version').trim(), version);
  assert.match(run('bot', '--help'), /Private Lark bot/);
  const preview = run('setup', '--dry-run');
  assert.ok(preview.includes(name + '@' + version));
  assert.match(preview, /104 tools/);
  const extended = path.join(sandbox, 'node_modules', name, 'permissions/1.1.1-user.json');
  assert.equal(JSON.parse(run('check-scopes', extended)).tool_count, 168);
  const drafts = JSON.parse(run('check-scopes', path.join(path.dirname(extended), '1.1.2-user.json')));
  assert.equal(drafts.tool_count, 178);
  const profiles = path.dirname(extended);
  const added = require(path.join(profiles, '1.1.3-additions.json')).scopes;
  assert.deepEqual(added, {tenant: [], user: ['mail:user_mailbox:readonly']});
  const latest = path.join(profiles, '1.1.3-user.json');
  assert.deepEqual(require(latest).scopes, {tenant: [], user: [...drafts.user_scopes, ...added.user].sort()});
  const mailbox = JSON.parse(run('check-scopes', latest));
  assert.deepEqual(mailbox.tools, drafts.tools);
  assert.equal(mailbox.tool_count, 178);
  const isolated = JSON.parse(run('check-scopes', path.join(path.dirname(extended), '1.1.3-test-user.json')));
  assert.ok(isolated.user_scopes.every(scope => drafts.user_scopes.includes(scope)));
  for (const name of ['drive.v1.meta.batchQuery', 'drive.v1.directory.upload', 'sheets.v2.cells.appendLinks'])
    assert.ok(isolated.tools.includes(name));
  assert.ok(drafts.tools.includes('mail.v1.draft.create'));
  assert.ok(!drafts.tools.some(name => /^mail\..*(send|schedule)/i.test(name)));
  assert.match(preview, /mcp_servers\.lark-nocli/);
  assert.match(preview, /"mcpServers"/);
  fs.writeFileSync(path.join(sandbox, 'scopes.json'), JSON.stringify({
    scopes: { user: ['search:docs:read', 'offline_access'], tenant: [] },
  }));
  assert.equal(JSON.parse(run('check-scopes', 'scopes.json')).tool_count, 2);
  execFileSync(process.execPath, ['-e', "require('keytar')"], { cwd: sandbox, env });
  if (process.argv[2]) fs.copyFileSync(tarball, path.join(process.argv[2], pack.filename));
  console.log('Verified ' + pack.filename + ' (' + expected.length + ' files) ' + pack.integrity);
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}
