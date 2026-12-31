'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerAppTools } = require('../lark-app.cjs');
const coverage = require('../permissions/coverage.cjs');
const { readProfile } = require('../permissions/profile.cjs');
const { FEATURES, scopesFor, pickerCard, readForm } = require('../lib/features.cjs');
const { features, botIsRunning } = require('../lib/feature-picker.cjs');

const register = scopes => registerAppTools({ readOnly: false }, scopes);
const APP = 'cli_example1';
const OWNER = 'ou_owner';
const temp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lark-features-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('every permission and every tool belongs to a feature', () => {
  const ids = FEATURES.map(f => f.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(scopesFor(ids), Object.keys(coverage).sort());
  const reachable = new Set(FEATURES.flatMap(f => register(scopesFor([f.id]))));
  assert.deepEqual([...reachable].sort(), register(scopesFor(ids)).sort());
});

test('each feature works alone and gives a profile the connector accepts', t => {
  const file = path.join(temp(t), 'scopes.json');
  for (const { id } of FEATURES) {
    fs.writeFileSync(file, JSON.stringify({ scopes: { tenant: [], user: scopesFor([id]) } }));
    assert.deepEqual(readProfile(file, { warn: assert.fail }), scopesFor([id]));
    assert.ok(register(scopesFor([id])).length, id);
  }
  assert.deepEqual(scopesFor([]), []);
});

test('the card shows features, never permission names', () => {
  const card = pickerCard(['find']);
  const text = JSON.stringify(card);
  for (const scope of Object.keys(coverage)) assert.ok(!text.includes(scope), scope);
  const boxes = card.body.elements.at(-1).elements.filter(e => e.tag === 'checker');
  assert.deepEqual(boxes.map(b => b.name), FEATURES.map(f => f.id));
  assert.deepEqual(boxes.filter(b => b.checked).map(b => b.name), ['find']);
  assert.deepEqual(readForm({ find: true, chats: 'true', mail_read: false, sheets_read: 'false', other: true }), ['find', 'chats']);
});

// Plays Lark: confirms links, records messages and answers the card.
function fakeLark({ onMessage, confirm = [], owner = OWNER } = {}) {
  const log = { links: [], cards: [], closed: 0 };
  let handler;
  const sdk = {
    async registerApp(options) {
      log.links.push(options);
      options.onQRCodeReady({ url: 'https://open.larksuite.com/page/launcher?n=' + log.links.length, expireIn: 600 });
      const outcome = confirm.shift();
      if (outcome) throw { code: outcome, description: '' };
      return { client_id: APP, client_secret: 'secret-value', user_info: { open_id: owner } };
    },
    Client: class { constructor() { this.im = { v1: { message: { create: async ({ data }) => {
      const card = JSON.parse(data.content);
      log.cards.push({ to: data.receive_id, card });
      const id = 'om_' + log.cards.length;
      if (onMessage) setImmediate(onMessage, { id, card, act: event => handler(event) });
      return { code: 0, data: { message_id: id } };
    } } } }; } },
    EventDispatcher: class { register(map) { handler = map['card.action.trigger']; return this; } },
    WSClient: class { constructor(o) { this.o = o; } async start() { setImmediate(this.o.onReady); } close() { log.closed++; } },
  };
  return { sdk, log };
}
const isPicker = card => card.body.elements.some(e => e.tag === 'form');
const press = (id, form_value, operator = OWNER) => ({ operator: { open_id: operator }, context: { open_message_id: id }, action: { form_value } });
const run = (folder, lark, extra = {}) => {
  const output = [];
  const saved = [];
  return features({ env: {}, folder, sdk: lark.sdk, print: line => output.push(line), wait: 5000,
    store: (...a) => saved.push(a), secretFor: async () => 'secret-value', ...extra })
    .then(result => ({ result, output: output.join('\n'), saved }));
};

test('a first run connects the app, takes the choice and requests only that', async t => {
  const answers = [];
  const lark = fakeLark({ onMessage({ id, card, act }) {
    if (!isPicker(card)) return;
    answers.push(act(press(id, { sheets_read: true }, 'ou_someone_else')), act(press('om_old', { sheets_read: true })),
      act(press(id, {})), act(press(id, { sheets_read: true, find: false })), act(press(id, { chats: true })));
  } });
  const folder = temp(t);
  const { result, output, saved } = await run(folder, lark);
  assert.deepEqual(answers.map(a => a.toast.type), ['warning', 'warning', 'warning', 'success', 'info']);
  assert.deepEqual(saved, [[APP, 'secret-value']]);
  const [first, second] = lark.log.links;
  assert.equal(first.appId, undefined);
  assert.deepEqual(first.addons.scopes, { tenant: ['im:message:send_as_bot'], user: ['offline_access'] });
  assert.equal(first.domain, 'accounts.larksuite.com');
  assert.equal(second.appId, APP);
  assert.deepEqual(second.addons, { preset: false, scopes: { user: scopesFor(['sheets_read']) } });
  assert.deepEqual(readProfile(result.scopeFile, { warn: assert.fail }), scopesFor(['sheets_read']));
  assert.equal(fs.statSync(result.scopeFile).mode & 0o777, 0o600);
  assert.ok(lark.log.cards.every(c => c.to === OWNER));
  assert.equal(lark.log.cards.length, 3);
  assert.match(JSON.stringify(lark.log.cards[1].card), /open_url.*page\/launcher\?n=2/);
  assert.doesNotMatch(output + fs.readFileSync(path.join(folder, APP + '.json')), /secret-value/);
  assert.match(output, new RegExp('LARK_APP_ID=' + APP));
  assert.equal(lark.log.closed, 1);
});

test('an expired link brings the card back with the same choices, and the next run remembers them', async t => {
  const onMessage = ({ id, card, act }) => { if (isPicker(card)) act(press(id, { chats: true })); };
  const folder = temp(t);
  const lark = fakeLark({ onMessage, confirm: [undefined, 'expired_token'] });
  await run(folder, lark);
  const ticked = card => card.body.elements.at(-1).elements.filter(e => e.checked).map(e => e.name);
  const pickers = lark.log.cards.map(c => c.card).filter(isPicker);
  assert.deepEqual(pickers.map(ticked), [[], ['chats']]);
  assert.match(JSON.stringify(pickers[1]), /link expired/);

  const again = fakeLark({ onMessage });
  await run(folder, again, { env: { LARK_APP_ID: APP } });
  assert.equal(again.log.links.length, 1, 'a known app goes straight to the card');
  assert.deepEqual(ticked(again.log.cards[0].card), ['chats']);
});

test('features stops before changing anything when it cannot be sure', async t => {
  const folder = temp(t);
  await assert.rejects(run(folder, fakeLark(), { args: ['--x'] }), /Usage/);
  await assert.rejects(run(folder, fakeLark(), { env: { LARK_DOMAIN: 'https://example.org' } }), /LARK_DOMAIN/);
  await assert.rejects(run(folder, fakeLark(), { env: { LARK_APP_ID: 'cli_other' } }), /different app/);
  await assert.rejects(run(folder, fakeLark({ owner: '' })), /who confirmed/);
  await assert.rejects(run(folder, fakeLark(), { wait: 20 }), /No choice was confirmed/);
  const lark = fakeLark();
  lark.sdk.Client = class { constructor() { this.im = { v1: { message: { create: async () => ({ code: 230013 }) } } }; } };
  await assert.rejects(run(folder, lark), /230013.*wait for approval/);
  assert.equal(lark.log.closed, 1);
});

test('a running Mac bot on the same app is detected', t => {
  const home = temp(t);
  const base = path.join(home, 'Library/Application Support/Lark-noCLI-assistant/test');
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, 'bot.json'), JSON.stringify({ app: APP }));
  const status = (state, updated) => fs.writeFileSync(path.join(base, 'status.json'), JSON.stringify({ state, updated }));
  status('connected', new Date().toISOString());
  assert.equal(botIsRunning(APP, home), true);
  assert.equal(botIsRunning('cli_other', home), false);
  status('stopped', new Date().toISOString());
  assert.equal(botIsRunning(APP, home), false);
  status('connected', '2020-01-01T00:00:00Z');
  assert.equal(botIsRunning(APP, home), false);
});
