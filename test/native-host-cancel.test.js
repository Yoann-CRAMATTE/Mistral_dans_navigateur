import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

const cleanups = [];

function readLog(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

async function waitFor(predicate, message) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(message);
}

async function startHost() {
  const directory = mkdtempSync(path.join('/tmp', 'vh-'));
  const fakeBin = path.join(directory, 'fake-vibe-acp');
  const logFile = path.join(directory, 'acp.jsonl');
  const fakeSource = `#!${process.execPath}
const { appendFileSync } = require('node:fs');
let input = '';
function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
}
function notify(update) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { update } }) + '\\n');
}
process.stdin.on('data', (chunk) => {
  input += chunk.toString('utf8');
  while (input.includes('\\n')) {
    const index = input.indexOf('\\n');
    const line = input.slice(0, index);
    input = input.slice(index + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    appendFileSync(process.env.FAKE_ACP_LOG, JSON.stringify(message) + '\\n');
    if (message.method === 'initialize') reply(message.id, {});
    if (message.method === 'session/new') {
      setTimeout(() => reply(message.id, { sessionId: 'session-test' }), 300);
    }
    if (message.method === 'session/prompt') {
      const text = message.params?.prompt?.[0]?.text ?? '';
      if (text.includes('CHUNK')) {
        notify({ sessionUpdate: 'agent_message_chunk', content: { text: 'Morceau' } });
      }
      reply(message.id, { stopReason: 'end_turn' });
    }
  }
});
`;
  writeFileSync(fakeBin, fakeSource);
  chmodSync(fakeBin, 0o755);

  const hostPath = new URL('../native-host/vibe-host.mjs', import.meta.url).pathname;
  const child = spawn(process.execPath, [hostPath], {
    env: {
      ...process.env,
      HOME: directory,
      VIBE_ACP_BIN: fakeBin,
      FAKE_ACP_LOG: logFile,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const messages = [];
  let input = Buffer.alloc(0);
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    input = Buffer.concat([input, chunk]);
    while (input.length >= 4) {
      const length = input.readUInt32LE(0);
      if (input.length < 4 + length) break;
      messages.push(JSON.parse(input.subarray(4, 4 + length).toString('utf8')));
      input = input.subarray(4 + length);
    }
  });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

  const cleanup = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 1500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.stdin.end();
      });
    }
    rmSync(directory, { recursive: true, force: true });
  };
  cleanups.push(cleanup);

  return {
    child,
    messages,
    logFile,
    stderr: () => stderr,
    send(message) {
      const body = Buffer.from(JSON.stringify(message), 'utf8');
      const header = Buffer.alloc(4);
      header.writeUInt32LE(body.length, 0);
      child.stdin.write(Buffer.concat([header, body]));
    },
    sendMany(items) {
      const frames = items.map((message) => {
        const body = Buffer.from(JSON.stringify(message), 'utf8');
        const header = Buffer.alloc(4);
        header.writeUInt32LE(body.length, 0);
        return Buffer.concat([header, body]);
      });
      child.stdin.write(Buffer.concat(frames));
    },
  };
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe('Hôte natif - cancel précoce', () => {
  it('annule le prompt après newSession sans l’envoyer, puis réinitialise le drapeau', async () => {
    const host = await startHost();
    host.send({ type: 'prompt', text: 'Première demande', turnId: 'turn-1' });
    await waitFor(
      () => readLog(host.logFile).some((message) => message.method === 'session/new'),
      `session/new non reçu: ${host.stderr()}`,
    );

    host.send({ type: 'cancel', turnId: 'turn-1' });
    await waitFor(
      () => host.messages.some((message) => message.type === 'done'),
      `done annulé non reçu: ${host.stderr()}`,
    );
    assert.strictEqual(host.messages.find((message) => message.type === 'done')?.stopReason, 'cancelled');
    assert.strictEqual(host.messages.find((message) => message.type === 'done')?.turnId, 'turn-1');
    assert.strictEqual(readLog(host.logFile).filter((message) => message.method === 'session/prompt').length, 0);

    host.send({ type: 'prompt', text: 'Deuxième demande', turnId: 'turn-2' });
    await waitFor(
      () => host.messages.filter((message) => message.type === 'done').length >= 2,
      `seconde fin non reçue: ${host.stderr()}`,
    );
    assert.strictEqual(host.messages.filter((message) => message.type === 'done')[1]?.stopReason, 'end_turn');
    assert.strictEqual(host.messages.filter((message) => message.type === 'done')[1]?.turnId, 'turn-2');
    assert.strictEqual(readLog(host.logFile).filter((message) => message.method === 'session/prompt').length, 1);
  });

  it('honore un cancel arrivé dans le même paquet que le prompt', async () => {
    const host = await startHost();
    host.sendMany([
      { type: 'prompt', text: 'Demande immédiate', turnId: 'turn-immediate' },
      { type: 'cancel', turnId: 'turn-immediate' },
    ]);

    await waitFor(
      () => host.messages.some((message) => message.type === 'done'),
      `done annulé non reçu: ${host.stderr()}`,
    );
    assert.strictEqual(host.messages.find((message) => message.type === 'done')?.stopReason, 'cancelled');
    assert.strictEqual(host.messages.find((message) => message.type === 'done')?.turnId, 'turn-immediate');
    assert.strictEqual(readLog(host.logFile).filter((message) => message.method === 'session/prompt').length, 0);
  });

  it('étiquette les chunks et la fin avec le même identifiant de tour', async () => {
    const host = await startHost();
    host.send({ type: 'prompt', text: 'CHUNK', turnId: 'turn-chunk' });

    await waitFor(
      () => host.messages.some((message) => message.type === 'done'),
      `done non reçu: ${host.stderr()}`,
    );
    const chunk = host.messages.find((message) => message.type === 'chunk');
    const done = host.messages.find((message) => message.type === 'done');
    assert.strictEqual(chunk?.text, 'Morceau');
    assert.strictEqual(chunk?.turnId, 'turn-chunk');
    assert.strictEqual(done?.turnId, 'turn-chunk');
  });
});
