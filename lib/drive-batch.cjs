'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { upload } = require('./drive-upload.cjs');
const { locked } = require('./session.cjs');

const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const valid = token => typeof token === 'string' && /^[a-zA-Z0-9_-]+$/.test(token);
const endpoint = '/drive/v1/files';
const nameKey = name => name.normalize('NFC').toLowerCase();
const unsafe = /^(?:\.|node_modules$|id_(?:rsa|ed25519)$)|\.(?:key|p12|pem|pfx)$|[\\\x00-\x1f]/i;
const fileId = stat => [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');

async function hash(stream) {
  const sum = createHash('sha256');
  for await (const chunk of stream) sum.update(chunk);
  return sum.digest('hex');
}

async function openSource(root, rel, expected) {
  const file = path.join(root,rel);
  if (await fs.realpath(file) !== file) throw Error('Source path changed. Preview again.');
  const handle = await fs.open(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || fileId(stat) !== expected) throw Error('Local file changed. Preview again.');
    return handle;
  } catch (e) { await handle.close(); throw e; }
}

async function scan(root, exclude) {
  const items = [], skipped = [];
  async function visit(dir) {
    const folder = path.join(root,dir);
    if (await fs.realpath(folder) !== folder) throw Error('Source directory changed.');
    for (const name of (await fs.readdir(folder)).sort()) {
      if (items.length + skipped.length >= 1000) throw Error('Select a smaller tree (1000 entries per job).');
      const rel = dir ? dir+'/'+name : name;
      if (unsafe.test(name) || !name.trim() || Buffer.byteLength(name)>255 || exclude.includes(rel)) {
        skipped.push(rel); continue;
      }
      const stat = await fs.lstat(path.join(root,rel));
      if (stat.isDirectory()) {
        items.push({rel,dir,name,type:'folder'});
        await visit(rel);
      } else if (stat.isFile() && stat.size && stat.nlink === 1) {
        const identity = fileId(stat);
        const handle = await openSource(root,rel,identity);
        try {
          const sha = await hash(handle.createReadStream({autoClose:false}));
          if (fileId(await handle.stat()) !== identity) throw Error('Source changed during preview.');
          items.push({rel,dir,name,type:'file',size:stat.size,sha,identity});
        } finally { await handle.close(); }
      } else skipped.push(rel);
    }
  }
  await visit('');
  return {items,skipped};
}

// Serialize writes. Throttle tree operations separately from upload traffic.
// Never replay a potentially committed create/copy/finish after a timeout.
function limiter(stats, pause = sleep) {
  const lanes = {tree:{gap:100},upload:{gap:250}};
  return async (lane, safe, call, beforeRetry) => {
    const state = lanes[lane];
    for (let i=0;;i++) {
      if (state.next > Date.now()) await pause(state.next-Date.now());
      stats.requests++;
      try {
        const out = await call();
        if (out?.code) throw {response:{data:out}};
        state.gap = Math.max(lane==='tree'?100:250,Math.floor(state.gap*0.9));
        return out;
      } catch (e) {
        const code = e.response?.data?.code;
        const status = e.response?.status;
        const refused = status===429 || [99991400,99991401,1061045].includes(code);
        const transient = ['ECONNRESET','ETIMEDOUT','ECONNABORTED','EAI_AGAIN'].includes(e.code) || status>=500;
        if (refused || transient) state.gap = Math.min(5000,state.gap*2);
        if (i>=3 || !(refused || (safe && transient))) {
          const failure = Error('Drive operation failed');
          failure.rejected = refused || [401,403].includes(status) || [99991663,99991668,99991677,99991679].includes(code);
          failure.code = Number.isInteger(code) ? code : status;
          throw failure;
        }
        if (beforeRetry) await beforeRetry();
        stats.retries++;
        const retry = Number(e.response?.headers?.['retry-after']);
        await pause(Math.max(state.gap,Math.min(60000,(retry||0)*1000)));
      } finally { state.next = Date.now()+state.gap; }
    }
  };
}

