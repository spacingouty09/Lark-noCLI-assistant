'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, section, newer } = require('../scripts/release-plan.cjs');

const ready = '# Changelog\n\n## 1.1.3\n\n- New tools\n\n## 1.0.5\n\n- Old\n';
function run({ version = '1.1.3', changelog = ready, npm = ['1.0.5'], released = false, pin = version, status } = {}) {
  const get = async url => {
    if (status) return { status, ok: false };
    if (url.includes('registry.npmjs.org')) {
      if (!npm) return { status: 404, ok: false };
      return { status: 200, ok: true, json: async () => ({ 'dist-tags': { latest: npm.at(-1) },
        versions: Object.fromEntries(npm.map(item => [item, { dist: { integrity: 'sha512-' + item } }])) }) };
    }
    return released ? { status: 200, ok: true, json: async () => ({}) } : { status: 404, ok: false };
  };
  return plan({ name: 'lark-nocli-assistant', version, changelog, repository: 'o/r', get,
    readmes: { 'README.md': 'npx -y lark-nocli-assistant@' + pin + ' mcp' } });
}

test('publishes a new version marked ready, including a first publication', async () => {
  assert.equal((await run()).action, 'publish');
  assert.equal((await run({ npm: null })).action, 'publish');
});

test('a preview or missing changelog heading never publishes', async () => {
  assert.equal((await run({ changelog: ready.replace('## 1.1.3', '## 1.1.3 (local preview)') })).action, 'skip');
  assert.equal((await run({ changelog: '# Changelog\n' })).action, 'skip');
  assert.equal((await run({ version: '1.1.4-beta.1' })).action, 'skip');
});

test('an unchanged version does nothing, and a missing release is finished without republishing', async () => {
  assert.equal((await run({ npm: ['1.0.5', '1.1.3'], released: true })).action, 'skip');
  assert.deepEqual(await run({ npm: ['1.0.5', '1.1.3'] }),
    { action: 'release', integrity: 'sha512-1.1.3', reason: '1.1.3 is on npm but has no GitHub Release.' });
});

test('stops on older versions, stale install examples, empty notes and lookup failures', async () => {
  await assert.rejects(run({ npm: ['1.2.0'] }), /not newer/);
  await assert.rejects(run({ pin: '1.0.5' }), /README.md still tells users to install 1.0.5/);
  await assert.rejects(run({ changelog: '## 1.1.3\n\n## 1.0.5\n' }), /empty/);
  await assert.rejects(run({ status: 503 }), /503/);
});

test('version order is numeric and notes stop at the next version', () => {
  assert.equal(newer('1.10.0', '1.9.9'), true);
  assert.equal(newer('1.1.3', '1.1.3'), false);
  assert.equal(section(ready, '1.1.3').body, '- New tools');
  assert.equal(section(ready, '1.1'), null);
});
