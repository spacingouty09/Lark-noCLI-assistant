// Refresh the scope validation catalog from the public directory used by Lark's docs.
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const url = 'https://open.larksuite.com/api/tools/scope/list';

async function refresh() {
  const result = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept-Language': 'en-US' },
    body: '{}',
    signal: AbortSignal.timeout(30000),
  });
  if (!result.ok) throw new Error('Directory returned HTTP ' + result.status);
  const { code, data } = await result.json();
  if (code !== 0 || !data?.scopes?.length) throw new Error('Empty or invalid scope directory.');
  const products = new Map(data.bizInfos.map(product => [product.name, product.desc]));
  const catalog = data.scopes.filter(scope => scope.supportAppTypes.includes('custom')).map(scope => {
    if (!scope.name || !scope.supportIdentityTypes.length ||
        scope.supportIdentityTypes.some(kind => kind !== 1 && kind !== 2)) {
      throw new Error('Unrecognized scope or identity. Review the directory before refreshing.');
    }
    return {
      id: scope.name, label: scope.desc || scope.name, area: products.get(scope.bizTag) || scope.bizTag,
      identities: ['user', 'tenant'].filter((kind, i) => scope.supportIdentityTypes.includes(i + 1)),
      tags: scope.tags,
    };
  });
  if (!catalog.length || new Set(catalog.map(scope => scope.id)).size !== catalog.length) {
    throw new Error('Empty or duplicate custom-app scopes.');
  }
  catalog.sort((a, b) => a.area.localeCompare(b.area, 'en') || a.label.localeCompare(b.label, 'en') || a.id.localeCompare(b.id, 'en'));
  const date = new Date().toISOString().slice(0, 10);
  const contents = '// Custom-app entries from ' + url + ' (' + date + ').\nconst larkScopeCatalog = [\n' +
    catalog.map(scope => '  ' + JSON.stringify(scope)).join(',\n') +
    '\n];\nif (typeof module !== "undefined") module.exports = larkScopeCatalog;\n';
  const target = path.join(__dirname, 'catalog.js');
  const temporary = target + '.' + process.pid + '.tmp';
  try {
    await fs.writeFile(temporary, contents, { flag: 'wx' });
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  console.log('Updated ' + catalog.length + ' custom-app scopes.');
}
refresh().catch(error => { console.error(error.message); process.exitCode = 1; });
