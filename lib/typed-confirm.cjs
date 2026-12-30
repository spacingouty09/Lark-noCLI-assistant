'use strict';

// A person must type "confirmed" before a tool deletes, recalls, invites or rolls back.
// The word is never a tool input, because the model could fill that in by itself.
// On a Mac the connector opens its own window. Elsewhere it uses the client's MCP form.
const { execFile } = require('node:child_process');

const WORD = 'confirmed';
// Many MCP clients give up on a tool call after 60 seconds. Stop asking before that, so a
// late answer does not change something after the client has reported a failure.
const SECONDS = 40;
const script = [
  'on run argv',
  'activate',
  'set reply to display dialog (item 1 of argv) default answer "" with title "Lark connector" ' +
    'buttons {"Cancel", "Continue"} default button "Continue" cancel button "Cancel" with icon caution giving up after ' + SECONDS,
  'if gave up of reply then return ""',
  'return text returned of reply',
  'end run',
];

// Titles can come from other people. Keep them on one line and short.
const clean = text => {
  const flat = String(text).replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  return flat.length > 160 ? flat.slice(0, 157) + '...' : flat;
};

function macWindow(message, run = execFile) {
  return new Promise(resolve => {
    // The message is an argument, never part of the script.
    run('/usr/bin/osascript', [...script.flatMap(line => ['-e', line]), message],
      { timeout: (SECONDS + 5) * 1000 }, (error, stdout) => resolve(error ? '' : String(stdout)));
  });
}

async function clientForm(server, message) {
  const answer = await server.elicitInput({ message, requestedSchema: { type: 'object', required: ['confirmation'],
    properties: { confirmation: { type: 'string', title: 'Type "' + WORD + '" to proceed' } } } }, { timeout: SECONDS * 1000 });
  return answer.action === 'accept' ? answer.content?.confirmation : '';
}

let mcp;
const useServer = server => { mcp = server; };
let open = false;

async function askUser(lines, { platform = process.platform, server = mcp, run } = {}) {
  if (open) throw Error('Another confirmation is still open. Nothing was changed.');
  open = true;
  try {
    const message = [...lines.map(clean), '', 'Type "' + WORD + '" to proceed.'].join('\n');
    let answer;
    if (platform === 'darwin') answer = await macWindow(message, run);
    else if (server?.getClientCapabilities()?.elicitation) answer = await clientForm(server, message).catch(() => '');
    else throw Error('This client cannot show the confirmation form, so nothing was changed. Do this step in Lark.');
    if (typeof answer !== 'string' || answer.trim().toLowerCase() !== WORD)
      throw Error('Not confirmed, so nothing was changed. The user must type "' + WORD + '" in the window within ' + SECONDS +
        ' seconds. Ask the user before trying again.');
  } finally {
    open = false;
  }
}

module.exports = { askUser, useServer, SECONDS };
