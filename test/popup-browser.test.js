import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

async function startServer() {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const body = readFileSync(file);
      response.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

describe('Pop-ups dans Chrome réel', () => {
  it('détecte et ferme les interruptions sans cliquer les actions ambiguës', async () => {
    const server = await startServer();
    const profile = mkdtempSync(path.join(os.tmpdir(), 'vibe-chrome-'));
    const { port } = server.address();
    const child = spawn(chromePath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--no-first-run',
      `--user-data-dir=${profile}`,
      '--dump-dom',
      `http://127.0.0.1:${port}/test/fixtures/popups.html`,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    try {
      const timeout = setTimeout(() => child.kill('SIGKILL'), 45000);
      const [code] = await once(child, 'exit');
      clearTimeout(timeout);
      assert.strictEqual(code, 0, stderr);
      const match = stdout.match(/<title>([^<]+)<\/title>/);
      assert.ok(match, stdout.slice(-1000));
      assert.notStrictEqual(match[1], 'pending', `Capture Chrome avant la fin du fixture : ${stdout.slice(-1000)}`);
      const results = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));

      assert.strictEqual(results.fatal, undefined);
      assert.strictEqual(results.exports.collect, 'function');
      assert.strictEqual(results.exports.find, 'function');
      assert.strictEqual(results.exports.click, 'function');
      assert.strictEqual(results.ordinaryExcluded, true);
      assert.strictEqual(results.newsletter.action, 'click');
      assert.strictEqual(results.newsletter.target, true);
      assert.strictEqual(results.newsletter.clicked, true);
      assert.strictEqual(results.newsletter.closed, true);
      assert.strictEqual(results.newsletter.subscribeClicked, false);
      assert.strictEqual(results.notification.action, 'click');
      assert.strictEqual(results.notification.closed, true);
      assert.strictEqual(results.notification.allowClicked, false);
      assert.strictEqual(results.ambiguous, 'ask');
      assert.strictEqual(results.iframe.action, 'click');
      assert.strictEqual(results.iframe.closed, true);
    } finally {
      child.kill('SIGTERM');
      server.close();
      rmSync(profile, { recursive: true, force: true });
    }
  });
});
