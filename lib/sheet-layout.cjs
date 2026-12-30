'use strict';

const { cellsApi, address } = require('./sheets.cjs');
const scopes = ['sheets:spreadsheet:read', 'sheets:spreadsheet:write_only'];
const read = scopes[0];

const letters = n => {
  let out = '';
  while (n > 0) {
    n--;
    out = String.fromCharCode(65 + n % 26) + out;
    n = Math.floor(n / 26);
  }
  return out;
};
// Lark names rows 2:4 and columns B:D.
const span = ({ axis, position, count }) => [position, position + count - 1]
  .map(n => axis === 'ROWS' ? n : letters(n)).join(':');

// Each kind has one read tool, one write tool and its own ID field. Deleting is in guarded-tools.cjs.
const kinds = {
  chart: ['get_chart_objects', 'manage_chart_object', 'chart_id'],
  filter: ['get_filter_objects', 'manage_filter_object', 'filter_id'],
  filter_view: ['get_filter_view_objects', 'manage_filter_view_object', 'view_id'],
  pivot_table: ['get_pivot_table_objects', 'manage_pivot_table_object', 'pivot_table_id'],
  conditional_format: ['get_conditional_format_objects', 'manage_conditional_format_object', 'conditional_format_id'],
  sparkline: ['get_sparkline_objects', 'manage_sparkline_object', 'group_id'],
  floating_image: ['get_float_image_objects', 'manage_float_image_object', 'float_image_id'],
};
const propertiesHelp = [
  'Settings for the kind. List an existing object to see its shape.',
  'filter and filter_view: {range:"A1:F100" with the header row, view_name?, rules:[{column_index:"B",conditions:[{type:"multiValue",compare_type:"equal",values:["A"]}]}]}.',
  'Condition types: text (contains, equals, beginsWith...), number (greaterThan, between...), multiValue (equal, notEqual), color.',
  'pivot_table: {source:"\'Tab name\'!A1:D100", rows:[{field}], columns:[{field}], values:[{field,summarize_by}], range?:"F1"}.',
  'conditional_format: {rule_type, ranges:["A1:A99"], style:{back_color?,fore_color?}, attrs?}. rule_type is duplicateValues, uniqueValues, cellIs, containsText,',
  'timePeriod, containsBlanks, notContainsBlanks, dataBar, colorScale, rank, aboveAverage, expression or iconSet. cellIs attrs: [{compare_type:"greaterThan",value:"100"}].',
  'expression attrs: [{formula:["=$A1>0"]}].',
  'sparkline: {config?:{line_width}, sparklines:[{sparkline_id?, position:{row:1,col:"F"}, source:"\'Tab name\'!A2:E2"}]}, rows from zero.',
  'floating_image: {image_name, image_token, position:{row:0,col:"B"}, size:{width,height}}, rows from zero, token from drive_v1_media_upload as sheet_image.',
  'chart: {position, size, snapshot}. Use sheets_v2_chart_create for a new chart.',
].join(' ');

async function saveObject(api, a) {
  const [, tool, idField] = kinds[a.kind];
  // A tab has at most one filter, and Lark uses the tab ID for it.
  const objectId = a.kind === 'filter' ? a.sheet_id : a.object_id;
  if (a.operation === 'update' && !objectId) throw Error('Supply the object_id to update.');
  if (a.operation === 'create' && a.object_id) throw Error('Omit object_id when creating.');
  if (!a.sheet_id && !(a.kind === 'pivot_table' && a.operation === 'create'))
    throw Error('Supply the sheet_id. Only a new pivot table can omit it, to go on a new tab.');
  if (!Object.keys(a.properties).length) throw Error('Supply at least one property.');
  if (a.kind === 'sparkline' && a.operation === 'update' && a.properties.sparklines?.some(s => !s?.sparkline_id))
    throw Error('Each updated sparkline needs its sparkline_id. List the group first.');
  return cellsApi(api, a.spreadsheet_token, a.sheet_id, tool,
    { operation: a.operation, properties: a.properties, ...(a.operation === 'update' && { [idField]: objectId }) });
}

