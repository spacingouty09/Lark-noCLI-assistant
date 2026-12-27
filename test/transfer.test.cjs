'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const { z } = require('zod');
const { releaseTools } = require('../lib/release-tools.cjs');
const { AllTools: upstream } = require('../node_modules/@larksuiteoapi/lark-mcp/dist/mcp-tool/tools');
const requested = require('../permissions/1.1.2-user.json').scopes.user;
const list = (settings={},scopes=requested) => releaseTools({requested:scopes,z,settings,upstream,
  sdk:{withUserAccessToken:t=>t}});
const dirTool = 'drive.v1.directory.upload', metaTool = 'drive.v1.meta.batchQuery';
const linksTool = 'sheets.v2.cells.appendLinks';
const ok = data => ({code:0,data});

function handler(name,request,settings) {
  const tool = list(settings).find(t=>t.name===name);
  return async args=>{
    const result = await tool.customHandler({request},args,{userAccessToken:'mock-token'});
    const data = JSON.parse(result.content[0].text);
    if (result.isError) throw Error(data.msg);
    return data;
  };
}

test('user-only tools follow permission and read-only boundaries',()=>{
  for(const name of [metaTool,dirTool,linksTool]){
    const tool=list().find(t=>t.name===name);
    assert.deepEqual(tool.accessTokens,['user']);
    z.toJSONSchema(z.object(tool.schema));
    assert.equal(list({readOnly:true}).some(t=>t.name===name),name===metaTool);
    assert.ok(!list({},[]).some(t=>t.name===name));
  }
  for(const scope of ['drive:file:download','drive:file:upload','space:folder:create','space:document:retrieve'])
    assert.ok(!list({},requested.filter(s=>s!==scope)).some(t=>t.name===dirTool));
  for(const scope of ['sheets:spreadsheet:read','sheets:spreadsheet:write_only'])
    assert.ok(!list({},requested.filter(s=>s!==scope)).some(t=>t.name===linksTool));
});

test('metadata caps at 200, returning per-document failures',async()=>{
  let calls=0;
  const run=handler(metaTool,async req=>{
    calls++;
    assert.equal(req.url,'/open-apis/drive/v1/metas/batch_query');
    assert.equal(req.data.with_url,true);
    return ok({metas:[],failed_list:['missing']});
  });
  const items=Array.from({length:201},(_,i)=>({doc_type:'file',doc_token:'t'+i}));
  await assert.rejects(run({request_docs:items}));
  assert.deepEqual((await run({request_docs:items.slice(0,200)})).failed_list,['missing']);
  assert.equal(calls,1);
});

const first = {type:'link',text:'tab',link:'https://example.com/sheets/x?sheet=s&range=B6'};
const next = {text:'attachment',link:'https://example.com/data'};
const input = {spreadsheet_token:'book',range:'s!A1',links:[next,next,first].map(({text,link})=>({text,link})),
  colors:{background:'#000080',foreground:'#ffffff'}};
function sheet(cell) {
  const state={writes:0,cell};
  state.run=handler(linksTool,async req=>{
    const payload=JSON.parse(req.data.input);
    if (req.data.tool_name==='get_cell_ranges')
      return ok({output:{ranges:[{row_indices:[state.row||1],col_indices:['A'],cells:[[state.cell]]}]}});
    assert.equal(payload.range,'A1');
    state.writes++;
    Object.assign(state.cell,payload.cells[0][0]);
    if(state.corrupt) state.cell.rich_text.pop();
    return ok({output:{success:true}});
  });
  return state;
}
test('preview preserves manual colors, text, line breaks and sheet jump URLs, repeats are no-ops',async()=>{
  const text={type:'text',text:'Notes\n',style:{font_weight:'bold'}};
  const s=sheet({rich_text:[text,first],cell_styles:{background_color:'#abcd00'}});
  const plan=await s.run(input);
  assert.equal(s.writes,0);
  assert.equal(plan.duplicates,2);
  const args={...input,confirm:true,preview_id:plan.preview_id};
  assert.equal((await s.run(args)).status,'verified');
  assert.deepEqual(s.cell.rich_text,[text,first,{type:'text',text:'\n'},{type:'link',...next}]);
  assert.deepEqual(s.cell.cell_styles,{background_color:'#abcd00'});
  assert.equal((await s.run(args)).status,'unchanged');
  assert.equal(s.writes,1);
});
test('preview bound to workbook, style and original value. Re-read after write detects corruption',async()=>{
  const s=sheet({value:'Summary'});
  const {preview_id}=await s.run(input);
  const args={...input,confirm:true,preview_id};
  await assert.rejects(s.run({...args,spreadsheet_token:'other'}),/preview/);
  s.cell.value='New';
  await assert.rejects(s.run(args),/preview/);
  s.cell={value:'Summary',cell_styles:{font_color:'#888888'}};
  await assert.rejects(s.run(args),/preview/);
  assert.equal(s.writes,0);
  s.cell={value:'Summary'};
  s.corrupt=true;
  await assert.rejects(s.run(args),/unverified/);
  assert.equal(s.writes,1);
});
test('formula, unsupported jump target, attachment and non-single-cell requests fail closed',async()=>{
  for(const cell of [{formula:'=1+2'},{rich_text:[{...first,link:'#sheet=abc'}]},
    {rich_text:[{type:'attachment',text:'x'}]},{value:4}]){
    const s=sheet(cell);
    await assert.rejects(s.run(input));
    assert.equal(s.writes,0);
  }
  const shifted=sheet({value:'other'});
  shifted.row=2;
  await assert.rejects(shifted.run(input),/coordinates/);
  await assert.rejects(sheet({value:null}).run({...input,range:'s!A1:A3'}));
});

