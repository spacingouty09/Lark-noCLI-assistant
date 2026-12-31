'use strict';

const { isDeepStrictEqual } = require('node:util');
const read = 'sheets:spreadsheet:read';
const edit = 'sheets:spreadsheet:write_only';
const meta = 'sheets:spreadsheet.meta:read';
const address = /^([A-Za-z0-9_-]+)!([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?$/;
const column = letters => [...letters].reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0);
function dimensions(range) {
  const [,sheet,x,y,endX=x,endY=y] = address.exec(range);
  const left = column(x), right = column(endX), top = Number(y), bottom = Number(endY);
  if (right < left || bottom < top || right-left >= 100 || bottom-top >= 5000)
    throw Error('Use a forward range of at most 5000 rows by 100 columns.');
  return { sheet, left, right, top, bottom };
}

function validateWrites(ranges) {
  const seen = [];
  let rows = 0;
  for (const { range, values } of ranges) {
    const box = dimensions(range);
    if (seen.some(b => b.sheet === box.sheet && b.left <= box.right && box.left <= b.right &&
        b.top <= box.bottom && box.top <= b.bottom)) throw Error('Overlapping updates.');
    seen.push(box);
    rows += values.length;
    if (rows > 5000 || values.length !== box.bottom-box.top+1 ||
        values.some(row => row.length !== box.right-box.left+1))
      throw Error('Values must fit each range exactly, with at most 5000 total rows.');
  }
}

const path = (token, v = 3) => '/sheets/v' + v + '/spreadsheets/' + token;
// Lark's old values_batch_get can reject granular user scopes even when the
// single-range endpoint succeeds. Preserve order and avoid mixed revisions.
async function readRanges(api, token, ranges, render) {
  const valueRanges = [];
  let revision;
  for (const range of ranges) {
    // The v2 values endpoint rejects single coordinates (90202). Other APIs accept them.
    const coords = range.split('!')[1];
    const rectangle = coords.includes(':') ? range : range + ':' + coords;
    const data = await api('GET',path(token,2) + '/values/' + rectangle,undefined,
      render ? {valueRenderOption:render} : {});
    if (!data.valueRange) throw Error('Range unavailable.');
    if (revision != null && data.revision != null && revision !== data.revision)
      throw Error('Spreadsheet changed during read. Refresh the ranges.');
    revision = data.revision ?? revision;
    valueRanges.push(data.valueRange);
  }
  return {revision,valueRanges};
}

// Only these fixed tools are reachable. Clients cannot supply a route or arbitrary operation.
async function cellsApi(api, token, sheet, tool, input) {
  const endpoint = /^(get_|search_|verify_|history_list$|history_revert_status$)/.test(tool) ? 'invoke_read' : 'invoke_write';
  const data = await api('POST','/sheet_ai/v2/spreadsheets/'+token+'/tools/'+endpoint,
    {tool_name:tool,input:JSON.stringify({excel_id:token,sheet_id:sheet,...input})});
  const out = typeof data.output === 'string' ? JSON.parse(data.output) : data.output;
  if (!out || out.error || out.success === false || out.error_message)
    throw Error('Lark did not confirm the Sheets operation. Check the range before retrying.');
  return out;
}

function asCell(value) {
  if (value?.type === 'formula') return {formula:value.text};
  if (value?.type === 'url') return {rich_text:[{...value,type:'link'}]};
  if (value?.type === 'multipleValue') return {multiple_values:value.values.map(v => ({value:v}))};
  return {value};
}

async function applyRanges(api, token, updates) {
  const results = [];
  for (const {range,cells} of updates) {
    const [sheet,coords] = range.split('!');
    try {
      const result = await cellsApi(api,token,sheet,'set_cell_range',{range:coords,cells});
      results.push({range,result});
    } catch (error) {
      if (!results.length) throw error;
      throw Error('Completed ranges: '+results.map(r=>r.range).join(', ')+'. Unverified: '+range+
        '. The remaining ranges were not attempted. Re-read before retrying.');
    }
  }
  return {results};
}

// Lark may return one dropdown value as text before the rule and as a list after it.
const plain = value => value?.type === 'multipleValue' ? value.values.join(',') : value ?? null;

async function setDropdown(api, { spreadsheet_token: token, range, options, multiple, colors, highlight }) {
  const box = dimensions(range), [sheet,coords] = range.split('!');
  const rows = box.bottom-box.top+1, cols = box.right-box.left+1;
  if (rows*cols > 5000) throw Error('Set a dropdown on at most 5000 cells per call.');
  if (new Set(options).size !== options.length) throw Error('Options must be different from each other.');
  if (colors?.length > options.length) throw Error('Supply at most one color per option.');
  const values = async () => {
    const got = (await readRanges(api,token,[range])).valueRanges[0].values ?? [];
    return Array.from({length:rows},(_,r) => Array.from({length:cols},(_,c) => plain(got[r]?.[c])));
  };
  const before = await values();
  const rule = {type:'list',items:options,support_multiple_values:multiple};
  if (colors) rule.highlight_colors = colors;
  if (highlight !== undefined) rule.enable_highlight = highlight;
  // Only the rule is sent, so Lark keeps each cell's value and formatting.
  await cellsApi(api,token,sheet,'set_cell_range',
    {range:coords,cells:Array.from({length:rows},() => Array(cols).fill({data_validation:rule}))});
  let after, checked = 0;
  try {
    after = await values();
    const seen = await cellsApi(api,token,sheet,'get_cell_ranges',
      {ranges:[coords],include_styles:false,max_chars:500000,cell_limit:5000});
    for (const cell of seen.ranges.flatMap(r => r.cells.flat())) {
      const now = cell?.data_validation;
      if (now?.type !== 'list' || !isDeepStrictEqual(now.items,options) || !!now.support_multiple_values !== multiple)
        throw Error('Rule mismatch.');
      checked++;
    }
    if (!checked) throw Error('No cells returned.');
  } catch {
    throw Error('Lark accepted the dropdown but it could not be verified. Inspect the range before retrying.');
  }
  if (!isDeepStrictEqual(after,before))
    throw Error('The dropdown was set, but cell values differ from before. Someone may have edited the range. Review it before continuing.');
  const known = new Set(options);
  const unlisted = [...new Set(before.flat().filter(v => v !== null && v !== '' && !known.has(String(v)) &&
    !(multiple && String(v).split(',').every(t => known.has(t)))).map(v => typeof v === 'object' ? JSON.stringify(v) : String(v)))];
  return {range,options,multiple,cells:rows*cols,cells_checked:checked,values_unchanged:true,
    ...(unlisted.length && {values_not_in_options:unlisted.slice(0,50)})};
}

async function listTabs(api, token) {
  const { sheets } = await api('GET',path(token) + '/sheets/query');
  if (!Array.isArray(sheets)) throw Error('Tab list unavailable.');
  return sheets;
}
// Lark refuses the older sheets_batch_update route without the broad sheets:spreadsheet scope.
const changeTab = (api, token, sheet, input) => cellsApi(api,token,sheet,'modify_workbook_structure',input);
const tabInfo = tab => ({sheet_id:tab.sheet_id,title:tab.title,position:tab.index+1,hidden:!!tab.hidden});
function findTab(tabs, id) {
  const tab = tabs.find(s => s.sheet_id === id);
  if (!tab) throw Error('No tab has this sheet_id. Nothing was changed.');
  return tab;
}
// The name check also makes retrying an add or copy after an uncertain result safe.
function checkTitle(tabs, title) {
  if (tabs.some(s => s.title?.toLowerCase() === title.toLowerCase()))
    throw Error('A tab with this name already exists. Nothing was changed.');
}
function checkPosition(position, max) {
  if (position > max) throw Error('Position is past the end. Use at most ' + max + '.');
}

async function addTab(api, token, before, title, sheet, input) {
  await changeTab(api,token,sheet,input);
  const known = new Set(before.map(s => s.sheet_id));
  const after = await listTabs(api,token).catch(() => []);
  const tab = after.find(s => s.title === title && !known.has(s.sheet_id));
  if (!tab) throw Error('Lark accepted the request but the new tab was not found. List tabs before retrying.');
  return tabInfo(tab);
}

async function createTab(api, { spreadsheet_token: token, title, position }) {
  const tabs = await listTabs(api,token);
  checkTitle(tabs,title);
  checkPosition(position,tabs.length+1);
  const index = position ? position-1 : tabs.length;
  return addTab(api,token,tabs,title,undefined,{operation:'create',sheet_name:title,target_index:index});
}

async function copyTab(api, { spreadsheet_token: token, sheet_id: sheetId, title }) {
  const tabs = await listTabs(api,token);
  findTab(tabs,sheetId);
  checkTitle(tabs,title);
  return addTab(api,token,tabs,title,sheetId,{operation:'duplicate',new_name:title});
}

async function updateTab(api, { spreadsheet_token: token, sheet_id: sheetId, title, position, hidden }) {
  if (title === undefined && position === undefined && hidden === undefined)
    throw Error('Supply a title, position or hidden value.');
  const tabs = await listTabs(api,token);
  const current = findTab(tabs,sheetId);
  if (title !== undefined) checkTitle(tabs.filter(s => s !== current),title);
  checkPosition(position,tabs.length);
  if (hidden && !tabs.some(s => s !== current && !s.hidden)) throw Error('A spreadsheet needs at least one visible tab.');
  const steps = [];
  if (title !== undefined && title !== current.title) steps.push({operation:'rename',new_name:title});
  if (position !== undefined && position-1 !== current.index)
    steps.push({operation:'move',source_index:current.index,target_index:position-1});
  if (hidden !== undefined && hidden !== !!current.hidden) steps.push({operation:hidden ? 'hide' : 'unhide'});
  if (!steps.length) return {...tabInfo(current),changed:false};
  const done = [];
  for (const step of steps) {
    try { await changeTab(api,token,sheetId,step); }
    catch (error) {
      if (!done.length) throw error;
      const { code, msg } = error?.response?.data ?? {};
      throw Error('Completed: ' + done.join(', ') + '. Unverified: ' + step.operation + ' (' +
        (msg ? 'Lark ' + code + ': ' + msg : error.message) + '). List tabs before retrying.');
    }
    done.push(step.operation);
  }
  const tab = (await listTabs(api,token).catch(() => [])).find(s => s.sheet_id === sheetId);
  if (!tab) throw Error('Lark accepted the change but it could not be checked. List tabs before retrying.');
  const now = tabInfo(tab);
  if ((title !== undefined && now.title !== title) || (position !== undefined && now.position !== position) ||
      (hidden !== undefined && now.hidden !== hidden))
    throw Error('Lark accepted the change but the tab is now ' + JSON.stringify(now) + '. Review before retrying.');
  return {...now,changed:true};
}

function sheetTools(z, add, id, enabled) {
  const canRead = enabled.has(read);
  const book = { spreadsheet_token: id };
  const title = z.string().trim().min(1).max(255);
  const range = z.string().max(180).regex(address).describe('Sheet ID and explicit A1 coordinates, e.g. abc123!A1:C4.');
  const ranges = z.array(range).min(1).max(20);
  const confirm = z.literal(true).describe('Only after the user authorizes these changes.');
  const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
  const border = z.strictObject({ style: z.enum(['solid','dashed','dotted','double','none']),
    weight: z.enum(['thin','medium','thick']).default('thin'), color: color.default('#000000') }).optional();
  const link = z.strictObject({ type: z.literal('url'), text: z.string().min(1).max(50000),
    link: z.string().url().regex(/^https?:\/\//i) });
  require('./sheet-links.cjs').appendLinksTool(z,add,book,range,link,color,cellsApi);
  const formula = z.strictObject({ type: z.literal('formula'), text: z.string().min(2).max(50000).startsWith('=') });
  // Lark joins several dropdown values with commas, so one option cannot contain a comma.
  const option = z.string().trim().min(1).max(500).regex(/^[^,]*$/,'Dropdown options cannot contain commas.');
  const tags = z.strictObject({ type: z.literal('multipleValue'), values: z.array(option).min(1).max(100)
    .refine(v => new Set(v).size === v.length,'Repeated value.') });
  const cell = z.union([z.string().max(50000),z.number(),z.boolean(),link,formula,tags]);
  const matrix = z.array(z.array(cell).min(1).max(100)).min(1).max(5000);

  add('sheets.v3.spreadsheet.create','sheets:spreadsheet:create',true,
    'Create a Lark spreadsheet in My Space or an accessible folder.',{ title, folder_token: id.optional(), confirm },
    ({api},{confirm,...data}) => api('POST','/sheets/v3/spreadsheets',data));
  add('sheets.v3.spreadsheet.get',meta,false,'Read spreadsheet metadata by token.',book,
    ({api},a) => api('GET',path(a.spreadsheet_token)));
  add('sheets.v3.spreadsheet.patch','sheets:spreadsheet.meta:write_only',true,
    'Rename the spreadsheet, leaving cells and tabs alone.',{...book,title,confirm},
    ({api},a) => api('PATCH',path(a.spreadsheet_token),{title:a.title}));
  add('sheets.v3.sheet.query',read,false,'List tabs, sheet IDs, names and dimensions for an existing workbook.',book,
    ({api},a) => api('GET',path(a.spreadsheet_token) + '/sheets/query'));
  add('sheets.v2.sheet.create',[read,edit],true,
    'Add one empty tab to an existing workbook, last unless a one-based position is given. Rejects a name already in use. Returns the new sheet_id.',
    {...book,title,position:z.number().int().min(1).max(10000).optional(),confirm},
    ({api},a) => createTab(api,a));
  add('sheets.v2.sheet.update',[read,edit],true,
    'Rename, move, hide or show one existing tab. Only supplied fields change, and cells are left alone. Position is one-based. Get sheet_id from the tab list.',
    {...book,sheet_id:id,title:title.optional(),position:z.number().int().min(1).max(10000).optional(),
      hidden:z.boolean().optional(),confirm},
    ({api},a) => updateTab(api,a));
  add('sheets.v2.sheet.copy',[read,edit],true,
    'Duplicate one tab with its contents inside the same workbook under a new name. The original is unchanged. Returns the new sheet_id and its position.',
    {...book,sheet_id:id,title,confirm},
    ({api},a) => copyTab(api,a));
  add('sheets.v2.values.batchGet',read,false,
    'Read one or more ranges. Omit render for native cell data. Use Formula to inspect formulas.',
    {...book,ranges,render:z.enum(['ToString','Formula','FormattedValue','UnformattedValue']).optional()},
    ({api},a) => readRanges(api,a.spreadsheet_token,a.ranges,a.render));
  add('sheets.v2.cells.inspect',read,false,
    'Read values, formulas and formatting in a single range. If has_more is true, request smaller ranges.',
    {...book,range,formulas:z.boolean().default(true),
      conditional_formats:z.boolean().optional().describe('Include the colors that conditional formatting rules currently apply.'),
      clipped:z.boolean().optional().describe('Report cells whose content does not fit.')},({api},a) => {
      const [sheet,coords] = a.range.split('!');
      return cellsApi(api,a.spreadsheet_token,sheet,'get_cell_ranges',
        {ranges:[coords],include_styles:true,max_chars:60000,cell_limit:10000,
          ...(a.formulas ? {value_render_option:'formula'} : {}),
          ...(a.conditional_formats ? {include_conditional_format_style:true} : {}),
          ...(a.clipped ? {include_truncation_info:true} : {})});
    });
  add('sheets.v2.values.batchUpdate',edit,true,
    'Write exact cell rectangles including URL, formula and multi-select dropdown cells. To put several dropdown options in one cell, use {"type":"multipleValue","values":["A","B"]} after sheets_v2_dropdown_set with multiple, never text joined with commas. Preview changes first. With read access, pass expected native values to reject stale edits. Re-read after writing.',
    {...book,updates:z.array(z.strictObject({range,values:matrix,expected:z.array(z.array(z.unknown())).optional()})).min(1).max(20),confirm},
    async ({api},a) => {
      validateWrites(a.updates);
      const guarded = a.updates.filter(x => x.expected);
      if (guarded.length) {
        if (!canRead) throw Error('Expected values require Sheets read access.');
        const current = await readRanges(api,a.spreadsheet_token,guarded.map(x => x.range));
        if (current.valueRanges?.length !== guarded.length || guarded.some((x,i) =>
            !isDeepStrictEqual(current.valueRanges[i]?.values,x.expected))) throw Error('Cells changed or unreadable. Review before retrying.');
      }
      return applyRanges(api,a.spreadsheet_token,a.updates.map(({range,values}) =>
        ({range,cells:values.map(row=>row.map(asCell))})));
    });
  add('sheets.v2.dropdown.set',[read,edit],true,
    'Put a dropdown list on every cell in one range, replacing any existing dropdown there. Set multiple to allow several options per cell. Cell values are kept and checked afterwards. values_not_in_options lists existing values the dropdown does not offer.',
    {...book,range,options:z.array(option).min(1).max(500),multiple:z.boolean().default(false),
      colors:z.array(color).min(1).max(500).optional().describe('Background per option, in order. Omit for Lark defaults.'),
      highlight:z.boolean().optional().describe('False removes option colors.'),confirm},
    ({api},a) => setDropdown(api,a));
  add('sheets.v2.dimension.insert',edit,true,
    'Insert rows or columns before a one-based position. Existing cells shift. Check current layout before retrying.',
    {...book,sheet_id:id,axis:z.enum(['ROWS','COLUMNS']),position:z.number().int().min(1).max(10000000),
      count:z.number().int().min(1).max(5000),inherit:z.enum(['BEFORE','AFTER']).optional(),confirm},
    ({api},a) => {
      const preceding = a.inherit === 'BEFORE';
      if (preceding && a.position === 1) throw Error('No preceding row or column to inherit from.');
      const anchor = preceding ? a.position-1 : a.position;
      let position = String(anchor);
      if (a.axis === 'COLUMNS') {
        let n = anchor;
        position = '';
        while (n > 0) {
          n--;
          position = String.fromCharCode(65+n%26) + position;
          n = Math.floor(n/26);
        }
      }
      return cellsApi(api,a.spreadsheet_token,a.sheet_id,'modify_sheet_structure',
        {operation:'insert',side:preceding ? 'after' : 'before',position,count:a.count});
    });
  add('sheets.v2.styles.batchUpdate',edit,true,
    'Apply only the specified formatting to selected ranges without overwriting values. Covers colors, font, number format, alignment, wrapping and borders.',
    {...book,styles:z.array(z.strictObject({ranges,background:color.optional(),foreground:color.optional(),
      bold:z.boolean().optional(),italic:z.boolean().optional(),
      line:z.enum(['none','underline','line-through']).optional(),font_size:z.number().min(6).max(72).optional(),
      font_family:z.string().min(1).max(100).optional(),
      number_format:z.string().min(1).max(200).optional().describe('Pattern such as @ for text, 0.00, $#,##0.00 or yyyy/mm/dd.'),
      horizontal:z.enum(['left','center','right']).optional(),vertical:z.enum(['top','middle','bottom']).optional(),
      wrap:z.enum(['overflow','auto-wrap','word-clip']).optional(),
      borders:z.strictObject({top:border,bottom:border,left:border,right:border}).optional()
        .describe('Applied to every cell in the ranges.')})).min(1).max(20),confirm},
    ({api},a) => {
      let total = 0;
      const updates = a.styles.flatMap(({ranges,background,foreground,bold,italic,line,horizontal,vertical,wrap,borders,...font}) => {
        const style = Object.fromEntries(Object.entries({...font,font_line:line,horizontal_alignment:horizontal,
          vertical_alignment:vertical,word_wrap:wrap}).filter(([,v]) => v !== undefined));
        if (background) style.background_color = background;
        if (foreground) style.font_color = foreground;
        if (bold !== undefined) style.font_weight = bold ? 'bold' : 'normal';
        if (italic !== undefined) style.font_style = italic ? 'italic' : 'normal';
        const change = {...(Object.keys(style).length && {cell_styles:style}),
          ...(borders && Object.keys(borders).length && {border_styles:borders})};
        if (!Object.keys(change).length) throw Error('Supply at least one style.');
        return ranges.map(range => {
          const b = dimensions(range), rows = b.bottom-b.top+1, cols = b.right-b.left+1;
          total += rows*cols;
          if (total > 10000) throw Error('Style at most 10000 cells per call.');
          return {range,cells:Array.from({length:rows},()=>Array(cols).fill(change))};
        });
      });
      return applyRanges(api,a.spreadsheet_token,updates);
    });
}
module.exports = { sheetTools, cellsApi, address };
