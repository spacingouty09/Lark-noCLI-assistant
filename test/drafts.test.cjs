'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerAppTools } = require('../lark-app.cjs');
const { releaseTools } = require('../lib/release-tools.cjs');
const { readProfile } = require('../permissions/profile.cjs');
const { draftFlow } = require('../lib/bot-drafts.cjs');
const { modify, readScopes } = require('../lib/mail-drafts.cjs');
const scopes = readProfile(require.resolve('../permissions/1.1.2-user.json'));
const prior = require('../permissions/1.1.1-user.json').scopes.user;
const added = require('../permissions/1.1.2-additions.json').scopes;
const base = '/open-apis/mail/v1/user_mailboxes/me/drafts';
const message = { subject: 'Plan', message_state: 3, body_plain_text: Buffer.from('before').toString('base64url'),
  head_from: {mail_address:'me@example.com'}, to:[{mail_address:'first@example.com'}], cc:[{mail_address:'second@example.com'}],
  bcc:[{mail_address:'third@example.com'}], in_reply_to:'parent@example.com', references:'<thread@example.com>' };
const draft = (m=message) => ({ draft:{ id:'draft_1', message:m } });
const input = {subject:'计划 📧'.repeat(15),body:'第一行\nNext line',to:['test@example.com'],confirm:true};
const decode = raw => Buffer.from(raw,'base64url').toString();
const tools = releaseTools({ sdk:{ withUserAccessToken:t=>t }, z, settings:{}, requested:[...readScopes,modify],upstream:[] });
function fixture(...responses) {
  const calls=[];
  const client={request:async(req,auth)=>{
    assert.equal(auth,'mock-user');
    assert.equal(req.maxRedirects,0);
    calls.push(req);
    return {code:0,data:responses.shift()};
  }};
  const run=async(name,args,token='mock-user')=>{
    const tool=tools.find(t=>t.name==='mail.v1.draft.'+name);
    const result=await tool.customHandler(client,args,{userAccessToken:token});
    return {error:!!result.isError, data:JSON.parse(result.content[0].text)};
  };
  return {run,calls};
}
test('1.1.2 adds exactly three user permissions and four draft tools, no delivery even with a broader grant',()=>{
  assert.deepEqual(added.tenant,[]);
  assert.equal(added.user.length,3);
  assert.deepEqual(scopes,[...prior,...added.user].sort());
  assert.ok(!scopes.some(s=>s.endsWith(':send')));
  const list=(s,readOnly=false)=>registerAppTools({readOnly},s).filter(n=>n.includes('.draft.')).sort();
  assert.deepEqual(list(prior),[]);
  assert.deepEqual(list(scopes),['create','get','list','update'].map(n=>'mail.v1.draft.'+n));
  assert.deepEqual(list(scopes,true),['mail.v1.draft.get','mail.v1.draft.list']);
  assert.deepEqual(list([modify]),['mail.v1.draft.create']);
  assert.ok(!registerAppTools({},[...scopes,'mail:user_mailbox.message:send']).some(t=>/^mail\..*(send|delete|schedule|modify)/i.test(t)));
  for (const t of tools) z.toJSONSchema(z.object(t.schema));
});
test('create uses one authenticated POST, safe encoded headers, UTF-8 body and an optional draft link',async()=>{
  const url='https://work.larksuite.com/mail?draftId=abc';
  const f=fixture({...draft(),reference:url});
  const r=await f.run('create',{...input,in_reply_to:'hello@example.com'});
  assert.deepEqual(r.data,{draft_id:'draft_1',saved:true,sent:false,open_draft:url});
  assert.deepEqual(f.calls.map(c=>[c.method,c.url]),[['POST',base]]);
  assert.deepEqual(Object.keys(f.calls[0].data),['raw']);
  const [headers,body]=decode(f.calls[0].data.raw).split('\r\n\r\n');
  assert.match(headers,/To: test@example.com/);
  assert.match(headers,/In-Reply-To: <hello@example.com>/);
  assert.equal([...headers.matchAll(/=\?UTF-8\?B\?(.+?)\?=/g)].map(m=>decode(m[1])).join(''),input.subject);
  assert.equal(decode(body),'第一行\r\nNext line');
});
test('no unconfirmed, raw, send, scheduled, forged or header-injected requests reach the mailbox',async()=>{
  const f=fixture();
  for (const change of [{confirm:false},{confirm:undefined},{subject:'x\r\nBcc: x@example.com'},
    {to:['a@b.com\nCc: x@example.com']},{cc:['a@b.com,c@d.com']},{in_reply_to:'x@y\nFoo: x'},
    {send:true},{scheduled_send_time:123},{raw:'fake'},{from:'other@example.com'},{user_mailbox_id:'other'}])
    assert.ok((await f.run('create',{...input,...change})).error);
  assert.ok((await f.run('create',input,'')).error);
  for (const draft_id of ['../send','x/send','x%2fsend','x?send=true','x/../messages'])
    assert.ok((await f.run('get',{draft_id})).error);
  assert.equal(f.calls.length,0);
});
test('reads return only draft IDs and selected details, edits preserve addressing and reply headers',async()=>{
  const f=fixture({items:[{id:'draft_1',secret:'skip'}],page_token:'next'},draft(),draft(),draft());
  assert.deepEqual((await f.run('list',{})).data,{draft_ids:['draft_1'],page_token:'next'});
  const {data:before}=await f.run('get',{draft_id:'draft_1'});
  assert.equal(before.body,'before');
  const r=await f.run('update',{draft_id:'draft_1',revision:before.revision,body:'after',confirm:true});
  assert.equal(r.data.sent,false);
  assert.deepEqual(f.calls.map(c=>[c.method,c.url]),[['GET',base],['GET',base+'/draft_1'],['GET',base+'/draft_1'],['PUT',base+'/draft_1']]);
  const [headers,body]=decode(f.calls.at(-1).data.raw).split('\r\n\r\n');
  for (const value of ['To: first@','Cc: second@','Bcc: third@','From: me@','In-Reply-To: <parent@','References: <thread@'])
    assert.ok(headers.includes(value));
  assert.equal(decode(body),'after');
});
test('refuses changed drafts, sent mail, ambiguous responses and lossy updates',async()=>{
  for (const changed of [{subject:'changed'},{message_state:2},{body_html:'YWJj'},{body_calendar:'YWJj'},
    {attachments:[{body:'do not expose',filename:'private'}]},{scheduled_send_time:123}]) {
    const f=fixture(draft(),draft({...message,...changed}));
    const {data}=await f.run('get',{draft_id:'draft_1'});
    const r=await f.run('update',{draft_id:'draft_1',revision:data.revision,subject:'new',confirm:true});
    assert.ok(r.error);
    assert.ok(f.calls.every(c=>c.method==='GET'));
    assert.doesNotMatch(JSON.stringify(r),/do not expose/);
  }
  assert.ok((await fixture({}).run('create',input)).error);
  assert.ok((await fixture(draft()).run('get',{draft_id:'different'})).error);
});
test('bot draft cannot be saved from groups, stale confirmations, model-supplied recipients or duplicate commands',async()=>{
  let now=0;
  const calls=[];
  const f=draftFlow({scopes, now:()=>now,api:async(...args)=>{calls.push(args);return draft();},
    compose:async()=>JSON.stringify({subject:'Plan',body:'Preview',to:['invented@example.com'],send:true})});
  const dm=(text,source='dm')=>f.handle({source,text,context:{}});
  const preview=async()=> (await dm('/draft to=owner@example.com confirm schedule')).match(/\/save-draft \w+/)[0];
  for(const x of ['expire','/cancel','reset']){
    const code=await preview();
    if(x==='expire')now+=600000;
    else if(x==='reset') f.clear();
    else await dm(x);
    await dm(code);
  }
  const code=await preview();
  await dm(code,'group');await dm(code,'comment');await dm('/save-draft fake');
  assert.equal(calls.length,0);
  assert.match(await dm(code),/Saved in Lark Mail Drafts/);
  await dm(code);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].slice(0,3),[modify,'POST',base.slice(10)]);
  const raw=decode(calls[0][4].raw);
  assert.match(raw,/To: owner@example.com/);
  assert.doesNotMatch(raw,/invented/);
});
test('private edits preserve the original recipients and recheck the revision before saving',async()=>{
  const calls=[];
  const f=draftFlow({scopes,api:async(...args)=>{calls.push(args);return draft();},
    compose:async input=>{
      assert.equal(input.existingDraft.body,'before');
      return JSON.stringify({subject:'Plan',body:'Proposed',cc:['unrequested@example.com']});
    }});
  const dm=text=>f.handle({source:'dm',text,context:{}});
  const preview=await dm('/edit-draft draft_1 improve the wording');
  assert.match(preview,/third@example.com/);
  assert.equal(calls.length,1);
  await dm(preview.match(/\/save-draft \w+/)[0]);
  assert.deepEqual(calls.map(c=>c[1]),['GET','GET','PUT']);
  assert.doesNotMatch(decode(calls[2][4].raw),/unrequested/);
});

