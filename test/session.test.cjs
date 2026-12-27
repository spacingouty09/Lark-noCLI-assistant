'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createSession, exchange } = require('../lib/session.cjs');

const config = { app: 'cli_test', secret: 'example-only', domain: 'https://open.larksuite.com' };
const scopes = ['offline_access', 'search:docs:read', 'user_profile'];
const response = { code: 0, access_token: 'next', refresh_token: 'replacement', scope: scopes.join(' '), expires_in: 7200 };
function fixture(t, changes={}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nocli-refresh-'));
  t.after(() => fs.rmSync(base, {recursive:true, force:true}));
  const storageFile = path.join(base, 'mock.json');
  const data = {
    clients:{other:{}},localTokens:{cli_test:'old', other:'keep'},
    tokens:{old:{token:'old',clientId:'local',scopes,expiresAt:1000,
      extra:{appId:config.app,refreshToken:'single-use'},...changes},keep:{token:'keep'}},
  };
  fs.writeFileSync(storageFile, JSON.stringify(data));
  const store = {storageFile,encrypt:s=>s,loadStorageData:async()=>JSON.parse(fs.readFileSync(storageFile,'utf8'))};
  return {base,store,get:(renew,clock=()=>1001)=>createSession(config,store,renew,clock)};
}

test('refresh v2 omits scope, posts to the correct origin and blocks redirects',async t=>{
  const http = require('@larksuiteoapi/lark-mcp/dist/utils/http-instance').commonHttpInstance;
  const call=t.mock.method(http,'post',async()=>({data:response}));
  assert.equal(await exchange(config,'single-use'),response);
  const [url,body,opts]=call.mock.calls[0].arguments;
  assert.equal(url,'https://open.larksuite.com/open-apis/authen/v2/oauth/token');
  assert.deepEqual(body,{grant_type:'refresh_token',client_id:config.app,client_secret:config.secret,refresh_token:'single-use'});
  assert.equal(opts.maxRedirects,0);
  assert.ok(opts.timeout>0);
});

test('valid session is reused, then rotated early and renewed a second time using the replacement only',async t=>{
  const {store,get}=fixture(t);
  let time=500;
  const grants=[];
  const read=get(async(c,r)=>{
    grants.push(r);
    return grants.length===1 ? response : {...response,access_token:'third',refresh_token:'newest'};
  },()=>time);
  assert.equal((await read()).token,'old');
  assert.equal(grants.length,0);
  time=800;
  const results=await Promise.all(Array.from({length:15},()=>read()));
  assert.ok(results.every(r=>r.token==='next'));
  assert.deepEqual(grants,['single-use']);
  assert.equal((await read()).expiresAt,8000);
  time=8001;
  assert.equal((await read()).token,'third');
  assert.deepEqual(grants,['single-use','replacement']);
  const saved=await store.loadStorageData();
  assert.deepEqual(Object.keys(saved.tokens).sort(),['keep','third']);
  assert.deepEqual(saved.localTokens,{cli_test:'third',other:'keep'});
  assert.deepEqual(saved.clients,{other:{}});
  assert.deepEqual(saved.tokens.third.scopes,scopes);
  assert.equal(saved.tokens.third.extra.refreshToken,'newest');
  if(process.platform!=='win32') assert.equal(fs.statSync(store.storageFile).mode&0o777,0o600);
});

test('separate processes cannot redeem the same single-use grant twice',async t=>{
  const {base,store}=fixture(t);
  const receipts=path.join(base,'calls.txt');
  const script=[
    "const fs=require('node:fs');",
    "const [modulePath,storageFile,calls]=process.argv.slice(1);",
    "const store={storageFile,encrypt:s=>s,loadStorageData:async()=>JSON.parse(fs.readFileSync(storageFile,'utf8'))};",
    "const get=require(modulePath).createSession({app:'cli_test'},store,async()=>{",
    "fs.appendFileSync(calls,'1');await new Promise(r=>setTimeout(r,200));",
    "return {code:0,access_token:'next',refresh_token:'new',expires_in:7200};},()=>1001);",
    "get().then(r=>console.log(r.token==='next')).catch(()=>process.exitCode=1);"
  ].join('\n');
  const jobs=Array.from({length:5},()=>promisify(execFile)(process.execPath,
    ['-e',script,require.resolve('../lib/session.cjs'),store.storageFile,receipts],{timeout:10000}));
  for(const result of await Promise.all(jobs))assert.equal(result.stdout.trim(),'true');
  assert.equal(fs.readFileSync(receipts,'utf8'),'1');
  assert.deepEqual(fs.readdirSync(base).sort(),['calls.txt','mock.json']);
});

test('transient failures keep a valid session, back off across clients and retry later without exposing secrets',async t=>{
  const {get}=fixture(t);
  let time=900,calls=0;
  const run=get(async()=>{calls++;throw {message:'secret',response:{data:{code:20050,msg:'secret'}}};},()=>time);
  assert.equal((await run()).token,'old');
  assert.equal((await get(assert.fail,()=>time)()).token,'old');
  time=1002;
  await assert.rejects(run(),e=>/20050/.test(e.message)&&!e.message.includes('secret'));
  await assert.rejects(get(assert.fail,()=>time)(),/20050/);
  assert.equal(calls,2);
  time+=31;
  assert.equal((await get(async()=>response,()=>time)()).token,'next');
});

test('revoked session stops repeating refresh attempts and never opens a browser',async t=>{
  const {get}=fixture(t);
  let count=0;
  const run=get(async()=>{count++;return {code:20073,error_description:'private'};});
  await assert.rejects(run(),/20073.*Sign in once/);
  await assert.rejects(get(assert.fail,()=>5000)(),/20073.*Sign in once/);
  assert.equal(count,1);
});

test('missing consent, wrong app, and absent replacement grants do not reuse a spent token',async t=>{
  const noOffline=fixture(t,{scopes:['search:docs:read']});
  await assert.rejects(noOffline.get(assert.fail)(),/offline/);
  const wrong=fixture(t,{extra:{appId:'other',refreshToken:'other'}});
  await assert.rejects(wrong.get(assert.fail)(),/matching/);
  const {get}=fixture(t);
  const r=await get(async()=>({...response,refresh_token:undefined}))();
  assert.equal(r.token,'next');
  await assert.rejects(get(assert.fail,()=>10000)(),/offline/);
});

test('a sign-in completed during renewal wins over the stale response',async t=>{
  const {store,get}=fixture(t);
  const run=get(async()=>{
    const data=await store.loadStorageData();
    data.localTokens.cli_test='manual';
    data.tokens.manual={token:'manual',expiresAt:9000,scopes};
    fs.writeFileSync(store.storageFile,JSON.stringify(data));
    return response;
  });
  assert.equal((await run()).token,'manual');
  assert.equal((await store.loadStorageData()).localTokens.cli_test,'manual');
});

test('failed encryption leaves the saved record intact, with no temporary plaintext',async t=>{
  const {base,store,get}=fixture(t);
  store.encrypt=()=>{throw Error('private');};
  await assert.rejects(get(async()=>response)(),/persist/);
  assert.equal((await store.loadStorageData()).localTokens.cli_test,'old');
  assert.deepEqual(fs.readdirSync(base),['mock.json']);
});
