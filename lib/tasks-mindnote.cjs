'use strict';

const read = 'task:task:read';
const write = 'task:task:writeonly';
const tasks = '/task/v2/tasks';
const mindnote = id => '/mindnote/v1/mindnotes/' + id + '/nodes';
const open = { user_id_type: 'open_id' };

function subtree(nodes, root) {
  const children = new Map(), byId = new Map();
  for (const node of nodes) {
    byId.set(node.node_id, node);
    if (!children.has(node.parent_id)) children.set(node.parent_id, []);
    children.get(node.parent_id).push(node.node_id);
  }
  if (!byId.has(root)) throw Error('Requested MindNote node was not found.');
  const selected = [], seen = new Set(), stack = [root];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    selected.push(byId.get(id));
    for (const child of (children.get(id) || []).slice().reverse()) stack.push(child);
  }
  return selected;
}

function taskAndMindnoteTools(z, add, id, enabled) {
  const confirm = z.literal(true).describe('Only after the user authorizes the proposed change.');
  const client_token = z.string().uuid().describe('Unique operation UUID. Reuse only for an identical retry.');
  const task_guid = z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  const summary = z.string().trim().min(1).max(600);
  const description = z.string().max(3000).optional();
  const due = z.strictObject({timestamp:z.string().regex(/^\d{13}$/).describe('Unix milliseconds'),
    is_all_day:z.boolean().optional()}).optional();
  add('task.v2.task.list',read,false,'Page through your assigned tasks. Supply completed to limit by completion status.',
    {completed:z.boolean().optional(),page_size:z.number().int().min(1).max(100).default(50),page_token:z.string().optional()},
    ({api},a) => api('GET',tasks,undefined,{...open,type:'my_tasks',...a}));
  add('task.v2.task.get',read,false,'Read one accessible task by GUID. Keep updated_at for guarded edits.',
    {task_guid},({api},a) => api('GET',tasks+'/'+a.task_guid,undefined,open));
  add('task.v2.task.create',write,true,'Create a task assigned to yourself. Supply a stable UUID for retries.',
    {summary,description,due,client_token,confirm},async ({api},{confirm,...data}) => {
      const owner = (await api('GET','/authen/v1/user_info')).open_id;
      if (!/^ou_[\w-]+$/.test(owner)) throw Error('Cannot verify assignee.');
      return api('POST',tasks,{...data,members:[{id:owner,type:'user',role:'assignee'}]},open);
    });
  add('task.v2.task.patch',write,true,
    'Update only supplied task fields. Description replaces the whole field. Pass expected_updated_at to guard a reviewed edit. completed_at is Unix milliseconds, or 0 to reopen.',
    {task_guid,summary:summary.optional(),description,due,completed_at:z.string().regex(/^(0|\d{13})$/).optional(),
      expected_updated_at:z.string().regex(/^\d+$/).optional(),confirm},
    async ({api},{task_guid,confirm,expected_updated_at,...fields}) => {
      const task = Object.fromEntries(Object.entries(fields).filter(([,v]) => v !== undefined));
      const update_fields = Object.keys(task);
      if (!update_fields.length) throw Error('Supply at least one change.');
      const url = tasks+'/'+task_guid;
      if (expected_updated_at) {
        if (!enabled.has(read)) throw Error('A guarded edit requires task read access.');
        const current = (await api('GET',url,undefined,open)).task;
        if (current?.guid !== task_guid || current.is_deleted || String(current.updated_at) !== expected_updated_at)
          throw Error('Task changed or is unavailable. Read it again.');
      }
      return api('PATCH',url,{task,update_fields},open);
    });
  const person = z.string().regex(/^ou_[A-Za-z0-9_-]+$/);
  const people = z.array(person).min(1).max(20).optional();
  const page_token = z.string().optional();
  add('task.v2.task.search',read,false,'Search tasks you can see by words, people, due date or completion.',
    {query:z.string().min(1).max(200).optional(),assignees:people,creators:people,followers:people,completed:z.boolean().optional(),
      due_after:z.string().datetime({offset:true}).optional(),due_before:z.string().datetime({offset:true}).optional(),page_token},
    ({api},a) => {
      const filter = Object.fromEntries(Object.entries({assignee_ids:a.assignees,creator_ids:a.creators,follower_ids:a.followers,
        is_completed:a.completed,due_time:a.due_after || a.due_before ? {start_time:a.due_after,end_time:a.due_before} : undefined})
        .filter(([,v]) => v !== undefined));
      if (!a.query && !Object.keys(filter).length) throw Error('Supply a query or a filter.');
      return api('POST',tasks+'/search',{query:a.query,...(Object.keys(filter).length && {filter})},{page_token:a.page_token});
    });
  add('task.v2.task.related',read,false,
    'List tasks related to you, including ones you created or follow. Use task_v2_task_list for tasks assigned to you.',
    {completed:z.boolean().optional(),page_size:z.number().int().min(1).max(100).default(50),page_token},
    ({api},a) => api('GET','/task/v2/task_v2/list_related_task',undefined,{...open,...a}));
  add('task.v2.subtask.list',read,false,'List the subtasks of a task.',
    {task_guid,page_size:z.number().int().min(1).max(100).default(50),page_token},
    ({api},{task_guid,...params}) => api('GET',tasks+'/'+task_guid+'/subtasks',undefined,{...open,...params}));
  add('task.v2.subtask.create',write,true,
    'Add a subtask under a task you can edit. It has no assignee unless assign_to_me is true. Supply a stable UUID for retries.',
    {task_guid,summary,description,due,assign_to_me:z.boolean().default(false),client_token,confirm},
    async ({api},{task_guid,confirm,assign_to_me,...data}) => {
      if (assign_to_me) {
        const owner = (await api('GET','/authen/v1/user_info')).open_id;
        if (!person.safeParse(owner).success) throw Error('Cannot verify assignee.');
        data.members = [{id:owner,type:'user',role:'assignee'}];
      }
      return api('POST',tasks+'/'+task_guid+'/subtasks',data,open);
    });

  const canResolve = enabled.has('wiki:node:read');
  const target = canResolve ? {mindnote_id:id.optional(),wiki_token:id.optional()} : {mindnote_id:id};
  async function resolve(api,a) {
    if (Boolean(a.wiki_token) === Boolean(a.mindnote_id)) throw Error('Supply either mindnote_id or wiki_token.');
    if (a.mindnote_id) return a.mindnote_id;
    const {node} = await api('GET','/wiki/v2/spaces/get_node',undefined,{token:a.wiki_token});
    if (node?.obj_type !== 'mindnote' || !id.safeParse(node.obj_token).success)
      throw Error('This Wiki node does not resolve to an accessible MindNote.');
    return node.obj_token;
  }
  add('mindnote.v1.node.list','mindnote:node:read',false,
    'Read an existing MindNote. For Wiki search results use wiki_token or resolve to obj_token first. Optionally return one branch by root_node_id, retaining node IDs, parents and rich text.',
    {...target,root_node_id:id.optional()},async ({api},a) => {
      const mindnote_id = await resolve(api,a);
      const data = await api('GET',mindnote(mindnote_id),undefined,open);
      return {mindnote_id,...data,nodes:a.root_node_id ? subtree(data.nodes || [],a.root_node_id) : data.nodes || []};
    });
  const text = z.string().min(1).max(10000);
  const node = z.strictObject({parent_id:id.optional(),node_id:id.optional(),text,
    note:text.optional(),finish:z.boolean().optional(),
    highlight:z.enum(['red','yellow','pink','blue','cyan','olive','grey']).optional()});
  const segment = content => [{element_type:'text',text:{content}}];
  add('mindnote.v1.node.create','mindnote:node:create',true,
    'Append text nodes under an existing parent. For an explicit text update supply node_id and confirm_update instead of parent_id. No file creation, movement or deletion.',
    {...target,nodes:z.array(node).min(1).max(50),client_token,confirm,confirm_update:z.literal(true).optional()},
    async ({api},a) => {
      const nodes = a.nodes.map(({text,note,...n}) => {
        if (Boolean(n.node_id) === Boolean(n.parent_id) || (n.node_id && !a.confirm_update))
          throw Error('Supply parent_id for a new child or node_id and confirm_update for a replacement.');
        return {...n,texts:segment(text),...(note ? {notes:segment(note)} : {})};
      });
      return api('POST',mindnote(await resolve(api,a)),{nodes,client_token:a.client_token},open);
    });
}
module.exports = {taskAndMindnoteTools};