async function drive(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'nocli-tree-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const directory=path.join(root,'tree');
  await fs.mkdir(directory);
  const state={directory,checkpointDir:path.join(root,'checkpoints'),files:[],contents:new Map(),actions:[],
    blocks:[],user:'test-owner',tenant:'test-team'};
  const put=(name,parent,type,bytes)=>{
    const token='token'+state.files.length;
    const file={token,name,type,parent};
    state.files.push(file);
    if(bytes) state.contents.set(token,bytes);
    return file;
  };
  state.put=put;
  const run=handler(dirTool,async(req,auth)=>{
    assert.equal(auth,'mock-token');
    const {url,data,params}=req;
    if(url.endsWith('user_info')) return ok({open_id:state.user,tenant_key:state.tenant});
    if(url.endsWith('/files')) return ok({files:state.files.filter(f=>f.parent===params.folder_token)});
    if(url.endsWith('download')) return Readable.from([state.contents.get(url.split('/').at(-2))]);
    const op=url.split('/').at(-1);
    state.actions.push(op);
    if (state.throttle) { state.throttle--; return {code:1061045}; }
    if(op==='create_folder') return ok(put(data.name,data.folder_token,'folder'));
    if(op==='copy' && state.copyTimeout) throw Object.assign(Error('late'),{code:'ETIMEDOUT'});
    if(op==='copy') return ok({file:put(data.name,data.folder_token,'file',state.contents.get(url.split('/').at(-2)))});
    if(op==='upload_prepare') {
      state.meta=data;
      return ok({upload_id:'upload',block_size:8*1024*1024,block_num:3});
    }
    if(op==='upload_part'){
      if(state.interrupt && data.seq===1) return {code:99991663};
      state.blocks.push(data.file);
      return ok({});
    }
    if(op==='upload_all'||op==='upload_finish'){
      if(state.timeout==='before') throw Object.assign(Error('mock-token'),{code:'ECONNRESET'});
      const {file_name,parent_node}=op==='upload_all'?data:state.meta;
      const file=put(file_name,parent_node,'file',data.file||Buffer.concat(state.blocks));
      if(state.timeout==='after') throw Object.assign(Error('mock-token'),{code:'ECONNRESET'});
      return ok({file_token:file.token});
    }
    throw Error('unexpected '+op);
  },{app:'test-app',domain:'test',checkpointDir:state.checkpointDir,pause:async()=>{}});
  state.run=options=>run({directory,folder_token:'dest',...options});
  state.confirm=async (options={})=>state.run({...options,preview_id:(await state.run(options)).preview_id,confirm:true});
  state.write=(file,bytes)=>fs.writeFile(path.join(directory,file),bytes);
  return state;
}