function sheetLayoutTools(z, add, id) {
  const confirm = z.literal(true).describe('Only after the user authorizes these changes.');
  const book = { spreadsheet_token: id };
  const tab = { ...book, sheet_id: id };
  const range = z.string().max(180).regex(address).describe('Sheet ID and explicit A1 coordinates, e.g. abc123!A1:C4.');
  const cellRange = range.refine(r => !r.includes(':'), 'Use a single cell.').describe('One cell, e.g. abc123!B2.');
  const search = {
    text: z.string().min(1).max(1000), in: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/).optional()
      .describe('Limit to coordinates such as A1:D99. Omit for the whole tab.'),
    match_case: z.boolean().optional(), whole_cell: z.boolean().optional(),
    formulas: z.boolean().optional().describe('Search formula text instead of results.'), regex: z.boolean().optional(),
  };
  const searchInput = a => {
    const options = Object.fromEntries(Object.entries({ match_case: a.match_case, match_entire_cell: a.whole_cell,
      match_formulas: a.formulas, use_regex: a.regex }).filter(([, v]) => v !== undefined));
    return { search_term: a.text, range: a.in, ...(Object.keys(options).length && { options }) };
  };
  const call = (api, a, tool, input) => cellsApi(api, a.spreadsheet_token, a.sheet_id, tool, input);
  const onRange = (api, a, tool, input) => {
    const [sheet, coords] = a.range.split('!');
    return cellsApi(api, a.spreadsheet_token, sheet, tool, { range: coords, ...input });
  };

  add('sheets.v2.sheet.layout', read, false,
    'Read a tab\'s row heights, column widths, hidden rows and columns, merged cells, groups and frozen panes.', tab,
    ({ api }, a) => call(api, a, 'get_sheet_structure', {}));
  add('sheets.v2.cells.find', read, false, 'Find cells on a tab by text or regular expression. Returns their coordinates.',
    { ...tab, ...search, offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(5000).default(200) },
    ({ api }, a) => call(api, a, 'search_data', { ...searchInput(a), offset: a.offset, max_matches: a.limit }));
  add('sheets.v2.csv.get', read, false, 'Read a range as CSV. Good for large tables, since it omits formatting.',
    { ...book, range, max_chars: z.number().int().min(100).max(500000).default(60000) },
    ({ api }, a) => onRange(api, a, 'get_range_as_csv', { max_chars: a.max_chars, max_rows: 5000 }));
  add('sheets.v2.object.list', read, false,
    'List charts, filters, filter views, pivot tables, conditional formats, sparklines or floating images on a tab with their IDs and settings.',
    { ...tab, kind: z.enum(Object.keys(kinds)), object_id: id.optional() },
    ({ api }, a) => call(api, a, kinds[a.kind][0], a.object_id ? { [kinds[a.kind][2]]: a.object_id } : {}));
  add('sheets.v2.formula.check', read, false, 'Scan formulas on up to 50 tabs for errors such as #REF! or #DIV/0!.',
    { ...book, sheet_ids: z.array(id).min(1).max(50) },
    ({ api }, a) => cellsApi(api, a.spreadsheet_token, undefined, 'verify_formula', { sheet_ids: a.sheet_ids }));
  add('sheets.v2.history.list', read, false,
    'List a workbook\'s edit history. Pass next_end_version as end_version for older entries.',
    { ...book, end_version: z.number().int().positive().optional() },
    ({ api }, a) => cellsApi(api, a.spreadsheet_token, undefined, 'history_list', { end_version: a.end_version }));
  add('sheets.v2.history.changes', read, false, 'Read the individual edits between two workbook revisions at most 20 apart.',
    { ...book, start_revision: z.number().int().min(0), end_revision: z.number().int().min(1) }, ({ api }, a) => {
      if (a.end_revision <= a.start_revision || a.end_revision - a.start_revision > 20)
        throw Error('Use a later end revision, at most 20 after the start.');
      return cellsApi(api, a.spreadsheet_token, undefined, 'get_changeset',
        { start_revision: a.start_revision, end_revision: a.end_revision });
    });

  add('sheets.v2.cells.replace', scopes, true,
    'Replace every match of some text on a tab. Run sheets_v2_cells_find with the same options first and show the user the matches.',
    { ...tab, ...search, replacement: z.string().max(50000), confirm },
    ({ api }, a) => call(api, a, 'replace_data', { ...searchInput(a), replace_term: a.replacement }));
  add('sheets.v2.csv.write', scopes, true,
    'Write CSV from one starting cell. A leading = becomes a formula. Stops if a target cell has content, unless overwrite is true.',
    { ...book, start: cellRange, csv: z.string().min(1).max(1000000), overwrite: z.boolean().default(false), confirm }, ({ api }, a) => {
      const [sheet, cell] = a.start.split('!');
      return cellsApi(api, a.spreadsheet_token, sheet, 'set_range_from_csv',
        { start_cell: cell, csv: a.csv, allow_overwrite: a.overwrite });
    });
  add('sheets.v2.cells.merge', scopes, true,
    'Merge a range into one cell, merge it by rows or columns, or unmerge it. A merge keeps only the top left value of each merged area.',
    { ...book, range, action: z.enum(['all', 'rows', 'columns', 'unmerge']), confirm },
    ({ api }, a) => onRange(api, a, 'merge_cells', a.action === 'unmerge' ? { operation: 'unmerge' } :
      { operation: 'merge', merge_type: a.action }));
  const lines = { axis: z.enum(['ROWS', 'COLUMNS']), position: z.number().int().min(1).max(10000000).describe('First row or column, from one.'),
    count: z.number().int().min(1).max(5000).default(1) };
  add('sheets.v2.dimension.update', scopes, true,
    'Hide, show, group, ungroup or resize rows or columns. Resize takes pixels, "standard", or "auto" for rows only.',
    { ...tab, ...lines, action: z.enum(['hide', 'show', 'group', 'ungroup', 'resize']),
      size: z.union([z.number().int().min(1).max(2000), z.enum(['standard', 'auto'])]).optional(),
      collapsed: z.boolean().optional().describe('For group. Start folded.'), confirm }, ({ api }, a) => {
      if ((a.action === 'resize') !== (a.size !== undefined)) throw Error('Supply size for a resize only.');
      if (a.action === 'resize') {
        if (a.size === 'auto' && a.axis === 'COLUMNS') throw Error('Lark cannot size columns automatically. Use pixels.');
        const size = typeof a.size === 'number' ? { type: 'pixel', value: a.size } : { type: a.size };
        return call(api, a, 'resize_range', { range: span(a), [a.axis === 'ROWS' ? 'resize_height' : 'resize_width']: size });
      }
      return call(api, a, 'modify_sheet_structure', { operation: a.action === 'show' ? 'unhide' : a.action, range: span(a),
        ...(a.action === 'group' && { group_state: a.collapsed ? 'fold' : 'expand' }) });
    });
  add('sheets.v2.dimension.move', scopes, true,
    'Move whole rows or columns so they sit before another row or column, counted from one in the current layout.',
    { ...tab, ...lines, before: z.number().int().min(1).max(10000000), confirm }, ({ api }, a) => {
      if (a.before >= a.position && a.before <= a.position + a.count) throw Error('This would not move anything.');
      return api('POST', '/sheets/v3/spreadsheets/' + a.spreadsheet_token + '/sheets/' + a.sheet_id + '/move_dimension',
        { source: { major_dimension: a.axis, start_index: a.position - 1, end_index: a.position + a.count - 2 },
          destination_index: a.before - 1 });
    });
  add('sheets.v2.sheet.freeze', scopes, true, 'Set how many top rows and left columns stay in view. Sets both. Use 0 to unfreeze.',
    { ...tab, rows: z.number().int().min(0).max(100), columns: z.number().int().min(0).max(100), confirm },
    ({ api }, a) => call(api, a, 'modify_sheet_structure', { operation: 'freeze', freeze_rows: a.rows, freeze_columns: a.columns }));
  add('sheets.v2.sheet.appearance', scopes, true, 'Change one tab\'s color, or show or hide its gridlines. One change per call.',
    { ...tab, tab_color: z.string().regex(/^#[a-fA-F0-9]{6}$/).optional(), gridlines: z.boolean().optional(), confirm }, ({ api }, a) => {
      if ((a.tab_color === undefined) === (a.gridlines === undefined)) throw Error('Supply either tab_color or gridlines.');
      return call(api, a, 'modify_workbook_structure', a.tab_color ? { operation: 'set_tab_color', tab_color: a.tab_color } :
        { operation: a.gridlines ? 'show_gridline' : 'hide_gridline' });
    });
  const destination = z.string().max(180).regex(address).describe('Top left destination cell or range with its sheet ID.');
  add('sheets.v2.range.copy', scopes, true,
    'Copy or move a range within a workbook, also to another tab. Replaces what is at the destination, so read it first. A move empties the source.',
    { ...book, range, destination, action: z.enum(['copy', 'move']).default('copy'),
      paste: z.enum(['all', 'values', 'formulas', 'formats']).default('all').describe('Copy only.'), confirm }, ({ api }, a) => {
      if (a.action === 'move' && a.paste !== 'all') throw Error('A move always includes everything.');
      const [sheet, target] = a.destination.split('!');
      const paste_type = { values: 'value_only', formulas: 'formula_only', formats: 'format_only' }[a.paste];
      return onRange(api, a, 'transform_range', { operation: a.action, destination_range: target,
        ...(sheet !== a.range.split('!')[0] && { destination_sheet_id: sheet }), ...(paste_type && { paste_type }) });
    });
  add('sheets.v2.range.fill', scopes, true,
    'Fill a neighboring range from sample cells, like dragging the fill handle. Continues a series, or repeats the cells and adjusts formulas.',
    { ...book, range, destination: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}(:[A-Z]{1,3}[1-9]\d{0,6})?$/).describe('Coordinates on the same tab, e.g. A3:A20.'),
      mode: z.enum(['series', 'copy']).default('series'), confirm },
    ({ api }, a) => onRange(api, a, 'transform_range', { operation: 'fill', destination_range: a.destination,
      fill_type: a.mode === 'copy' ? 'copyCells' : 'fillSeries' }));
  add('sheets.v2.range.sort', scopes, true, 'Sort the rows of a range by one or more columns. Include every column that belongs to the rows.',
    { ...book, range, by: z.array(z.strictObject({ column: z.string().regex(/^[A-Z]{1,3}$/), ascending: z.boolean().default(true) })).min(1).max(10),
      has_header: z.boolean().describe('True keeps the first row in place.'), confirm },
    ({ api }, a) => onRange(api, a, 'transform_range', { operation: 'sort', sort_conditions: a.by, has_header: a.has_header }));
  add('sheets.v2.cells.note', scopes, true, 'Set the note on one cell, replacing any note there. The cell value is kept.',
    { ...book, range: cellRange, note: z.string().min(1).max(5000), confirm },
    ({ api }, a) => onRange(api, a, 'set_cell_range', { cells: [[{ note: a.note }]] }));
  add('sheets.v2.cells.image', scopes, true,
    'Put an uploaded image inside one cell, replacing its content. Upload it first with drive_v1_media_upload as sheet_image with the spreadsheet token as parent_node.',
    { ...book, range: cellRange, image_token: id, width: z.number().int().min(1).max(10000), height: z.number().int().min(1).max(10000), confirm },
    ({ api }, a) => onRange(api, a, 'set_cell_range', { cells: [[{ rich_text: [{ type: 'embed-image', text: '',
      image_token: a.image_token, image_width: a.width, image_height: a.height }] }]] }));
  const label = z.string().min(1).max(255).optional();
  add('sheets.v2.chart.create', scopes, true,
    'Add a chart from a data range with headers. The first column holds the categories unless data_direction is row.',
    { ...tab, chart_type: z.enum(['column', 'bar', 'line', 'area', 'pie', 'scatter', 'combo', 'radar', 'bubble', 'waterfall', 'pareto']),
      data_range: z.string().min(3).max(1000).describe("With the tab name, e.g. 'Sheet1'!A1:C10."), title: label, subtitle: label,
      anchor: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}$/).optional().describe('Top left cell of the chart. Default is beside the data.'),
      width: z.number().int().min(100).max(4000).optional(), height: z.number().int().min(100).max(4000).optional(),
      data_direction: z.enum(['column', 'row']).optional(), stack: z.enum(['none', 'normal', 'percent']).optional(),
      legend_position: z.enum(['top', 'bottom', 'left', 'right', 'hidden']).optional(),
      data_labels: z.enum(['none', 'value', 'category', 'percentage', 'value_percentage', 'series']).optional(),
      x_axis_title: label, y_axis_title: label, confirm }, ({ api }, a) => {
      const { spreadsheet_token, sheet_id, confirm: _, anchor, width, height, ...chart } = a;
      if ((width === undefined) !== (height === undefined)) throw Error('Supply width and height together.');
      if (anchor) {
        const [, col, row] = /^([A-Z]+)(\d+)$/.exec(anchor);
        chart.position = { col, row: Number(row) - 1 };
      }
      if (width) chart.size = { width, height };
      return call(api, a, 'manage_chart_object', { operation: 'create', basic_chart: chart });
    });
  add('sheets.v2.object.save', scopes, true,
    'Create or update a filter, filter view, pivot table, conditional format, sparkline group, floating image or advanced chart. ' +
    'Before an update, list the object and send its complete settings, because most kinds replace the whole set. List it again afterwards to check.',
    { ...book, sheet_id: id.optional(), kind: z.enum(Object.keys(kinds)), operation: z.enum(['create', 'update']),
      object_id: id.optional().describe('Required for updates, except for filter.'),
      properties: z.record(z.string(), z.unknown()).describe(propertiesHelp), confirm },
    ({ api }, a) => saveObject(api, a));
}

module.exports = { sheetLayoutTools, kinds, span };