async function directory(ctx,args,settings,canCopy) {
  const root = await fs.realpath(args.directory);
  if (root === path.parse(root).root || root === os.homedir() || (await fs.lstat(args.directory)).isSymbolicLink())
    throw Error('Select a specific local directory, not a root, home or symlink.');
  const owner = await ctx.api('GET','/authen/v1/user_info');
  if (!valid(owner.open_id) || !valid(owner.tenant_key) || !settings.app) throw Error('Could not verify user, workspace and app.');
  const target = digest([settings.domain,settings.app,owner.tenant_key,owner.open_id,args.folder_token]);
  const storage = settings.checkpointDir || path.join(os.homedir(),'.lark-nocli','transfers');
  await fs.mkdir(storage,{recursive:true,mode:0o700});
  const file = path.join(storage,target+'.json');
  return locked(file,async()=>{
    const start = Date.now();
    const stats = {uploaded_bytes:0,copied_bytes:0,verified_files:0,unconfirmed:0,requests:1,retries:0};
    const limit = limiter(stats,settings.pause);
    const {items,skipped} = await scan(root,args.exclude);
    let state;
    try { state = JSON.parse(await fs.readFile(file,'utf8')); }
    catch(e) { if (e.code!=='ENOENT') throw Error('Unreadable transfer checkpoint. Inspect destination first.'); state={}; }
    async function save() {
      const tmp = file+'.'+randomUUID();
      await fs.writeFile(tmp,JSON.stringify(state),{flag:'wx',mode:0o600});
      await fs.rename(tmp,file);
    }
    const listing = new Map();
    async function find(parent,name,fresh=false) {
      if (fresh || !listing.has(parent)) {
        const files = [];
        let page_token;
        const pages = new Set();
        do {
          const out = await limit('tree',true,()=>ctx.api('GET',endpoint,undefined,
            {folder_token:parent,page_size:200,page_token}));
          if (!Array.isArray(out.files) || out.files.some(f=>!valid(f.token) || typeof f.name!=='string'))
            throw Error('Invalid Drive listing.');
          files.push(...out.files);
          page_token = out.has_more && out.next_page_token;
          if (out.has_more && (!page_token || pages.has(page_token))) throw Error('Incomplete Drive listing.');
          pages.add(page_token);
        } while (page_token);
        listing.set(parent,files);
      }
      return listing.get(parent).filter(f=>nameKey(f.name)===nameKey(name));
    }
    async function remoteHash(token) {
      if (!valid(token)) throw Error('Missing file token.');
      return limit('tree',true,async()=>{
        const res = await ctx.client.request({method:'GET',url:'/open-apis'+endpoint+'/'+token+'/download',
          responseType:'stream',maxRedirects:0,timeout:60000},ctx.auth);
        const stream = res?.data ?? res;
        if (typeof stream?.pipe!=='function') throw Error('Drive download unavailable.');
        return hash(stream);
      });
    }
    const folders = new Map([['',args.folder_token]]);
    const sources = new Map(), destinations = new Set(), plan = [];
    const copy = canCopy && args.reuse;
    for (const item of items) {
      const {dir,name,type,rel,size,sha} = item;
      const parent = folders.get(dir);
      const key = nameKey(rel);
      const matches = parent ? await find(parent,name) : [];
      const existing = matches[0];
      let action,source;
      if (!folders.has(dir) || destinations.has(key) || matches.length>1 ||
          (existing && (existing.name!==name || existing.type!==type))) action='conflict';
      else if (type==='folder') {
        action = existing ? 'use_folder' : 'create_folder';
        folders.set(rel,existing?.token);
      } else if (existing) {
        action = await remoteHash(existing.token)===sha ? 'verified' : 'conflict';
      } else if (copy && sources.has(sha)) {
        action='copy'; source=sources.get(sha);
      } else action='upload';
      if (sha && action!=='conflict' && !sources.has(sha)) sources.set(sha,rel);
      destinations.add(key);
      const checkpoint = parent && state[digest([parent,nameKey(name)])];
      if (checkpoint?.pending && !existing) action='unconfirmed';
      const resume = action==='upload' && checkpoint?.sha===sha && checkpoint?.until>Date.now()
        ? checkpoint.blocks?.next : undefined;
      plan.push({path:rel,action,source,size,token:existing?.token,resume_block:resume});
    }
    const preview_id = digest([target,root,items,plan,skipped,copy]);
    const result = {directory:root,folder_token:args.folder_token,preview_id,plan,skipped,stats};
    if (!args.confirm) return {...result,status:'preview'};
    if (args.preview_id!==preview_id) throw Error('Source, destination or plan changed. Review a new preview.');
    if (plan.some(p=>p.action==='conflict')) throw Error('Resolve or exclude conflicting paths before upload.');
    const verified = new Map();
    for (let i=0;i<items.length;i++) {
      const {dir,name,rel,sha,size,identity,type} = items[i];
      const step = plan[i], parent = folders.get(dir);
      const key = digest([parent,nameKey(name)]);
      const current = () => find(parent,name,true);
      const mark = async record => { state[key]=record; await save(); };
      const clear = async () => { delete state[key]; await save(); };
      try {
        if (step.action==='unconfirmed') throw Error('Earlier write unconfirmed.');
        if (!valid(parent)) throw Error('Parent unavailable.');
        const fresh = await current();
        if (step.token) {
          if (fresh.length!==1 || fresh[0].token!==step.token || fresh[0].name!==name || fresh[0].type!==type)
            throw Error('Target changed.');
          if (sha && await remoteHash(step.token)!==sha) throw Error('File changed.');
        } else {
          if (fresh.length || state[key]?.pending) throw Error('Reconcile earlier write first.');
          const write = async (action,send) => {
            const previous = state[key];
            await mark({pending:action,sha});
            try {
              return await limit(action==='upload'?'upload':'tree',false,send,async()=>{
                if ((await current()).length) throw Error('Destination appeared while waiting.');
              });
            } catch(e) {
              if (e.rejected) {
                if (previous) await mark(previous);
                else await clear();
              }
              throw e;
            }
          };
          if (type==='folder') {
            const out = await write('folder',()=>ctx.api('POST',endpoint+'/create_folder',{name,folder_token:parent}));
            step.token=out.token;
          } else if (step.action==='copy') {
            const token = verified.get(step.source);
            if (!token || await remoteHash(token)!==sha) throw Error('Copy source changed.');
            const out = await write('copy',()=>ctx.api('POST',endpoint+'/'+token+'/copy',{name,type:'file',folder_token:parent}));
            step.token=out.file?.token;
            stats.copied_bytes+=size;
          } else {
            const handle = await openSource(root,rel,identity);
            try {
              const resume = state[key]?.sha===sha && state[key].until>Date.now() ? state[key].blocks : undefined;
              const until = resume ? state[key].until : Date.now()+23*3600000;
              const out = await upload(ctx.client,ctx.auth,handle,
                {file_name:name,size,parent_type:'explorer',parent_node:parent},'files',{
                  resume, save:blocks=>mark({sha,blocks,until}),
                  send: async (op,send,data)=>{
                    if (fileId(await handle.stat())!==identity) throw Error('Source changed.');
                    const response = ['upload_finish','upload_all'].includes(op)
                      ? await write('upload',send) : await limit('upload',true,send);
                    if (data.file) stats.uploaded_bytes+=data.file.length;
                    return response;
                  },
                });
              step.token=out.file_token;
            } finally { await handle.close(); }
          }
          if (!valid(step.token)) throw Error('Unconfirmed operation.');
          const created = await current();
          if (created.length!==1 || created[0].token!==step.token || created[0].name!==name ||
              created[0].type!==type || (sha && await remoteHash(step.token)!==sha)) throw Error('Verification failed.');
        }
        if (type==='folder') folders.set(rel,step.token);
        else { verified.set(rel,step.token); stats.verified_files++; }
        if (state[key]) await clear();
        step.status='verified';
      } catch(e) {
        step.status='unconfirmed';
        if (Number.isInteger(e.code)) step.code=e.code;
        step.next = state[key]?.pending ? 'Verify the earlier write in Drive. Re-preview when visible or select a different destination.'
          : 'Check sign-in, permissions and destination, then preview again.';
        stats.unconfirmed++;
        break;
      }
    }
    stats.elapsed_ms=Date.now()-start;
    stats.bytes_per_second=Math.round(stats.uploaded_bytes*1000/Math.max(1,stats.elapsed_ms));
    return {...result,status:stats.unconfirmed?'paused':'verified'};
  });
}

