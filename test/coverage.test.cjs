'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerAppTools } = require('../lark-app.cjs');
const coverage = require('../permissions/coverage.cjs');
const { GROUPS } = require('../lib/settings.cjs');

const folder = path.join(__dirname, '../permissions');
const profiles = fs.readdirSync(folder).filter(f => /-user\.json$/.test(f)).map(f => require(path.join(folder, f)).scopes.user);
const scopes = [...new Set([...profiles.flat(), ...require('../lark_user_scopes.json').scopes.user])].sort();
const register = (list, extra) => registerAppTools({ readOnly: false, ...extra }, list);

test('every permission in a bundled profile lists all of its tools', () => {
  assert.deepEqual(Object.keys(coverage).sort(), scopes, 'Add new permissions to permissions/coverage.cjs with their full set of tools.');
  const all = register(scopes);
  for (const scope of scopes) {
    const without = new Set(register(scopes.filter(s => s !== scope)));
    const { tools, ask = [], note } = coverage[scope];
    assert.deepEqual([...tools].sort(), all.filter(t => !without.has(t)).sort(), scope);
    assert.ok(tools.length || note, scope + ' has no tools. Explain why.');
    assert.ok(ask.every(a => typeof a === 'string' && a));
  }
  assert.equal(new Set(all).size, all.length);
});

test('tool groups split every tool exactly once', () => {
  const all = register(scopes);
  const groups = Object.keys(GROUPS).map(g => register(scopes, { groups: [g] }));
  assert.ok(groups.every(g => g.length));
  assert.deepEqual(groups.flat().sort(), [...all].sort());
  assert.deepEqual(register(scopes, { groups: ['mail', 'tasks'] }).filter(t => !/^(mail|task)\./.test(t)), []);
});
