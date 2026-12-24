// Hôte natif Vibe Browser (prototype) : relaie l'extension vers `vibe-acp` (Mistral Vibe),
// avec le compte Mistral connecté à Vibe, sans clé API.
//
// Chrome lance ce programme et lui parle par stdin/stdout : chaque message est précédé de sa
// longueur (4 octets, little-endian). Côté Vibe, c'est du JSON-RPC, une ligne par message (ACP).
// Les demandes d'autorisation de Vibe sont refusées, sauf pour les actions du navigateur (browser-mcp.mjs).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const PROTOCOL_VERSION = 1;
const CLIENT_NAME = 'vibe-browser';
// Dossier vide, sans accès aux fichiers de l'utilisateur : Vibe y travaille, rien d'autre.
const APP_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'VibeBrowser');
const WORKSPACE = path.join(APP_DIR, 'workspace');
const API_KEY_VARS = ['MISTRAL_API_KEY', 'VIBE_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
// Journal de diagnostic (échanges avec Vibe hors texte de réponse), dans le dossier de l'app
const LOG_FILE = path.join(APP_DIR, 'host.log');
function log(line) {
  try { appendFileSync(LOG_FILE, `${new Date().toISOString()} ${String(line).slice(0, 1500)}\n`); } catch { /* journal facultatif */ }
}
// Serveur MCP qui expose les actions du navigateur à Vibe, et le socket local qu'il utilise
const BROWSER_SERVER = 'vibe-browser';
const BROWSER_SOCK = path.join(APP_DIR, 'browser.sock');
const BROWSER_MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-mcp.mjs');
// Contexte donné à Vibe une fois par discussion : il sait où il agit
const CONTEXT = [
  "[Contexte, ne pas commenter] Tu es Vibe, intégré à l'extension Vibe Browser dans le navigateur de l'utilisateur.",
  "Quand l'utilisateur parle de « l'écran », de la page, ou demande une recherche, il parle de l'onglet actif de ce navigateur.",
  `Tu disposes des outils du serveur ${BROWSER_SERVER} pour agir dessus : search_web (rechercher sur le web pour trouver de vraies URLs), get_page_text (lire), list_tabs (lister les onglets), open_tab (ouvrir une adresse dans un NOUVEL onglet), take_screenshot (capture), click_element (cliquer par texte ou placeholder, ex. la barre de recherche), click (coordonnées d'une capture), type_text (saisir dans le champ qui a le focus), press_key, scroll et navigate (ouvrir une adresse dans l'onglet courant).`,
  "Si l'utilisateur demande un nouvel onglet pour chaque site, utilise open_tab pour CHAQUE destination et ne regroupe pas les sites dans l'onglet courant. Utilise list_tabs pour retrouver les onglets et leur id.",
  "Boucle de contrôle : après chaque open_tab ou navigate, vérifie avec get_page_text que la page a réellement chargé (pas de 404, « introuvable », « not found », page vide — le résultat de l'outil porte alors la mention PAGE EN ERREUR). Si la page est en erreur, ne l'utilise pas : réessaie avec search_web pour trouver la bonne adresse, ou la page d'accueil du site, et signale l'échec.",
  "N'invente jamais de prix, de caractéristiques ou de données : seuls les contenus réellement lus avec get_page_text comptent. Si tu n'as pas pu lire une source, dis-le explicitement dans ta réponse.",
  "Avant ta réponse finale, vérifie que la demande de l'utilisateur est réellement satisfaite ; signale ce qui n'a pas pu être vérifié au lieu de combler par imagination.",
  "Si l'utilisateur demande de vérifier quelque chose dans le site ou la page en cours, lis d'abord la page active avec get_page_text avant d'ouvrir d'autres sites.",
  "Utilise-les quand la demande concerne la page. Ne fais jamais d'achat, de paiement, d'envoi ou de suppression sans demande explicite. Réponds en français, de façon concise.",
  "[Fin du contexte]"
].join('\n');
let contextPending = true;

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
proc.stderr.on('data', (b) => { stderr = (stderr + b.toString()).slice(-2000); log(`STDERR ${b.toString().trim()}`); });

let nextId = 1;
const waiting = new Map();
const toolNames = new Map(); // toolCallId -> nom de l'outil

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
  if (!line.includes('agent_message_chunk')) log(`VIBE ${line}`);
  // nom de chaque outil appelé, pour reconnaître nos actions dans la demande d'autorisation
  if (m.method === 'session/update' && m.params?.update?.toolCallId) {
    const u = m.params.update;
    const name = u._meta?.tool_name ?? u.title;
    if (name) toolNames.set(String(u.toolCallId), String(name));
  }

  // réponse à une de nos requêtes
  if (m.id !== undefined && m.method === undefined) {
    const w = waiting.get(Number(m.id));
    if (!w) return;
    waiting.delete(Number(m.id));
    if (m.error) w.reject(new Error(String(m.error.message ?? 'erreur ACP')));
    else w.resolve(m.result ?? {});
    return;
  }
  // Vibe demande une autorisation : on accepte seulement les actions du navigateur, le reste est refusé
  if (m.id !== undefined && m.method === 'session/request_permission') {
    // Vibe écrit le nom de notre serveur avec un tiret bas : mcp_vibe_browser.navigate
    const tool = toolNames.get(String(m.params?.toolCall?.toolCallId ?? '')) ?? '';
    const isBrowser = /vibe[-_]browser/.test(tool);
    const allow = (m.params?.options ?? []).find((o) => String(o.kind ?? '').startsWith('allow'));
    reply(m.id, isBrowser && allow
      ? { outcome: { outcome: 'selected', optionId: allow.optionId } }
      : { outcome: { outcome: 'cancelled' } });
    return;
  }
  // toute autre demande de Vibe reçoit une réponse vide, pour ne pas le bloquer
  if (m.id !== undefined) { reply(m.id, {}); return; }
  // notifications : le texte de la réponse
  if (m.method === 'session/update') {
    const u = m.params?.update;
    if (u?.sessionUpdate === 'agent_message_chunk' && u.content?.text
      && activeTurnId !== null && cancelTurnId !== activeTurnId) {
      send({ type: 'chunk', text: String(u.content.text), turnId: activeTurnId });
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
  const mcpServers = [{ name: BROWSER_SERVER, command: process.execPath, args: [BROWSER_MCP, BROWSER_SOCK], env: [] }];
  const res = await rpc('session/new', { cwd: WORKSPACE, mcpServers });
  contextPending = true;
  const sessionId = String(res.sessionId ?? '');
  const trust = res._meta?.workspace_trust ?? res.field_meta?.workspace_trust;
  if (trust?.status === 'untrusted') {
    await rpc('_trust/decision', { sessionId, cwd: WORKSPACE, decision: 'trust_cwd' }).catch(() => undefined);
  }
  return sessionId;
}

let sessionId = null;
let activeTurnId = null;
let lastPromptTurnId = null;
let cancelTurnId;
let queue = Promise.resolve();

// Une seule file : un message à la fois, comme dans la sidebar.
function enqueue(task) {
  queue = queue.then(task).catch((e) => fail(e instanceof Error ? e.message : String(e)));
}

// ---------- Messages de l'extension ----------

// ---------- Actions du navigateur (pont vers browser-mcp.mjs) ----------

// Chaque appel du serveur MCP reçoit un identifiant : l'extension répond avec le même
const browserCalls = new Map(); // id -> socket du serveur MCP
let browserCallId = 1;

const browserServer = net.createServer((socket) => {
  readline.createInterface({ input: socket }).on('line', (line) => {
    let req;
    try { req = JSON.parse(line); } catch { return; }
    log(`MCP call ${req.name} ${JSON.stringify(req.args ?? {})}`);
    const id = String(browserCallId++);
    const turnId = activeTurnId;
    if (turnId === null || cancelTurnId === turnId) {
      socket.write(JSON.stringify({ reqId: req.reqId, error: 'Arrêté.' }) + '\n');
      return;
    }
    browserCalls.set(id, { socket, reqId: req.reqId, turnId });
    send({ type: 'browser_tool', id, name: String(req.name ?? ''), args: req.args ?? {}, turnId });
  });
  socket.on('error', () => {});
});

function listenBrowser() {
  if (existsSync(BROWSER_SOCK)) unlinkSync(BROWSER_SOCK);
  browserServer.listen(BROWSER_SOCK);
}

// Résultat renvoyé par l'extension vers le serveur MCP qui l'avait demandé
function answerBrowserCall(m) {
  const call = browserCalls.get(String(m.id));
  log(`EXT result ${m.id} ${m.error ? 'erreur ' + m.error : (m.text ?? '')}`);
  if (!call) return;
  browserCalls.delete(String(m.id));
  if (m.turnId !== call.turnId) {
    call.socket.write(JSON.stringify({ reqId: call.reqId, error: 'Arrêté.' }) + '\n');
    return;
  }
  const out = { reqId: call.reqId, text: m.text, image: m.image, mime: m.mime, error: m.error };
  call.socket.write(JSON.stringify(out) + '\n');
}

function handle(msg) {
  if (msg.type === 'browser_tool_result') { answerBrowserCall(msg); return; }
  if (msg.type === 'prompt') {
    const turnId = msg.turnId ?? null;
    lastPromptTurnId = turnId;
    enqueue(async () => {
      try {
        if (!sessionId && cancelTurnId !== turnId) sessionId = await newSession();
        if (cancelTurnId === turnId) {
          send({ type: 'done', stopReason: 'cancelled', turnId });
          return;
        }
        activeTurnId = turnId;
        const text = contextPending ? `${CONTEXT}\n\n[Message de l'utilisateur]\n${msg.text ?? ''}` : String(msg.text ?? '');
        contextPending = false;
        const res = await rpc('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
        send({ type: 'done', stopReason: String(res.stopReason ?? ''), turnId });
      } catch (error) {
        send({ type: 'error', error: error instanceof Error ? error.message : String(error), turnId });
      } finally {
        if (activeTurnId === turnId) activeTurnId = null;
        if (cancelTurnId === turnId) cancelTurnId = undefined;
      }
    });
  } else if (msg.type === 'reset') {
    enqueue(async () => { sessionId = await newSession(); send({ type: 'reset' }); });
  } else if (msg.type === 'cancel') {
    cancelTurnId = msg.turnId !== undefined ? msg.turnId : (lastPromptTurnId ?? activeTurnId);
    if (sessionId) {
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }) + '\n');
    }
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

listenBrowser();
process.on('exit', () => { try { unlinkSync(BROWSER_SOCK); } catch { /* déjà supprimé */ } });