test('MCP transport exposes exactly four draft tools and can only save to the owner drafts route',async t=>{
  const local = require('node:module').createRequire(require.resolve('@larksuiteoapi/lark-mcp/package.json'));
  const { McpServer } = local('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = local('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = local('@modelcontextprotocol/sdk/inMemory.js');
  const { AUTH_CONFIG } = require('@larksuiteoapi/lark-mcp/dist/auth/config');
  const fs = require('node:fs');
  const folder = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'draft-test-'));
  AUTH_CONFIG.STORAGE_DIR = folder;
  const { authStore } = require('@larksuiteoapi/lark-mcp/dist/auth/store');
  t.after(async ()=>{
    await authStore.initialize();
    authStore.destroy();
    fs.rmSync(folder,{recursive:true,force:true});
  });
  const { LarkMcpTool } = require('@larksuiteoapi/lark-mcp/dist/mcp-tool/mcp-tool');
  const calls = [];
  const adapter = new LarkMcpTool({tokenMode:'user_access_token',
    client:{request:async r=>{calls.push([r.method,r.url]);return {code:0,data:draft()};}},
    toolsOptions:{allowTools:registerAppTools({},scopes)}});
  adapter.updateUserAccessToken('mock-user');
  const server=new McpServer({name:'mock-lark',version:'1.0.0'});
  adapter.registerMcpServer(server,{toolNameCase:'snake'});
  const client=new Client({name:'mock-client',version:'1.0.0'});
  const [left,right]=InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(left),server.connect(right)]);
  t.after(()=>client.close());
  const names=(await client.listTools()).tools.map(t=>t.name);
  assert.equal(names.length,101);
  assert.deepEqual(names.filter(n=>n.startsWith('mail_v1_draft_')).sort(),
    ['create','get','list','update'].map(n=>'mail_v1_draft_'+n));
  const result=await client.callTool({name:'mail_v1_draft_create',arguments:input});
  assert.equal(JSON.parse(result.content[0].text).sent,false);
  assert.deepEqual(calls,[['POST',base]]);
});

