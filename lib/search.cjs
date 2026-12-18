'use strict';

// Keep the old MCP name and response for saved prompts. Both names use search v2.
function searchTools(z, add) {
  const types = ['DOC', 'SHEET', 'BITABLE', 'MINDNOTE', 'FILE', 'WIKI', 'DOCX', 'FOLDER', 'CATALOG', 'SLIDES', 'SHORTCUT'];
  const ids = z.array(z.string().min(1)).min(1);
  const period = z.object({ start: z.number().int().optional(), end: z.number().int().optional() });
  const filter = {
    creator_ids: ids.optional(), chat_ids: ids.optional(), sharer_ids: ids.optional(),
    original_creator_ids: ids.optional(), doc_types: z.array(z.enum(types)).optional(),
    only_title: z.boolean().optional(), only_comment: z.boolean().optional(),
    open_time: period.optional(), create_time: period.optional(), my_edit_time: period.optional(),
    my_comment_time: period.optional(),
    sort_type: z.enum(['DEFAULT_TYPE', 'OPEN_TIME', 'EDIT_TIME', 'EDIT_TIME_ASC', 'ENTITY_CREATE_TIME_ASC',
      'ENTITY_CREATE_TIME_DESC', 'CREATE_TIME', 'CREATE_TIME_ASC']).optional(),
  };
  const pageToken = z.string().min(1).optional();
  const request = (api, data) => api('POST', '/search/v2/doc_wiki/search', data);
  add('search.v2.docWiki.search', 'search:docs:read', false,
    'Search accessible Docs and Wiki by keyword. Omit both filters for both sources. Supply one filter for only that source. Pass page_token unchanged to continue.',
    {
      query: z.string().min(1), page_size: z.number().int().min(1).max(20).optional(), page_token: pageToken,
      doc_filter: z.strictObject({ ...filter, folder_tokens: ids.optional() }).optional(),
      wiki_filter: z.strictObject({ ...filter, space_ids: ids.optional() }).optional(),
    }, async ({ api }, args) => {
      if (!args.doc_filter && !args.wiki_filter) Object.assign(args, { doc_filter: {}, wiki_filter: {} });
      const data = await request(api, args);
      return { ...data, res_units: data.res_units || [] };
    });

  add('docx.builtin.search', 'search:docs:read', false,
    'Search Docs and Wiki via v2 using the original data.search_key interface. Prefer page_token to offset. For native filters use search_v2_docWiki_search.',
    { data: z.object({
      search_key: z.string().min(1), count: z.number().int().min(0).max(50).optional(),
      offset: z.number().int().min(0).max(199).optional(), page_token: pageToken,
      docs_types: z.array(z.enum(types.map(t => t.toLowerCase()))).optional(),
      owner_ids: ids.optional(), chat_ids: ids.optional(),
    }) }, async ({ api }, { data }) => {
      const { search_key: query, count = 10, offset = 0, docs_types, owner_ids, chat_ids } = data;
      if (offset && data.page_token) throw new Error('Choose either offset or page_token.');
      const filter = {};
      if (owner_ids) filter.creator_ids = owner_ids;
      if (chat_ids) filter.chat_ids = chat_ids;
      if (docs_types?.length) filter.doc_types = [...new Set(docs_types.flatMap(t =>
        t === 'doc' ? ['DOC', 'DOCX'] : [t.toUpperCase()]))];
      let cursor = data.page_token, page;
      const units = [];
      const seen = new Set();
      do {
        const size = Math.min(20, Math.max(1, offset + count - units.length));
        page = await request(api, { query, page_size: size, doc_filter: filter, wiki_filter: filter,
          ...(cursor && { page_token: cursor }) });
        units.push(...(page.res_units || []));
        cursor = page.has_more ? page.page_token : undefined;
        if (cursor && seen.has(cursor)) throw new Error('Repeated search cursor from Lark.');
        seen.add(cursor);
      } while (cursor && units.length < offset + count && seen.size < 15);
      const docs_entities = units.slice(offset, offset + count).map(unit => {
        const meta = unit.result_meta || {};
        return { docs_token: meta.token, docs_type: meta.doc_types?.toLowerCase(), entity_type: unit.entity_type,
          title: unit.title_highlighted?.replace(/<\/?(?:em|b|highlight)>/gi, ''), owner_id: meta.owner_id, url: meta.url };
      });
      return { docs_entities, total: page.total, has_more: !!page.has_more, page_token: cursor };
    });
}
module.exports = { searchTools };
