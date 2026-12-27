'use strict';

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const sdk = require('@larksuiteoapi/node-sdk');
const { readSettings, DOMAINS } = require('./settings.cjs');
const { IM, COMMENT, direct, router } = require('./bot-router.cjs');
const { ask, serveReads } = require('./bot-codex.cjs');

const profile = process.env.LARK_BOT_PROFILE || '';
if (profile && !/^[a-z0-9_-]{1,40}$/.test(profile)) throw Error('Invalid bot profile');
const label = 'com.lark-nocli-assistant.gateway' + (profile ? '.' + profile : '');
const base = path.join(os.homedir(), 'Library/Application Support/Lark-noCLI-assistant', profile);
const plist = path.join(os.homedir(), 'Library/LaunchAgents', label + '.plist');
const logger = { error() {}, warn() {}, info() {}, debug() {}, trace() {} };
const help = 'Private Lark bot for macOS. See docs/bot.md.\n' +
  'bot setup | start | status | stop | run | check | notify (reads plain text on stdin)';
function save(name, data) {
  const file = path.join(base, name + '.json');
  const temp = file + '.' + randomUUID();
  fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
}
function read(name, fallback) {
  const file = path.join(base, name + '.json');
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function secretFor(config) {
  if (config.domain !== DOMAINS.lark) throw Error('The Mac bot currently supports Lark only.');
  const secret = await require('keytar').getPassword(config.service, config.app);
  if (!secret) throw Error('Sign in to this app with noCLI setup first.');
  return secret;
}

// Set the profile path before importing the SDK's storage singleton.
let boundProfile;
function reader(config, secret) {
  const profileKey = JSON.stringify([config.app, config.custom, config.scopes]);
  if (boundProfile && profileKey !== boundProfile) throw Error('Wrong Lark profile.');
  if (!boundProfile && config.custom) {
    const { AUTH_CONFIG } = require('@larksuiteoapi/lark-mcp/dist/auth/config');
    require('../permissions/profile.cjs').isolateProfile(AUTH_CONFIG, config.app, config.scopes);
  }
  boundProfile = profileKey;
  return require('./session.cjs').sessionReader({ app: config.app, domain: config.domain, secret });
}

async function session(config) {
  const secret = await secretFor(config);
  const { token, scopes } = await reader(config, secret)();
  try {
    const response = await fetch(config.domain + '/open-apis/authen/v1/user_info', {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    const result = await response.json();
    const owner = result.data?.open_id;
    if (result.code !== 0 || !/^ou_[a-zA-Z0-9_-]+$/.test(owner) || (config.owner && config.owner !== owner)) {
      throw Error('Identity mismatch');
    }
    return { secret, owner, token, scopes, name: result.data.name };
  } catch {
    throw Error('Cannot verify the owner. Sign in to the original noCLI account again.');
  }
}

async function connect(config) {
  const options = { appId: config.app, appSecret: await secretFor(config), domain: sdk.Domain.Lark, logger };
  const client = new sdk.Client(options);
  let result;
  try { result = await client.request({ method: 'GET', url: '/open-apis/bot/v3/info', maxRedirects: 0 }); }
  catch { throw Error('Could not retrieve the bot identity. Check your connection and app credentials.'); }
  const bot = result.bot?.open_id;
  if (result.code !== 0 || !bot || (config.bot && config.bot !== bot)) throw Error('Cannot verify the app bot.');
  return { client, options, bot, name: result.bot.app_name };
}

async function setup() {
  const { app, domain } = readSettings();
  const custom = Boolean(process.env.LARK_SCOPE_FILE);
  if (custom && !profile) throw Error('Set a dedicated LARK_BOT_PROFILE for custom scopes.');
  const codex = process.env.CODEX_BIN || path.join(os.homedir(), '.local/bin/codex');
  if (!path.isAbsolute(codex) || !fs.existsSync(codex)) throw Error('Set CODEX_BIN to the absolute Codex executable path.');
  fs.accessSync(codex, fs.constants.X_OK);
  const config = { app, domain, codex, service: process.env.LARK_KEYCHAIN_SERVICE || 'Lark MCP for Codex and Claude',
    custom, scopes: custom ? require('../permissions/profile.cjs').readProfile(process.env.LARK_SCOPE_FILE)
      : require('../lark_user_scopes.json').scopes.user };
  const old = read('bot');
  if (old && old.app !== app) throw Error('Already bound to a different app.');
  const identity = await session({ ...config, owner: old?.owner });
  const bot = await connect({ ...config, bot: old?.bot });
  save('bot', { ...config, owner: identity.owner, bot: bot.bot });
  console.log('Bound ' + bot.name + ' to ' + identity.name + '. No message sent.');
}

async function listen(config, { options, client }) {
  const status = { version: require('../package.json').version, pid: process.pid, state: 'starting', counts: {} };
  function update(state, event) {
    if (state) status.state = state;
    if (event) {
      status.last = event;
      status.counts[event] = (status.counts[event] || 0) + 1;
    }
    save('status', { ...status, updated: new Date().toISOString() });
  }
  const queue = router({ config, client, answer: task => ask(config, task, !task.context.quotedMail), seen: read('seen', []),
    api: require('./bot-mail.cjs').userApi(client, config, session),
    compose: input => ask(config, { ...input, composeEmail: true }, false),
    draft: input => ask(config, { ...input, draftTaskEdit: true }, false),
    save: ids => save('seen', ids), report: event => update(null, event) });
  const eventDispatcher = new sdk.EventDispatcher({ logger }).register({
    [IM]: event => queue.receive(IM, event),
    [COMMENT]: event => queue.receive(COMMENT, event),
  });
  const ws = new sdk.WSClient({ ...options, handshakeTimeoutMs: 15000,
    onReady: () => update('connected'), onReconnecting: () => update('reconnecting'),
    onReconnected: () => update('connected'), onError: () => update('failed') });
  // Renew while the Mac is awake even when no chat is active. Usage also
  // checks expiry, so waking from sleep does not depend on a timer firing.
  if (config.scopes.includes('offline_access')) {
    const get = reader(config, options.appSecret);
    const check = async () => {
      try {
        const info = await get();
        status.renewal = info.extra?.retryAfter === Number.MAX_SAFE_INTEGER ? 'sign_in_required' :
          info.extra?.retryAfter ? 'retry_pending' :
          info.extra?.refreshToken ? 'ready' : 'sign_in_required';
      } catch (error) {
        status.renewal = error.message.includes('Sign in once') ? 'sign_in_required' : 'retry_pending';
      }
    };
    await check();
    setInterval(check, 60000).unref();
  }
  update('starting');
  setInterval(() => update(ws.getConnectionStatus().state), 30000).unref();
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => {
    ws.close({ force: true });
    update('stopped');
    process.exit(0);
  });
  await ws.start({ eventDispatcher });
}

function service(action) {
  const gui = 'gui/' + process.getuid();
  const launch = (...args) => execFileSync('/bin/launchctl', args, { stdio: 'pipe' });
  let loaded = false;
  try { launch('print', gui + '/' + label); loaded = true; } catch {}
  if (action === 'status') {
    const status = read('status', {});
    const healthy = loaded && Date.now() - Date.parse(status.updated) < 90000;
    return console.log(JSON.stringify({ ...status, loaded, state: healthy ? status.state : 'offline' }));
  }
  if (action === 'stop') {
    if (loaded) launch('bootout', gui + '/' + label);
    if (fs.existsSync(plist)) fs.unlinkSync(plist);
    return;
  }
  if (loaded) throw Error('Already installed. Use bot stop before replacing the service.');
  const entry = path.resolve(__dirname, '../lark-app.cjs');
  if (entry.includes('/_npx/')) throw Error('Start from a permanent installation or checkout.');
  const data = { Label: label, ProgramArguments: [process.execPath, entry, 'bot', 'run'],
    ...(profile ? { EnvironmentVariables: { LARK_BOT_PROFILE: profile } } : {}),
    WorkingDirectory: base, RunAtLoad: true, KeepAlive: true, ThrottleInterval: 30 };
  const xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], { input: JSON.stringify(data) });
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, xml, { flag: 'wx', mode: 0o600 });
  try { launch('bootstrap', gui, plist); }
  catch { fs.unlinkSync(plist); throw Error('Unable to load the macOS LaunchAgent.'); }
}

