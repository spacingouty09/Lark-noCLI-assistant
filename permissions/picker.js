'use strict';

const byId = id => document.getElementById(id);
const selected = { user: new Set(), tenant: new Set() };
const pageSize = 25;
let page = 0;
let request;

function selection() {
  return { scopes: {
    user: [...selected.user].sort(),
    tenant: [...selected.tenant].sort(),
  } };
}

function updateRequest() {
  request = undefined;
  byId('feedback').textContent = '';
  byId('review').hidden = true;
  const total = selected.user.size + selected.tenant.size;
  byId('count').textContent = selected.user.size + ' user · ' + selected.tenant.size + ' app permissions';
  const validApp = !byId('appId').value.trim() || /^cli_[a-zA-Z0-9]+$/.test(byId('appId').value.trim());
  byId('appId').setCustomValidity(validApp ? '' : 'Use an App ID beginning with cli_');
  byId('prepare').disabled = !total || !byId('reason').value.trim() || !validApp;
  const list = byId('summary');
  list.replaceChildren();
  for (const [identity, scopes] of Object.entries(selection().scopes)) {
    for (const scope of scopes) {
      const item = document.createElement('li');
      item.textContent = identity + ' · ' + scope;
      list.append(item);
    }
  }
}

function render() {
  const query = byId('search').value.trim().toLowerCase();
  const area = byId('area').value;
  const identity = byId('identity').value;
  const matches = larkScopeCatalog.filter(scope =>
    (!area || scope.area === area) && (!identity || scope.identities.includes(identity)) &&
    [scope.id, scope.label, scope.area].some(value => value.toLowerCase().includes(query)));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  byId('results').textContent = matches.length + ' matching scopes';
  byId('page').textContent = (page + 1) + ' / ' + pages;
  byId('prev').disabled = page === 0;
  byId('next').disabled = page + 1 >= pages;
  const rows = byId('rows');
  rows.replaceChildren();
  for (const scope of matches.slice(page * pageSize, (page + 1) * pageSize)) {
    const row = document.createElement('div');
    row.className = 'scope';
    const label = document.createElement('strong');
    label.textContent = scope.label;
    const code = document.createElement('code');
    code.textContent = scope.id;
    const choices = document.createElement('div');
    choices.className = 'choices';
    for (const kind of scope.identities.filter(kind => !identity || kind === identity)) {
      const option = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.setAttribute('aria-label', kind + ' ' + scope.id);
      checkbox.checked = selected[kind].has(scope.id);
      checkbox.disabled = scope.tags.includes('offline');
      checkbox.onchange = () => {
        if (checkbox.checked) selected[kind].add(scope.id);
        else selected[kind].delete(scope.id);
        updateRequest();
      };
      option.append(checkbox, kind === 'user' ? ' User' : ' App (tenant)');
      choices.append(option);
    }
    row.append(label, code, choices);
    if (scope.tags.length) {
      const status = document.createElement('small');
      status.textContent = 'Catalog status · ' + scope.tags.join(', ');
      row.append(status);
    }
    rows.append(row);
  }
}

function download(name, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

for (const area of [...new Set(larkScopeCatalog.map(scope => scope.area))].sort()) {
  byId('area').add(new Option(area, area));
}
for (const id of ['area', 'identity', 'search']) {
  byId(id).oninput = () => { page = 0; render(); };
}
byId('prev').onclick = () => { page--; render(); };
byId('next').onclick = () => { page++; render(); };
byId('reason').oninput = updateRequest;
byId('appId').oninput = updateRequest;
byId('prepare').onclick = () => {
  const app = byId('appId').value.trim();
  const base = 'https://open.larksuite.com/app';
  byId('console').href = app ? base + '/' + app + '/auth' : base;
  byId('release').href = app ? base + '/' + app + '/version' : base;
  const json = JSON.stringify(selection(), null, 2);
  byId('json').value = json;
  request = ['Lark permission request', app && 'App ID: ' + app, 'Purpose: ' + byId('reason').value.trim(),
    'Please review the following permissions and submit the app release for workspace approval.',
    json, byId('console').href, byId('release').href].filter(Boolean).join('\n\n');
  byId('review').hidden = false;
  byId('requestFile').focus();
};
byId('shareRequest').onclick = async () => {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Lark permission request', text: request });
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(request);
      byId('feedback').textContent = 'Copied. Paste the request into a chat with your app developer.';
    } else {
      byId('feedback').textContent = 'Download the review request and attach it to your developer’s chat.';
    }
  } catch (error) {
    if (error.name !== 'AbortError') byId('feedback').textContent = 'Download the review request to share it.';
  }
};
byId('requestFile').onclick = () => download('lark-permission-request.txt', request, 'text/plain');
byId('scopeFile').onclick = () => download('lark-selected-scopes.json', byId('json').value, 'application/json');
render();
updateRequest();
