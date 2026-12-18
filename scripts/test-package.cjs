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
    'permissions/catalog.js', 'permissions/profile.cjs',
    'docs/lark-admin-setup.md', 'docs/tools.md', 'docs/troubleshooting.md', 'docs/publishing.md',
    ...['document-tools', 'drive-upload', 'release-tools', 'search', 'settings', 'setup', 'tool-helpers']
      .map(file => 'lib/' + file + '.cjs'),
  ];
  assert.deepEqual(pack.files.map(file => file.path).sort(), expected.sort());
  const tarball = path.join(sandbox, pack.filename);
  fs.writeFileSync(path.join(sandbox, 'package.json'), '{"private":true}');
  npm(sandbox, 'install', '--no-audit', '--no-fund', tarball);
  const run = (...args) => npm(sandbox, 'exec', '--offline', '--yes=false', '--', name, ...args);
  assert.equal(run('--version').trim(), version);
  const preview = run('setup', '--dry-run');
  assert.ok(preview.includes(name + '@' + version));
  assert.match(preview, /69 tools/);
  assert.match(preview, /mcp_servers\.lark-local/);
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