async function main([action]) {
  if (!action || action === '--help') return console.log(help);
  if (process.platform !== 'darwin') throw Error('The private bot requires macOS.');
  process.umask(0o077);
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  if (action === 'setup') return setup();
  if (['stop','status'].includes(action)) return service(action);
  const config = read('bot');
  if (!config?.owner || !config.bot) throw Error('Run bot setup first.');
  if (action === 'reads' || action === 'dm-reads') return serveReads(config, session, action === 'dm-reads');
  if (action === 'start') return service(action);
  const live = await connect(config);
  if (action === 'run') return listen(config, live);
  if (action === 'notify') {
    await direct(live.client, config.owner, fs.readFileSync(0, 'utf8').trim(), randomUUID());
    return console.log('Private message accepted by Lark.');
  }
  if (action === 'check') {
    await session(config);
    const result = await ask(config, { text: 'Connectivity check only. Use tool discovery to look up search_v2_docWiki_search in lark_read. Do not search for actual documents. Respond with exactly READY if the tool exists, otherwise NO_TOOLS.' });
    if (result !== 'READY') throw Error('Could not verify the Codex read tools.');
    return console.log('Verified bot, owner, Codex and noCLI read tools. No message sent.');
  }
  throw Error(help);
}
module.exports = { main, session };
