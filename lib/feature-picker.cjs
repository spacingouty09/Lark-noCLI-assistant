'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DOMAINS, parseDomain } = require('./settings.cjs');
const { scopesFor, pickerCard, chosenCard, linkCard, doneCard, readForm } = require('./features.cjs');

const ACCOUNTS = { [DOMAINS.lark]: 'accounts.larksuite.com', [DOMAINS.feishu]: 'accounts.feishu.cn' };
const CARD = 'card.action.trigger';
// The least an app needs to show the card in chat and hear the answer.
const CHAT = { preset: false, scopes: { tenant: ['im:message:send_as_bot'], user: ['offline_access'] }, callbacks: { items: [CARD] } };
const quiet = { error() {}, warn() {}, info() {}, debug() {}, trace() {} };
const WAIT = 30 * 60000;

function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

// Lark gives each card answer to only one of an app's open connections, so a running Mac bot could take it.
function botIsRunning(app, home = os.homedir(), now = Date.now()) {
  const base = path.join(home, 'Library/Application Support/Lark-noCLI-assistant');
  let folders = [];
  try { folders = fs.readdirSync(base, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => path.join(base, entry.name)); } catch {}
  return [base, ...folders].some(folder => {
    const status = readJson(path.join(folder, 'status.json'));
    return readJson(path.join(folder, 'bot.json'))?.app === app && status && status.state !== 'stopped' &&
      now - Date.parse(status.updated) < 90000;
  });
}

// Opens a Lark page where the person confirms a change to the app. Nothing changes until they do.
async function confirmInLark({ sdk, domain, app, addons, show, signal }) {
  let shown;
  try {
    const result = await sdk.registerApp({ domain: ACCOUNTS[domain], larkDomain: ACCOUNTS[DOMAINS.lark], source: 'lark-nocli-assistant',
      ...(app ? { appId: app } : { appPreset: { name: 'My AI assistant' } }), addons, signal,
      onQRCodeReady: ({ url }) => { shown = Promise.resolve(show(url)); shown.catch(() => {}); } });
    await shown;
    return result;
  } catch (error) {
    if (error?.code === 'expired_token') throw Object.assign(Error('The Lark link expired.'), { code: error.code });
    if (error?.code === 'access_denied') throw Object.assign(Error('The request was cancelled in Lark.'), { code: error.code });
    // The SDK rejects with a plain object. Do not echo a transport error, which can hold the request.
    throw Object.assign(Error('Lark could not prepare the page. Check your connection and try again.'), { code: error?.code });
  }
}

async function send(client, owner, content) {
  let result;
  try {
    result = await client.im.v1.message.create({ params: { receive_id_type: 'open_id' },
      data: { receive_id: owner, msg_type: 'interactive', uuid: randomUUID(), content: JSON.stringify(content) } });
  } catch (error) { result = error?.response?.data; }
  if (result?.code !== 0 || !result.data?.message_id) {
    throw Error('Lark did not deliver the card' + (result?.code ? ' (code ' + result.code + ')' : '') +
      '. If your company reviews app changes, wait for approval and run this again. Otherwise run it with --reconnect.');
  }
  return result.data.message_id;
}

// Shows the card and resolves with the feature IDs once the person has confirmed them in Lark.
function choose({ client, owner, selected, request, save }) {
  let open;
  let busy = false;
  let finish;
  let fail;
  const done = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  done.catch(() => {});

  async function submit(ids) {
    try {
      save(ids);
      await request(ids, url => send(client, owner, linkCard(ids, url)));
      await send(client, owner, doneCard(ids));
      finish(ids);
    } catch (error) {
      if (!['expired_token', 'access_denied'].includes(error.code)) return fail(error);
      try {
        open = await send(client, owner, pickerCard(ids, error.message + ' Your choices are still here.'));
        busy = false;
      } catch (again) { fail(again); }
    }
  }

  // Lark waits three seconds for this answer, so the slower work continues after it.
  function answer(event) {
    if (event?.operator?.open_id !== owner || !open || event.context?.open_message_id !== open) {
      return { toast: { type: 'warning', content: 'This card is no longer in use.' } };
    }
    if (busy) return { toast: { type: 'info', content: 'Already working on it.' } };
    const ids = readForm(event.action?.form_value);
    if (!ids.length) return { toast: { type: 'warning', content: 'Tick at least one feature.' } };
    busy = true;
    setImmediate(submit, ids);
    return { toast: { type: 'success', content: 'Got it. Preparing the request.' }, card: { type: 'raw', data: chosenCard(ids) } };
  }

  return { answer, done, async start() { open = await send(client, owner, pickerCard(selected)); } };
}

