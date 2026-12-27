'use strict';

const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

function segments(cell) {
  if (!cell || typeof cell !== 'object' || cell.formula || cell.multiple_values?.length ||
      cell.merged || cell.is_merged || cell.truncated || cell.has_more) {
    throw Error('Cannot safely append to this cell. Check formulas, merged cells and truncation.');
  }
  const runs = cell.rich_text;
  if (!runs?.length) {
    if ((!Object.hasOwn(cell, 'value') && Object.keys(cell).some(k=>!['cell_styles','border_styles','style'].includes(k))) || (cell.value != null && typeof cell.value !== 'string') ||
        cell.value?.startsWith('=') || cell.link || cell.hyperlink) throw Error('Expected plain text or editable rich text.');
    return cell.value ? [{type:'text',text:cell.value}] : [];
  }
  if (!Array.isArray(runs)) throw Error('Unrecognized rich text.');
  for (const run of runs) {
    const keys = run?.type === 'text' ? ['type','text','style'] : ['type','text','link'];
    if (!['text','link'].includes(run?.type) || typeof run.text !== 'string' ||
        Object.keys(run).some(k => !keys.includes(k)) ||
        (run.type === 'link' && !/^https?:\/\//i.test(run.link))) {
      throw Error('Existing link target or formatting cannot be preserved. Cell unchanged.');
    }
  }
  return runs;
}

function appendLinksTool(z, add, book, range, link, color, cellsApi) {
  add('sheets.v2.cells.appendLinks',['sheets:spreadsheet:read','sheets:spreadsheet:write_only'],true,
    'Preview appending distinct HTTPS/HTTP links to one cell. Review before and after, then repeat with confirm and the returned preview_id. Existing colors take priority. Re-preview after interruptions.',
    {...book,range:range.refine(r=>!r.includes(':')),links:z.array(link.omit({type:true})).min(1).max(100),
      colors:z.strictObject({background:color,foreground:color}).optional(),
      preview_id:z.string().regex(/^[a-f0-9]{64}$/).optional(),confirm:z.boolean().default(false)},
    async ({api},a)=>{
      const [sheet,coords] = a.range.split('!');
      const request = (tool,input) => cellsApi(api,a.spreadsheet_token,sheet,tool,input);
      async function inspect() {
        const result = await request('get_cell_ranges',{ranges:[coords],include_styles:true,
          max_chars:500000,cell_limit:1,value_render_option:'formula'});
        const ranges = result.ranges;
        const cells = ranges?.[0]?.cells;
        if (result.has_more || result.truncated || ranges?.length !== 1 || ranges[0].has_more ||
            cells?.length !== 1 || cells[0]?.length !== 1) throw Error('Expected one complete cell with styles.');
        const {row_indices:rows,col_indices:cols} = ranges[0];
        if (rows?.length!==1 || cols?.length!==1 || (cols[0]+String(rows[0])).toUpperCase()!==coords.toUpperCase())
          throw Error('Lark did not confirm the exact requested cell coordinates.');
        const cell = cells[0][0] ?? {value:null};
        return {rich_text:segments(cell),cell_styles:cell.cell_styles ?? cell.style ?? {}};
      }
      const before = await inspect();
      const rich_text = [...before.rich_text];
      const seen = new Set(rich_text.filter(r=>r.type==='link').map(r=>r.link));
      let added = 0;
      for (const {text,link} of a.links) {
        if (seen.has(link)) continue;
        seen.add(link);
        if (rich_text.length && !rich_text.at(-1).text.endsWith('\n')) rich_text.push({type:'text',text:'\n'});
        rich_text.push({type:'link',text,link});
        added++;
      }
      if (rich_text.reduce((n,r)=>n+r.text.length,0)>50000) throw Error('Cell exceeds 50000 characters.');
      const style = before.cell_styles;
      const colors = a.colors && !style.background_color && !style.font_color
        ? {background_color:a.colors.background,font_color:a.colors.foreground} : undefined;
      const after = {rich_text,cell_styles:{...style,...colors}};
      const preview_id = createHash('sha256').update(JSON.stringify([a.spreadsheet_token,a.range,before,after])).digest('hex');
      const preview = {range:a.range,before,after,added,duplicates:a.links.length-added,preview_id};
      if (!added && !colors) return {...preview,status:'unchanged'};
      if (!a.confirm) return {...preview,status:'preview'};
      if (a.preview_id !== preview_id) throw Error('Cell, styles or requested changes differ from preview. Preview again.');
      const patch = {...(added && {rich_text}),...(colors && {cell_styles:colors})};
      try {
        await request('set_cell_range',{range:coords,cells:[[patch]]});
        const actual = await inspect();
        if (isDeepStrictEqual(actual,after)) return {...preview,status:'verified'};
      } catch { /* A lost response may follow a successful write. Never replay it. */ }
      throw Error('Cell write unverified. Inspect the links and formatting before retrying.');
    });
}

module.exports = { appendLinksTool };
