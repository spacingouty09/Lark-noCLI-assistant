'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerAppTools } = require('../lark-app.cjs');
const { releaseTools } = require('../lib/release-tools.cjs');
const { expandQuote } = require('../lib/mail.cjs');
const { reads, privateReads, flags } = require('../lib/bot-codex.cjs');
const added = require('../permissions/1.1.1-additions.json').scopes.user;
const profile = require('../permissions/1.1.1-user.json').scopes.user;
const sdk = {withUserAccessToken: token => ({token})};
const tools = (requested=added, readOnly=false) => releaseTools({sdk,z,settings:{readOnly},requested,upstream:[]});
const all = tools();
function fixture(name, ...responses) {
  const calls = [];
  const client = {request:async(req,opts)=>{
    calls.push(req);
    assert.equal(opts.token,'example');
    assert.equal(req.maxRedirects,0);
    return {code:0,data:responses.shift() || {}};
  }};
  const run = async (a,token='example') => {
    const r = await all.find(t=>t.name===name).customHandler(client,a,{userAccessToken:token});
    return {error:!!r.isError,data:JSON.parse(r.content[0].text)};
  };
  return {calls,run};
}
const confirm = true;
const client_token = '875aad72-8c8d-4723-9d15-19ed0d5895b0';
const book = {spreadsheet_token:'sheet_1'};
test('11 additions map to 64 user tools. No default, read-only or bot write expansion',()=>{
  assert.equal(added.length,11);
  assert.equal(all.length,64);
  assert.equal(registerAppTools({readOnly:false},profile).length,168);
  assert.equal(registerAppTools({readOnly:false},require('../lark_user_scopes.json').scopes.user).length,104);
  for(const s of added) assert.ok(tools(added.filter(scope=>scope!==s)).length < all.length,s);
  const safe=tools(added,true).map(t=>t.name);
  assert.equal(safe.length,30);
  // The bot offers a fixed, smaller set. New connector readers do not reach it by themselves.
  assert.deepEqual(privateReads.filter(t=>!reads.includes(t) && !safe.includes(t)),[]);
  assert.equal(privateReads.length,20);
  for(const t of all) {
    assert.deepEqual(t.accessTokens,['user']);
    assert.doesNotMatch(t.name,/send/i);
    // A tool that deletes or restores asks the user to type instead. See typed-confirm.test.cjs.
    const typed=/must type "confirmed"/.test(t.description);
    if(/\.(delete|clear|restore|trash|recall)$/i.test(t.name)) assert.ok(typed,t.name);
    if(!safe.includes(t.name)) assert.ok(t.schema.confirm || typed,t.name);
    z.toJSONSchema(z.object(t.schema));
  }
  assert.doesNotMatch(flags('out',true).join(' '),/dm-reads/);
  assert.match(flags('out',true,true).join(' '),/dm-reads/);
  assert.doesNotMatch(flags('out',false,true).join(' '),/dm-reads/);
});
const encode = s => Buffer.from(s).toString('base64url');
test('mail pages Unicode bodies without cutting characters and never returns attachment bytes',async()=>{
  const message={message_id:'m==',body_plain_text:encode('一🌱two'),attachments:[{filename:'x',body:'secret'}]};
  const {calls,run}=fixture('mail.v1.message.get',{message},{message});
  const a=await run({message_id:'m==',limit:2});
  assert.equal(a.data.body,'一🌱');
  assert.equal(a.data.next_offset,2);
  assert.ok(a.data.unavailable_fields.includes('subject'));
  assert.doesNotMatch(JSON.stringify(a),/secret/);
  assert.equal(calls[0].url,'/open-apis/mail/v1/user_mailboxes/me/messages/m%3D%3D');
  assert.equal((await run({message_id:'m==',offset:2})).data.body,'two');
  assert.ok((await run({message_id:'../x'})).error);
  assert.ok((await run({message_id:'m'},'')).error);
  assert.equal(calls.length,2);
});
test('mail listing, metadata, HTML fallback, thread and card identity checks',async()=>{
  const l=fixture('mail.v1.message.list');
  await l.run({page_token:'next',user_mailbox_id:'other'});
  assert.deepEqual(l.calls[0].params,{folder_id:'INBOX',page_size:10,page_token:'next'});
  const message={message_id:'m',body_html:encode('<p>hello</p>')};
  assert.equal((await fixture('mail.v1.message.get',{message}).run({message_id:'m'})).data.body,'<p>hello</p>');
  const meta=fixture('mail.v1.message.metadata',{message});
  assert.equal((await meta.run({message_id:'m'})).data.body_html,undefined);
  assert.equal(meta.calls[0].params.format,'metadata');
  const thread=fixture('mail.v1.thread.list',{items:[message]});
  assert.equal((await thread.run({thread_id:'th='})).data.items[0].message_id,'m');
  const card=fixture('mail.v1.message.byCard',{open_id:'ou_test'},{card_id:'c',owner_info:{owner_user_id:'ou_test'},message_ids:['m']});
  assert.deepEqual((await card.run({card_id:'c',owner_id:'123'})).data.message_ids,['m']);
  assert.equal(card.calls[1].params.owner_id,'123');
});
test('owner quote resolution verifies a unique preview and body, including expired cards',async()=>{
  const preview='Important project requirements for the testing team with several matching words and numbers 2026.';
  const quote={subject:'Test',preview,partial:true};
  const link=new URL('https://applink.larksuite.com/client/mail/forward/card?cardId=test&ownerId=123');
  const candidate={message_id:'msg',body_preview:encode(preview)};
  let messages=[candidate], reads=0;
  const api=async(scopes,method,path)=>{
    assert.equal(scopes.length,2);
    if(path.endsWith('get_by_card')) throw Error('Expired');
    if(path.endsWith('/messages')) return {items:messages.map(m=>m.message_id)};
    if(path.endsWith('/batch_get')) return {messages};
    reads++;
    return {message:{message_id:'msg',body_plain_text:encode(preview+' Extra context.')}};
  };
  assert.equal((await expandQuote(api,'ou_1',link,quote)).body,preview+' Extra context.');
  messages.push({...candidate,message_id:'other'});
  assert.equal(await expandQuote(api,'ou_1',link,quote),quote);
  assert.equal(reads,1);
});
test('sheet discovery and metadata edits use narrow endpoints',async()=>{
  for (const [name,method,suffix] of [['spreadsheet.create','POST',''],['spreadsheet.get','GET','/sheet_1'],
    ['sheet.query','GET','/sheet_1/sheets/query'],['spreadsheet.patch','PATCH','/sheet_1']]) {
    const t=fixture('sheets.v3.'+name);
    assert.equal((await t.run({...book,title:'Title',confirm})).error,false);
    assert.equal(t.calls[0].method,method);
    assert.equal(t.calls[0].url,'/open-apis/sheets/v3/spreadsheets'+suffix);
    if(method!=='GET') assert.deepEqual(t.calls[0].data,{title:'Title'});
  }
});
test('sheet values use correct range syntax, reject mismatches and protect reviewed values',async()=>{
  const range='tab!A1:B1', values=[[{type:'url',text:'link',link:'https://example.com'}, {type:'formula',text:'=1+2'}]];
  const r=fixture('sheets.v2.values.batchGet',{valueRange:{}},{valueRange:{}});
  await r.run({...book,ranges:[range,'tab!C1'],render:'Formula'});
  assert.ok(r.calls[0].url.endsWith('/values/tab!A1:B1'));
  assert.ok(r.calls[1].url.endsWith('/values/tab!C1:C1'));
  assert.equal(r.calls[0].params.valueRenderOption,'Formula');
  const w=fixture('sheets.v2.values.batchUpdate',{valueRange:{values:[[1,9]]}},{valueRange:{values:[[1,2]]}},{output:'{}'});
  const args={...book,updates:[{range,values,expected:[[1,2]]}],confirm};
  assert.ok((await w.run({...args,confirm:false})).error);
  assert.ok((await w.run({...book,updates:[{range,values:[[1]]}],confirm})).error);
  assert.ok((await w.run({...args,updates:[...args.updates,...args.updates]})).error);
  assert.ok((await w.run(args)).error);
  assert.equal((await w.run(args)).error,false);
  assert.deepEqual(w.calls.map(c=>c.method),['GET','GET','POST']);
  assert.deepEqual(JSON.parse(w.calls[2].data.input).cells,[[{rich_text:[{type:'link',text:'link',link:'https://example.com'}]},{formula:'=1+2'}]]);
});
test('row insertion converts indices and coloring does not touch cell contents',async()=>{
  const d=fixture('sheets.v2.dimension.insert',{output:'{}'});
  await d.run({...book,axis:'ROWS',sheet_id:'tab',position:4,count:2,confirm});
  assert.deepEqual(JSON.parse(d.calls[0].data.input),{sheet_id:'tab',excel_id:'sheet_1',operation:'insert',side:'before',position:'4',count:2});
  const s=fixture('sheets.v2.styles.batchUpdate',{output:'{}'});
  await s.run({...book,styles:[{ranges:['tab!B1'],background:'#123ABC'}],confirm});
  assert.deepEqual(JSON.parse(s.calls[0].data.input).cells,[[{cell_styles:{background_color:'#123ABC'}}]]);
});
const ok={output:'{}'};
const tabInput=call=>{
  assert.equal(call.url,'/open-apis/sheet_ai/v2/spreadsheets/sheet_1/tools/invoke_write');
  assert.equal(call.data.tool_name,'modify_workbook_structure');
  const {excel_id,...input}=JSON.parse(call.data.input);
  assert.equal(excel_id,'sheet_1');
  return input;
};
test('tab creation appends by default, rejects reused names and reads the new tab back',async()=>{
  const name='sheets.v2.sheet.create';
  const first={sheet_id:'a',title:'Sheet1',index:0}, added={sheet_id:'b',title:'New',index:1};
  const t=fixture(name,{sheets:[first]},ok,{sheets:[first,added]});
  const args={...book,title:'New',confirm};
  assert.ok((await t.run({...args,confirm:undefined})).error);
  assert.deepEqual((await t.run(args)).data,{sheet_id:'b',title:'New',position:2,hidden:false});
  assert.deepEqual(t.calls.map(c=>c.method),['GET','POST','GET']);
  assert.deepEqual(tabInput(t.calls[1]),{operation:'create',sheet_name:'New',target_index:1});
  const front=fixture(name,{sheets:[first]},ok,{sheets:[{...added,index:0},{...first,index:1}]});
  assert.equal((await front.run({...args,position:1})).data.position,1);
  assert.equal(tabInput(front.calls[1]).target_index,0);
  for (const bad of [{title:'sheet1'},{position:3}]) {
    const r=fixture(name,{sheets:[first]});
    assert.ok((await r.run({...args,...bad})).error);
    assert.equal(r.calls.length,1);
  }
  const lost=fixture(name,{sheets:[first]},ok,{sheets:[first]});
  assert.match((await lost.run(args)).data.msg,/List tabs before retrying/);
});
test('tab updates send only changed fields, verify the result and leave other tabs alone',async()=>{
  const name='sheets.v2.sheet.update';
  const tabs=[{sheet_id:'a',title:'One',index:0},{sheet_id:'b',title:'Two',index:1}];
  const moved=[{...tabs[1],index:0},{...tabs[0],title:'First',index:1}];
  const args={...book,sheet_id:'a',confirm};
  const t=fixture(name,{sheets:tabs},ok,ok,{sheets:moved});
  assert.deepEqual((await t.run({...args,title:'First',position:2,hidden:false})).data,
    {sheet_id:'a',title:'First',position:2,hidden:false,changed:true});
  assert.equal(t.calls.length,4);
  assert.deepEqual(t.calls.slice(1,3).map(tabInput),[{sheet_id:'a',operation:'rename',new_name:'First'},
    {sheet_id:'a',operation:'move',source_index:0,target_index:1}]);
  const half=fixture(name,{sheets:tabs},ok,{output:'{"success":false}'});
  assert.match((await half.run({...args,title:'First',position:2})).data.msg,/Completed: rename. Unverified: move/);
  const show=fixture(name,{sheets:[{...tabs[0],hidden:true},tabs[1]]},ok,{sheets:tabs});
  assert.equal((await show.run({...args,hidden:false})).data.hidden,false);
  assert.deepEqual(tabInput(show.calls[1]),{sheet_id:'a',operation:'unhide'});
  const hide=fixture(name,{sheets:tabs},ok,{sheets:[{...tabs[0],hidden:true},tabs[1]]});
  assert.equal((await hide.run({...args,hidden:true})).data.hidden,true);
  assert.deepEqual(tabInput(hide.calls[1]),{sheet_id:'a',operation:'hide'});
  const same=fixture(name,{sheets:tabs});
  assert.equal((await same.run({...args,title:'One',position:1})).data.changed,false);
  assert.equal(same.calls.length,1);
  for (const [bad,list=tabs] of [[{title:'two'}],[{position:3}],[{sheet_id:'c',title:'X'}],
    [{hidden:true},[tabs[0],{...tabs[1],hidden:true}]]]) {
    const r=fixture(name,{sheets:list});
    assert.ok((await r.run({...args,...bad})).error);
    assert.equal(r.calls.length,1);
  }
  assert.ok((await fixture(name).run(args)).error);
  const off=fixture(name,{sheets:tabs},ok,{sheets:tabs});
  assert.match((await off.run({...args,position:2})).data.msg,/now .*"position":1.*Review before retrying/);
});
test('tab copies need an existing source and an unused name',async()=>{
  const name='sheets.v2.sheet.copy';
  const tabs=[{sheet_id:'a',title:'One',index:0}];
  const args={...book,sheet_id:'a',title:'One copy',confirm};
  const t=fixture(name,{sheets:tabs},ok,{sheets:[...tabs,{sheet_id:'n',title:'One copy',index:1}]});
  assert.deepEqual((await t.run(args)).data,{sheet_id:'n',title:'One copy',position:2,hidden:false});
  assert.deepEqual(tabInput(t.calls[1]),{sheet_id:'a',operation:'duplicate',new_name:'One copy'});
  for (const bad of [{sheet_id:'c'},{title:'one'}]) {
    const r=fixture(name,{sheets:tabs});
    assert.ok((await r.run({...args,...bad})).error);
    assert.equal(r.calls.length,1);
  }
});
test('mindnote subtree follows IDs and replacements require separate confirmation',async()=>{
  const nodes=[{node_id:'b',parent_id:'a'},{node_id:'a'},{node_id:'c'}];
  const m=fixture('mindnote.v1.node.list',{nodes});
  assert.deepEqual((await m.run({mindnote_id:'n',root_node_id:'a'})).data.nodes,[nodes[1],nodes[0]]);
  const w=fixture('mindnote.v1.node.create');
  const args={mindnote_id:'n',client_token,nodes:[{node_id:'a',text:'Edited'}],confirm};
  assert.ok((await w.run(args)).error);
  assert.equal((await w.run({...args,nodes:[{parent_id:'a',text:'New'}]})).error,false);
  assert.deepEqual(w.calls[0].data.nodes[0],{parent_id:'a',texts:[{element_type:'text',text:{content:'New'}}]});
  assert.equal((await w.run({...args,confirm_update:true})).error,false);
});
test('task creation uses the authorized user and patch sends only requested fields',async()=>{
  const create=fixture('task.v2.task.create',{open_id:'ou_owner'});
  await create.run({client_token,confirm,summary:'Example',members:[{id:'other'}]});
  assert.equal(create.calls[1].data.members[0].id,'ou_owner');
  const task={guid:client_token,updated_at:'11'};
  const patch=fixture('task.v2.task.patch',{task},{task});
  const args={task_guid:task.guid,summary:'Next',confirm};
  assert.ok((await patch.run({...args,expected_updated_at:'10'})).error);
  assert.equal((await patch.run({...args,expected_updated_at:'11'})).error,false);
  assert.deepEqual(patch.calls[2].data,{task:{summary:'Next'},update_fields:['summary']});
});