function connect(sdk, options, answer) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.close({ force: true }); reject(Error('Could not connect to Lark. Check your connection.')); }, 20000);
    const ws = new sdk.WSClient({ ...options, onReady: () => { clearTimeout(timer); resolve(ws); } });
    ws.start({ eventDispatcher: new sdk.EventDispatcher({ logger: quiet }).register({ [CARD]: answer }) })
      ?.catch?.(() => { clearTimeout(timer); reject(Error('Could not connect to Lark. Check your connection.')); });
  });
}

async function features({ args = [], env = process.env, sdk, store, secretFor, print = console.log,
  folder = path.join(os.homedir(), '.lark-nocli', 'features'), wait = WAIT }) {
  const reconnect = args.length === 1 && args[0] === '--reconnect';
  if (args.length && !reconnect) throw Error('Usage: lark-nocli-assistant features [--reconnect]');
  const domain = parseDomain(env.LARK_DOMAIN);
  if (!ACCOUNTS[domain]) throw Error('For features, use LARK_DOMAIN=lark or feishu.');
  let app = (env.LARK_APP_ID || '').trim();
  if (app && !/^cli_[a-zA-Z0-9]+$/.test(app)) throw Error('Set LARK_APP_ID to your internal Lark app ID.');
  if (app && botIsRunning(app)) throw Error('The Mac bot is using this app. Run bot stop first, then bot start again when you finish.');

  let state = app && readJson(path.join(folder, app + '.json'));
  let secret = state?.owner && !reconnect ? await secretFor(app) : undefined;
  if (!secret) {
    const result = await confirmInLark({ sdk, domain, app, addons: CHAT, show(url) {
      print('Open this link and confirm it in Lark. It lets the app send you the feature list. The link works once, for 10 minutes.\n\n' + url + '\n');
    } });
    if (app && result.client_id !== app) throw Error('A different app was confirmed in Lark. Nothing was saved.');
    const owner = result.user_info?.open_id;
    if (!/^cli_[a-zA-Z0-9]+$/.test(result.client_id) || !/^ou_[A-Za-z0-9_-]+$/.test(owner || '')) throw Error('Lark did not say who confirmed the app. Try again.');
    app = result.client_id;
    if (botIsRunning(app)) throw Error('The Mac bot is using this app. Run bot stop first, then try again.');
    secret = result.client_secret;
    await store(app, secret);
    state = { owner, features: readJson(path.join(folder, app + '.json'))?.features };
    writePrivate(path.join(folder, app + '.json'), state);
  }

  const options = { appId: app, appSecret: secret, domain, logger: quiet };
  const scopeFile = path.join(folder, app + '-permissions.json');
  const abort = new AbortController();
  const picker = choose({ client: new sdk.Client(options), owner: state.owner, selected: state.features,
    save(ids) {
      writePrivate(scopeFile, { scopes: { tenant: [], user: scopesFor(ids) } });
      writePrivate(path.join(folder, app + '.json'), { ...state, features: ids });
    },
    async request(ids, show) {
      const result = await confirmInLark({ sdk, domain, app, show, signal: abort.signal,
        addons: { preset: false, scopes: { user: scopesFor(ids) } } });
      if (result.client_id !== app) throw Error('A different app was confirmed in Lark. Run this again.');
    } });
  const ws = await connect(sdk, options, picker.answer);
  let timer;
  try {
    await picker.start();
    print('Check your Lark chats. The app sent you a list of features. Keep this window open while you choose.');
    await Promise.race([picker.done, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('No choice was confirmed in time. Run this again when you are ready.')), wait);
    })]);
  } finally {
    clearTimeout(timer);
    abort.abort();
    ws.close({ force: true });
  }
  print(['Lark has your request. If your company reviews app changes, wait for your admin to approve it.',
    'Then add http://localhost:16387/callback under Security Settings in the app’s Developer Console page, if it is not there yet, and run:', '',
    'export LARK_APP_ID=' + app, ...(domain === DOMAINS.feishu ? ['export LARK_DOMAIN=feishu'] : []),
    'export LARK_SCOPE_FILE="' + scopeFile + '"', 'npx lark-nocli-assistant setup'].join('\n'));
  return { app, scopeFile };
}

module.exports = { features, choose, confirmInLark, botIsRunning };
