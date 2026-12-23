import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { describe, it } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(responses, id) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = responses.find((message) => message.id === id);
    if (response) return response;
    await sleep(20);
  }
  throw new Error(`Réponse MCP ${id} absente`);
}

describe('Serveur MCP local', () => {
  it('expose les onglets et relaie open_tab vers le host', async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'vibe-mcp-'));
    const socketPath = path.join(directory, 'browser.sock');
    const received = [];
    const server = net.createServer((socket) => {
      readline.createInterface({ input: socket }).on('line', (line) => {
        const request = JSON.parse(line);
        received.push(request);
        socket.write(`${JSON.stringify({ reqId: request.reqId, text: `Onglet ouvert : ${request.args.url}` })}\n`);
      });
    });
    await new Promise((resolve) => server.listen(socketPath, resolve));

    const child = spawn(process.execPath, [path.join(root, 'native-host/browser-mcp.mjs'), socketPath], {
      cwd: root,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const responses = [];
    const output = readline.createInterface({ input: child.stdout });
    output.on('line', (line) => responses.push(JSON.parse(line)));

    try {
      child.stdin.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'open_tab', arguments: { url: 'https://one.example/' } },
      })}\n`);
      const call = await waitFor(responses, 1);
      assert.strictEqual(received.length, 1);
      assert.strictEqual(received[0].name, 'open_tab');
      assert.strictEqual(received[0].args.url, 'https://one.example/');
      assert.strictEqual(call.result.content[0].text, 'Onglet ouvert : https://one.example/');

      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
      const list = await waitFor(responses, 2);
      const names = list.result.tools.map((tool) => tool.name);
      assert.ok(names.includes('open_tab'));
      assert.ok(names.includes('list_tabs'));
    } finally {
      output.close();
      child.kill('SIGTERM');
      await new Promise((resolve) => server.close(resolve));
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