test('directory previews excluded paths, empty folders, verifies duplicate bytes, avoids overwrites', async t=>{
  const d=await drive(t);
  await fs.mkdir(path.join(d.directory,'empty'));
  await fs.mkdir(path.join(d.directory,'nested'));
  await d.write('a','abc');
  await d.write('nested/b','abc');
  await d.write('nested/a','def');
  await d.write('.env','secret');
  await d.write('zero','');
  await fs.symlink(path.join(d.directory,'a'),path.join(d.directory,'alias'));
  const preview=await d.run();
  assert.deepEqual(preview.skipped,['.env','alias','zero']);
  assert.deepEqual(d.actions,[]);
  assert.equal(preview.plan.find(p=>p.path==='nested/b').source,'a');
  d.throttle=1;
  const out=await d.confirm();
  assert.equal(out.status,'verified');
  assert.equal(out.stats.retries,1);
  assert.equal(out.stats.uploaded_bytes,6);
  assert.equal(out.stats.copied_bytes,3);
  assert.equal(out.stats.verified_files,3);
  const n=d.actions.length;
  assert.equal((await d.confirm()).stats.uploaded_bytes,0);
  assert.equal(d.actions.length,n);
  await d.write('a','xyz');
  await assert.rejects(d.confirm(),/conflict/);
  assert.equal(d.actions.length,n);
});

test('stale source and different owner invalidate preview before writes',async t=>{
  const d=await drive(t);
  await d.write('a','one');
  const {preview_id}=await d.run();
  d.user='another';
  await assert.rejects(d.run({preview_id,confirm:true}),/changed/);
  d.user='test-owner';
  await d.write('a','two');
  await assert.rejects(d.run({preview_id,confirm:true}),/changed/);
  assert.deepEqual(d.actions,[]);
});

test('lost response reconciles by hash and never blindly resends a missing write',async t=>{
  for(const mode of ['before','after']){
    const d=await drive(t);
    await d.write('a','original');
    d.timeout=mode;
    const out=await d.confirm();
    assert.equal(out.status,'paused');
    assert.doesNotMatch(JSON.stringify(out),/mock-token/);
    delete d.timeout;
    assert.equal((await d.confirm()).status,mode==='after'?'verified':'paused');
    assert.deepEqual(d.actions,['upload_all']);
  }
});
test('interrupted multi-part upload resumes at saved block after sign-in',async t=>{
  const d=await drive(t);
  await d.write('large.bin',Buffer.alloc(21*1024*1024,7));
  d.interrupt=true;
  const out=await d.confirm();
  assert.equal(out.status,'paused');
  assert.equal(out.stats.uploaded_bytes,8*1024*1024);
  d.interrupt=false;
  const resumed=await d.confirm();
  assert.equal(resumed.status,'verified');
  assert.equal(resumed.stats.uploaded_bytes,13*1024*1024);
  assert.deepEqual(d.actions,['upload_prepare','upload_part','upload_part','upload_part','upload_part','upload_finish']);
});
test('one destination lock serializes duplicate confirmations',async t=>{
  const d=await drive(t);
  await d.write('a','original');
  const {preview_id}=await d.run();
  const results=await Promise.allSettled([1,2].map(()=>d.run({preview_id,confirm:true})));
  assert.equal(results.filter(r=>r.value?.status==='verified').length,1);
  assert.equal(results.filter(r=>/changed/.test(r.reason?.message)).length,1);
  assert.deepEqual(d.actions,['upload_all']);
});
test('a lost cloud copy response is reconciled without another copy or upload',async t=>{
  const d=await drive(t);
  await d.write('a','copy this');
  await d.write('b','copy this');
  d.copyTimeout=true;
  assert.equal((await d.confirm()).status,'paused');
  assert.equal((await d.run()).plan[1].action,'unconfirmed');
  assert.equal((await d.confirm()).status,'paused');
  d.put('b','dest','file',Buffer.from('copy this'));
  assert.equal((await d.confirm()).status,'verified');
  assert.deepEqual(d.actions,['upload_all','copy']);
});
test('existing verified sources can be reused and an excluded conflicting file stays untouched',async t=>{
  const d=await drive(t);
  d.put('a','dest','file',Buffer.from('copy this'));
  d.put('c','dest','file',Buffer.from('keep'));
  await d.write('a','copy this');
  await d.write('b','copy this');
  await d.write('c','ignore');
  const out=await d.confirm({exclude:['c']});
  assert.deepEqual(out.skipped,['c']);
  assert.equal(out.stats.copied_bytes,9);
  assert.equal(out.stats.uploaded_bytes,0);
  assert.deepEqual(d.actions,['copy']);
});
test('uncolored cell acquires requested colors once and no duplicates on re-preview',async()=>{
  const s=sheet({value:null});
  const preview=await s.run(input);
  const out=await s.run({...input,confirm:true,preview_id:preview.preview_id});
  assert.equal(out.status,'verified');
  assert.deepEqual(s.cell.cell_styles,{background_color:'#000080',font_color:'#ffffff'});
  assert.equal((await s.run(input)).status,'unchanged');
});