test('Wiki-backed MindNotes resolve only with Wiki read permission and a matching object type',async()=>{
  const tools=releaseTools({sdk,z,settings:{readOnly:true},requested:[...added,'wiki:node:read'],upstream:[]});
  const t=tools.find(t=>t.name==='mindnote.v1.node.list');
  const client={request:async r=>({code:0,data:r.url.includes('/wiki/')?
    {node:{obj_token:'resolved',obj_type:'mindnote'}}:{nodes:[{node_id:'child'}]}})};
  const out=await t.customHandler(client,{wiki_token:'w'},{userAccessToken:'test'});
  assert.equal(JSON.parse(out.content[0].text).mindnote_id,'resolved');
});
test('inspect formatting, revision mismatch, column inheritance and partial-write reporting',async()=>{
  const read=fixture('sheets.v2.cells.inspect',{output:'{"has_more":false,"ranges":[]}'});
  assert.equal((await read.run({...book,range:'tab!B2:C5'})).data.has_more,false);
  assert.equal(JSON.parse(read.calls[0].data.input).include_styles,true);
  const ranges=fixture('sheets.v2.values.batchGet',{valueRange:{},revision:1},{valueRange:{},revision:2});
  assert.ok((await ranges.run({...book,ranges:['tab!A1','tab!B1']})).error);
  const d=fixture('sheets.v2.dimension.insert',{output:'{}'});
  await d.run({...book,sheet_id:'s',axis:'COLUMNS',position:28,count:2,inherit:'BEFORE',confirm});
  assert.equal(JSON.parse(d.calls[0].data.input).position,'AA');
  assert.equal(JSON.parse(d.calls[0].data.input).side,'after');
  const edits=fixture('sheets.v2.values.batchUpdate',{output:'{}'},{output:'{"success":false}'});
  const r=await edits.run({...book,confirm,updates:['A1','B1','C1'].map(v=>({range:'s!'+v,values:[[1]]}))});
  assert.match(r.data.msg,/Completed ranges: s!A1.*Unverified: s!B1/);
  assert.equal(edits.calls.length,2);
});
test('dropdowns keep values, verify the rule and report values outside the list',async()=>{
  const name='sheets.v2.dropdown.set';
  const args={...book,range:'tab!B2:B3',options:['A','B'],multiple:true,confirm};
  const rule={type:'list',items:['A','B'],support_multiple_values:true};
  const cells=(...rules)=>({output:JSON.stringify({ranges:[{cells:rules.map(r=>[{data_validation:r}])}]})});
  const values=(...v)=>({valueRange:{values:v.map(x=>[x])}});
  const multi={type:'multipleValue',values:['A']};
  const t=fixture(name,values('A','old'),{output:'{}'},values(multi,'old'),cells(rule,rule));
  const r=await t.run(args);
  assert.ok(!r.error,r.data.msg);
  assert.deepEqual(r.data,{range:'tab!B2:B3',options:['A','B'],multiple:true,cells:2,cells_checked:2,
    values_unchanged:true,values_not_in_options:['old']});
  const sent=JSON.parse(t.calls[1].data.input);
  assert.equal(t.calls[1].data.tool_name,'set_cell_range');
  assert.deepEqual(sent.cells,[[{data_validation:rule}],[{data_validation:rule}]]);
  for (const bad of [{options:['A,B']},{options:['A','A']},{options:[]},{colors:['#FFFFFF','#FFFFFF','#FFFFFF']},
    {range:'tab!A1:CV51'},{confirm:false}]) {
    const x=fixture(name);
    assert.ok((await x.run({...args,...bad})).error,JSON.stringify(bad));
    assert.equal(x.calls.length,0);
  }
  const single=fixture(name,values('A','B'),{output:'{}'},values('A','B'),cells(rule,{...rule,support_multiple_values:false}));
  assert.match((await single.run(args)).data.msg,/could not be verified/);
  const moved=fixture(name,values('A','B'),{output:'{}'},values('A',null),cells(rule,rule));
  assert.match((await moved.run(args)).data.msg,/values differ/);
});
test('several dropdown options go into one cell as separate values',async()=>{
  const name='sheets.v2.values.batchUpdate';
  const update=values=>({...book,confirm,updates:[{range:'tab!B2',values:[[{type:'multipleValue',values}]]}]});
  const t=fixture(name,{output:'{}'});
  assert.ok(!(await t.run(update(['A','B']))).error);
  assert.deepEqual(JSON.parse(t.calls[0].data.input).cells,[[{multiple_values:[{value:'A'},{value:'B'}]}]]);
  for (const bad of [['A,B'],['A','A'],[]]) {
    const x=fixture(name);
    assert.ok((await x.run(update(bad))).error);
    assert.equal(x.calls.length,0);
  }
});