function driveBatchTools(z,add,id,settings,enabled) {
  const doc = z.strictObject({doc_token:id,doc_type:z.enum(['doc','docx','sheet','bitable','mindnote','file','wiki','folder','synced_block','slides'])});
  add('drive.v1.meta.batchQuery','drive:drive.metadata:readonly',false,
    'Get metadata and URLs for up to 200 known Drive tokens. Check failed_list separately.',
    {request_docs:z.array(doc).min(1).max(200),with_url:z.boolean().default(true)},
    ({api},a)=>api('POST','/drive/v1/metas/batch_query',a));
  add('drive.v1.directory.upload',['space:document:retrieve','space:folder:create','drive:file:upload','drive:file:download'],true,
    'Preview contents of one explicitly chosen local directory to an explicit Drive folder. Includes subfolders. Review paths, exclusions, conflicts and inherited access before repeating with confirm and preview_id. Re-preview after a pause. Never overwrites.',
    {directory:z.string().refine(path.isAbsolute),folder_token:id,exclude:z.array(z.string()).max(1000).default([]),
      reuse:z.boolean().default(true),preview_id:z.string().regex(/^[a-f0-9]{64}$/).optional(),confirm:z.boolean().default(false)},
    async (ctx,args)=>{
      try { return await directory(ctx,args,settings,enabled.has('docs:document:copy')); }
      catch(e) {
        if (/^(Source, destination|Resolve or exclude|Select a smaller|Select a specific|Could not verify|Unreadable transfer)/.test(e.message)) throw e;
        throw Error('Cannot prepare directory transfer. Check local access, sign-in, folder permissions and checkpoint storage.');
      }
    });
}
module.exports = { driveBatchTools };
