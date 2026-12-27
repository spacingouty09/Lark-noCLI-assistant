'use strict';

// Decide what a push to main should do: publish, finish a missing GitHub Release, or nothing.
// Prints GitHub Actions outputs. `notes` prints the changelog section for the release.
const fs = require('node:fs');
const path = require('node:path');

function section(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex(line => line.startsWith('## ') && line.slice(3).split(' ')[0] === version);
  if (start < 0) return null;
  const length = lines.slice(start + 1).findIndex(line => line.startsWith('## '));
  const body = lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n').trim();
  return { ready: lines[start].trim() === '## ' + version, body };
}

function newer(a, b) {
  const [x, y] = [a, b].map(value => value.split(/[.-]/).slice(0, 3).map(Number));
  const index = x.findIndex((value, i) => value !== y[i]);
  return index >= 0 && x[index] > y[index];
}

async function lookup(get, url, headers) {
  const response = await get(url, { headers, signal: AbortSignal.timeout(20000) });
  if (response.status === 404) return null;
  if (!response.ok) throw Error('Lookup failed with ' + response.status + ': ' + url);
  return response.json();
}

async function plan({ name, version, changelog, readmes, repository, token, get = fetch }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return { action: 'skip', reason: version + ' is not a stable version.' };
  const entry = section(changelog, version);
  if (!entry?.ready) {
    return { action: 'skip', reason: 'CHANGELOG.md has no plain "## ' + version + '" heading, so it is not marked ready.' };
  }
  const registry = await lookup(get, 'https://registry.npmjs.org/' + name);
  const published = registry?.versions?.[version];
  const release = await lookup(get, 'https://api.github.com/repos/' + repository + '/releases/tags/v' + version,
    { Accept: 'application/vnd.github+json', ...(token ? { Authorization: 'Bearer ' + token } : {}) });
  if (published && release) return { action: 'skip', reason: version + ' is already published and released.' };
  if (published) {
    return { action: 'release', integrity: published.dist.integrity, reason: version + ' is on npm but has no GitHub Release.' };
  }
  if (!entry.body) throw Error('The changelog section for ' + version + ' is empty.');
  const latest = registry?.['dist-tags']?.latest;
  if (latest && !newer(version, latest)) throw Error(version + ' is not newer than ' + latest + ' on npm.');
  for (const [file, text] of Object.entries(readmes)) {
    const pins = [...text.matchAll(new RegExp(name + '@(\\d+\\.\\d+\\.\\d+)', 'g'))].map(match => match[1]);
    const stale = pins.find(pin => pin !== version);
    if (stale) throw Error(file + ' still tells users to install ' + stale + '. Change it to ' + version + '.');
  }
  return { action: 'publish', reason: version + ' is ready and not on npm.' };
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const { name, version } = JSON.parse(read('package.json'));
  if (process.argv[2] === 'notes') return console.log(section(read('CHANGELOG.md'), version).body);
  const result = await plan({
    name, version, changelog: read('CHANGELOG.md'),
    readmes: { 'README.md': read('README.md'), 'README.zh-CN.md': read('README.zh-CN.md') },
    repository: process.env.GITHUB_REPOSITORY || 'spacingouty09/Lark-noCLI-assistant', token: process.env.GH_TOKEN,
  });
  console.log(result.action + ': ' + result.reason);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT,
      'action=' + result.action + '\nversion=' + version + '\nintegrity=' + (result.integrity || '') + '\n');
  }
}

module.exports = { plan, section, newer };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