test('mailbox lookup uses only the authenticated primary sender and rejects unsafe addresses before writing', async () => {
  const requested = [modify, 'mail:user_mailbox:readonly'];
  const tool = releaseTools({sdk:{withUserAccessToken:t=>t},z,settings:{},requested,upstream:[]})
    .find(t=>t.name==='mail.v1.draft.create');
  for (const sender of ['me@example.com',undefined,'me@example.com\r\nBcc: forged@example.com']) {
    const calls = [];
    const client = {request:async(req,auth)=>{
      assert.equal(auth,'test');
      calls.push(req);
      return {code:0,data:req.method==='GET'?{primary_email_address:sender}:draft()};
    }};
    const run = args => tool.customHandler(client,args,{userAccessToken:'test'});
    const args = {subject:'Test',body:'Draft without recipients',confirm:true};
    assert.ok((await run({...args,from:'other@example.com'})).isError);
    assert.equal(calls.length,0);
    const out = await run(args);
    assert.equal(calls[0].url,'/open-apis/mail/v1/user_mailboxes/me/profile');
    assert.equal(calls[0].method,'GET');
    if (sender !== 'me@example.com') {
      assert.ok(out.isError);
      assert.equal(calls.length,1);
      continue;
    }
    assert.equal(JSON.parse(out.content[0].text).sent,false);
    assert.equal(calls.length,2);
    assert.equal(calls[1].url,base);
    assert.equal(calls[1].method,'POST');
    const mime = decode(calls[1].data.raw);
    assert.match(mime,/^From: me@example\.com$/m);
    assert.doesNotMatch(mime,/^(To|Cc|Bcc):/mi);
  }
});

test('private bot saves use mailbox lookup only after the owner confirms the preview', async () => {
  const lookup = 'mail:user_mailbox:readonly';
  const calls = [];
  const flow = draftFlow({scopes:[modify,lookup],api:async(...args)=>{
    calls.push(args);
    return args[0]===lookup ? {primary_email_address:'me@example.com'} : draft();
  },compose:async()=>JSON.stringify({subject:'Plan',body:'Test',from:'other@example.com'})});
  const dm = text => flow.handle({source:'dm',text,context:{}});
  const preview = await dm('/draft test the sender');
  assert.equal(calls.length,0);
  assert.match(await dm(preview.match(/\/save-draft \w+/)[0]),/Saved in Lark Mail Drafts/);
  assert.deepEqual(calls.map(c=>c.slice(0,3)),[
    [lookup,'GET','/mail/v1/user_mailboxes/me/profile'],[modify,'POST','/mail/v1/user_mailboxes/me/drafts']
  ]);
  const mime = decode(calls[1][4].raw);
  assert.match(mime,/^From: me@example\.com$/m);
  assert.doesNotMatch(mime,/other@example|^(To|Cc|Bcc):/mi);
});

test('only an exact Lark plainText mirror permits replacing a draft with both bodies', async () => {
  const encode = text => Buffer.from(text).toString('base64url');
  const body_plain_text = encode('A & <B>\n测试');
  const mirror = '<div data-type="plainText">A &amp; &lt;B&gt;<br/>测试<br/></div>';
  for (const html of [mirror,mirror.replace('测试','other'),mirror.replace('&lt;B&gt;','<b>B</b>'),
    mirror.replace('plainText','html'),mirror+'<img src="cid:x">']) {
    const data = draft({...message,body_plain_text,body_html:encode(html)});
    const f = fixture(data,data,draft());
    const {data:before} = await f.run('get',{draft_id:'draft_1'});
    assert.equal(before.editable,html===mirror);
    const out = await f.run('update',{draft_id:'draft_1',revision:before.revision||'0'.repeat(64),body:'edited',confirm:true});
    assert.equal(out.error,html!==mirror);
    assert.equal(f.calls.some(c=>c.method==='PUT'),html===mirror);
  }
});
