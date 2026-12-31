'use strict';

// MCP clients and the Mac listener share a single-use refresh grant. Use the
// upstream SDK's encrypted store and original per-profile path, never a second
// plaintext cache. All reads go to disk, including after waiting for a writer.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: pause } = require('node:timers/promises');

const login = 'Sign in once with the noCLI login command for this profile.';
const revoked = new Set([20026, 20037, 20064, 20073]);
const margin = 300;
const now = () => Date.now() / 1000;

async function locked(file, run) {
  const dir = file + '.renew';
  const owner = path.join(dir, process.pid + '-' + randomUUID());
  const deadline = Date.now() + 25000;
  for (;;) {
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
      fs.writeFileSync(owner, '', { flag: 'wx', mode: 0o600 });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw Error('Cannot lock Lark session storage.');
      // Only reap a dead process's unique marker. Never remove a live lock
      // because a refresh took longer than expected, e.g. during sleep.
      try {
        const files = fs.readdirSync(dir);
        const pid = files.length === 1 && /^(\d+)-[a-f0-9-]+$/.exec(files[0]);
        if (pid) {
          try { process.kill(Number(pid[1]), 0); }
          catch (err) {
            if (err.code === 'ESRCH') {
              fs.unlinkSync(path.join(dir, files[0]));
              fs.rmdirSync(dir);
            }
          }
        } else if (!files.length && Date.now() - fs.statSync(dir).mtimeMs > 30000) {
          fs.rmdirSync(dir);
        }
      } catch { /* A concurrent process may already have released it. */ }
      if (Date.now() >= deadline) throw Error('Lark session renewal is busy. Retry shortly.');
      await pause(100);
    }
  }
  try { return await run(); }
  finally { fs.unlinkSync(owner); fs.rmdirSync(dir); }
}

function save(store, data) {
  const tmp = store.storageFile + '.' + randomUUID();
  try {
    const encrypted = store.encrypt(JSON.stringify(data));
    fs.writeFileSync(tmp, encrypted, { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(tmp, store.storageFile);
  } catch {
    try { fs.unlinkSync(tmp); } catch {}
    throw Error('Could not persist the renewed Lark session. Check local storage and Keychain access.');
  }
}

function statusError(code) {
  const reason = code ? ' (Lark ' + code + ')' : '';
  return Error('Lark session renewal failed' + reason + '. ' +
    (revoked.has(code) ? login : 'Retry shortly. Check connectivity and app settings if this persists.'));
}

async function exchange({ app, secret, domain }, refreshToken) {
  const { commonHttpInstance } = require('@larksuiteoapi/lark-mcp/dist/utils/http-instance');
  // Lark uses scope on refresh only to narrow the grant. Echoing the
  // returned list can include implicit permissions not in the request.
  const result = await commonHttpInstance.post(domain + '/open-apis/authen/v2/oauth/token', {
    grant_type: 'refresh_token', client_id: app, client_secret: secret, refresh_token: refreshToken,
  }, { maxRedirects: 0, timeout: 16000, headers: { 'Content-Type': 'application/json' } });
  return result.data;
}

function createSession(config, store, renew = exchange, clock = now) {
  const { app } = config;
  let pending;
  async function read() {
    const data = await store.loadStorageData();
    const key = data.localTokens?.[app];
    const info = key && data.tokens?.[key];
    if (!info || info.token !== key || (info.extra?.appId && info.extra.appId !== app))
      throw Error('No matching local Lark session. Check Keychain access. ' + login);
    return { data, info };
  }

  async function current(renewWithin) {
    const initial = await read();
    if (initial.info.expiresAt > clock() + renewWithin) return initial.info;
    return locked(store.storageFile, async () => {
      const { info } = await read();
      if (info.expiresAt > clock() + renewWithin || initial.info.token !== info.token) {
        if (info.expiresAt > clock()) return info;
        throw Error('Lark session changed. Retry shortly.');
      }
      const extra = info.extra || {};
      if (!extra.refreshToken || !info.scopes?.includes('offline_access')) {
        if (info.expiresAt > clock()) return info;
        throw Error('This session has no offline refresh grant. ' + login);
      }
      if (extra.retryAfter > clock()) {
        if (info.expiresAt > clock() + 5) return info;
        throw statusError(extra.refreshError);
      }
      let result;
      try { result = await renew(config, extra.refreshToken); }
      catch (error) {
        // Never log Axios errors or include server-controlled text in tool output.
        result = { code: error.response?.data?.code };
      }
      const code = Number(result?.code);
      const latest = await read();
      if (latest.info.token !== info.token) {
        if (latest.info.expiresAt > clock()) return latest.info;
        throw Error('Lark session changed. Retry shortly.');
      }
      const data = latest.data;
      if ((result?.code != null && code !== 0) || !Number.isFinite(result?.expires_in) ||
          result.expires_in <= 0 || typeof result.access_token !== 'string' || !result.access_token) {
        const safeCode = Number.isInteger(code) && code > 0 && code < 100000000 ? code : 0;
        extra.refreshError = safeCode;
        extra.retryAfter = revoked.has(safeCode) ? Number.MAX_SAFE_INTEGER : clock() + 30;
        latest.info.extra = extra;
        save(store, data);
        if (info.expiresAt > clock() + 5) return info;
        throw statusError(safeCode);
      }
      const scopes = typeof result.scope === 'string' ? result.scope.trim().split(/\s+/).filter(Boolean) : info.scopes;
      const next = {
        clientId: info.clientId, token: result.access_token, scopes, expiresAt: clock() + result.expires_in,
        extra: { appId: app, refreshToken: result.refresh_token, token: result },
      };
      // The old refresh token is consumed. Replace both mappings in one write.
      delete data.tokens[info.token];
      data.tokens[next.token] = next;
      data.localTokens[app] = next.token;
      save(store, data);
      return next;
    });
  }

  return function get(renewWithin = margin) {
    if (!pending) pending = current(renewWithin).finally(() => { pending = undefined; });
    return pending;
  };
}

function sessionReader(config) {
  const { storageManager } = require('@larksuiteoapi/lark-mcp/dist/auth/utils/storage-manager');
  return createSession(config, storageManager);
}

async function serveMcp(settings, secret, tools) {
  const get = sessionReader({ ...settings, secret });
  const { initOAPIMcpServer } = require('@larksuiteoapi/lark-mcp/dist/mcp-server');
  const local = require('node:module').createRequire(require.resolve('@larksuiteoapi/lark-mcp/package.json'));
  const { StdioServerTransport } = local('@modelcontextprotocol/sdk/server/stdio.js');
  // Supply an access-token getter instead of starting an OAuth callback
  // listener in every client. Browser login remains an explicit command.
  const { mcpServer } = initOAPIMcpServer({
    appId: settings.app, appSecret: secret, domain: settings.domain, mode: 'stdio',
    tokenMode: 'user_access_token', toolNameCase: 'snake', language: 'en', tools, oauth: false,
    userAccessToken: { getter: async () => (await get()).token },
  });
  const { authStore } = require('@larksuiteoapi/lark-mcp/dist/auth/store');
  await authStore.initialize();
  authStore.destroy(); // No cache watcher needed for disk-backed lookups.
  require('./typed-confirm.cjs').useServer(mcpServer.server);
  await mcpServer.connect(new StdioServerTransport());
}

module.exports = { locked, createSession, sessionReader, serveMcp, exchange };
