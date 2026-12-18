'use strict';

// Guards the upstream internals lark-app.cjs relies on. Run `npm run check`
// after changing the @larksuiteoapi/lark-mcp or node-sdk versions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const sdk = require('@larksuiteoapi/node-sdk');
const { z } = require('zod');
const { buildAppTools, readTools, writeTools } = require('../lark-app.cjs');

const dist = path.join(__dirname, '../node_modules/@larksuiteoapi/lark-mcp/dist');
const fromMcp = createRequire(require.resolve('@larksuiteoapi/lark-mcp/package.json'));

test('lark-mcp still exposes AllTools with every tool we enable', () => {
  const { AllTools } = require(path.join(dist, 'mcp-tool/tools'));
  assert.ok(Array.isArray(AllTools));
  const names = new Set(AllTools.map(tool => tool.name));
  for (const name of [...readTools, ...writeTools]) assert.ok(names.has(name), 'missing upstream tool ' + name);
});

test('lark-mcp still has the token store and CLI we patch', () => {
  const { AUTH_CONFIG } = require(path.join(dist, 'auth/config'));
  assert.equal(typeof AUTH_CONFIG.STORAGE_DIR, 'string');
  assert.ok(fs.existsSync(path.join(dist, 'cli.js')));
});

test('node-sdk still has the download methods and user-token helper', () => {
  const client = new sdk.Client({ appId: 'cli_test', appSecret: 'x', logger: { error() {}, warn() {}, info() {}, debug() {}, trace() {} } });
  assert.equal(typeof client.drive.v1.file.download, 'function');
  assert.equal(typeof client.drive.v1.exportTask.download, 'function');
  assert.equal(typeof sdk.withUserAccessToken, 'function');
});

test('custom tool schemas convert for MCP clients', async () => {
  const { McpServer } = fromMcp('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = fromMcp('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = fromMcp('@modelcontextprotocol/sdk/inMemory.js');
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  for (const tool of buildAppTools({ sdk, z, downloadDir: '/tmp/unused' })) {
    server.tool(tool.name.replace(/\./g, '_'), tool.description, tool.schema, async () => ({ content: [] }));
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  const history = tools.find(tool => tool.name === 'im_user_history');
  assert.deepEqual(history.inputSchema.properties.sort_type.enum, ['ByCreateTimeAsc', 'ByCreateTimeDesc']);
  assert.ok(tools.find(tool => tool.name === 'im_user_message').inputSchema.properties.message_ids);
  await client.close();
});
