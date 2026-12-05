// Hôte natif Vibe Browser (prototype) : relaie l'extension vers `vibe-acp` (Mistral Vibe),
// avec le compte Mistral connecté à Vibe, sans clé API.
//
// Chrome lance ce programme et lui parle par stdin/stdout : chaque message est précédé de sa
// longueur (4 octets, little-endian). Côté Vibe, c'est du JSON-RPC, une ligne par message (ACP).
// Les demandes d'autorisation de Vibe sont refusées : ce prototype n'a pas accès aux fichiers.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const PROTOCOL_VERSION = 1;
const CLIENT_NAME = 'vibe-browser';
// Dossier vide, sans accès aux fichiers de l'utilisateur : Vibe y travaille, rien d'autre.
const WORKSPACE = path.join(os.homedir(), 'Library', 'Application Support', 'VibeBrowser', 'workspace');
const API_KEY_VARS = ['MISTRAL_API_KEY', 'VIBE_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];

// ---------- Vers l'extension (Chrome) ----------

function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([head, body]));
}

function fail(error) {
  send({ type: 'error', error });
}

// ---------- Vers vibe-acp ----------

function findVibe() {
  const fromPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, 'vibe-acp'));
  const candidates = [process.env.VIBE_ACP_BIN, ...fromPath, path.join(os.homedir(), '.local/bin/vibe-acp'), '/opt/homebrew/bin/vibe-acp', '/usr/local/bin/vibe-acp'];
  return candidates.find((c) => c && existsSync(c)) ?? null;
}

const bin = findVibe();
if (!bin) {
  fail('vibe-acp est introuvable. Installez Mistral Vibe, puis réessayez.');
  process.exit(1);
}

mkdirSync(WORKSPACE, { recursive: true });
const env = { ...process.env };
// Vide, et non supprimées : Vibe charge ~/.vibe/.env au démarrage, et une variable présente
// (même vide) l'empêche de réinjecter une clé API. Sinon la réponse partirait sur l'API.
for (const k of API_KEY_VARS) env[k] = '';

const proc = spawn(bin, [], { cwd: WORKSPACE, env, stdio: ['pipe', 'pipe', 'pipe'] });
let stderr = '';
proc.stderr.on('data', (b) => { stderr = (stderr + b.toString()).slice(-2000); });

let nextId = 1;
const waiting = new Map();

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

function reply(id, result) {
  proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

readline.createInterface({ input: proc.stdout }).on('line', (line) => {
  if (!line.trim()) return;
  let m;
  try { m = JSON.parse(line); } catch { return; }

  // réponse à une de nos requêtes
  if (m.id !== undefined && m.method === undefined) {
    const w = waiting.get(Number(m.id));
    if (!w) return;
    waiting.delete(Number(m.id));
    if (m.error) w.reject(new Error(String(m.error.message ?? 'erreur ACP')));
    else w.resolve(m.result ?? {});
    return;
  }
  // Vibe demande une autorisation : on refuse (pas d'accès aux fichiers dans ce prototype)
  if (m.id !== undefined && m.method === 'session/request_permission') {
    reply(m.id, { outcome: { outcome: 'cancelled' } });
    return;
  }
  // toute autre demande de Vibe reçoit une réponse vide, pour ne pas le bloquer
  if (m.id !== undefined) { reply(m.id, {}); return; }
  // notifications : le texte de la réponse
  if (m.method === 'session/update') {
    const u = m.params?.update;
    if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.text) {
      send({ type: 'chunk', text: String(u.content.text) });
    }
  }
});

proc.on('exit', (code) => {
  for (const w of waiting.values()) w.reject(new Error('vibe-acp s’est arrêté'));
  waiting.clear();
  fail(`vibe-acp s'est arrêté (code ${code}). ${stderr.slice(-300)}`.trim());
  process.exit(1);
});

// ---------- Session ----------

async function newSession() {
  await rpc('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: CLIENT_NAME, version: '0.1.0' } });
  const res = await rpc('session/new', { cwd: WORKSPACE, mcpServers: [] });
  const sessionId = String(res.sessionId ?? '');
  const trust = res._meta?.workspace_trust ?? res.field_meta?.workspace_trust;
  if (trust?.status === 'untrusted') {
    await rpc('_trust/decision', { sessionId, cwd: WORKSPACE, decision: 'trust_cwd' }).catch(() => undefined);
  }
  return sessionId;
}

let sessionId = null;
let queue = Promise.resolve();

// Une seule file : un message à la fois, comme dans la sidebar.
function enqueue(task) {
  queue = queue.then(task).catch((e) => fail(e instanceof Error ? e.message : String(e)));
}

// ---------- Messages de l'extension ----------

function handle(msg) {
  if (msg.type === 'prompt') {
    enqueue(async () => {
      if (!sessionId) sessionId = await newSession();
      const res = await rpc('session/prompt', { sessionId, prompt: [{ type: 'text', text: String(msg.text ?? '') }] });
      send({ type: 'done', stopReason: String(res.stopReason ?? '') });
    });
  } else if (msg.type === 'reset') {
    enqueue(async () => { sessionId = await newSession(); send({ type: 'reset' }); });
  } else if (msg.type === 'cancel' && sessionId) {
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }) + '\n');
  }
}

let inbuf = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  inbuf = Buffer.concat([inbuf, chunk]);
  while (inbuf.length >= 4) {
    const len = inbuf.readUInt32LE(0);
    if (inbuf.length < 4 + len) break;
    const body = inbuf.subarray(4, 4 + len).toString('utf8');
    inbuf = inbuf.subarray(4 + len);
    try { handle(JSON.parse(body)); } catch (e) { fail(String(e)); }
  }
});
// l'extension a fermé le port : on arrête Vibe
process.stdin.on('end', () => { proc.kill('SIGTERM'); process.exit(0); });
