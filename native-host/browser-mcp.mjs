// Serveur MCP (stdio) lancé par Vibe : expose les actions du navigateur au modèle.
// Chaque appel part vers l'hôte natif par un socket local ; l'hôte le transmet à l'extension,
// qui agit dans l'onglet actif et renvoie le résultat.
import net from 'node:net';
import readline from 'node:readline';

const SOCK = process.argv[2];
const SERVER_NAME = 'vibe-browser';
const CALL_TIMEOUT_MS = 60000;

const str = (description) => ({ type: 'string', description });
const num = (description) => ({ type: 'number', description });
const TOOLS = [
  { name: 'search_web', description: "Ouvre une recherche web dans un NOUVEL onglet (Bing par défaut, Google ou DuckDuckGo). Utilise-le pour trouver de vraies URLs au lieu de les deviner : ne devine jamais l'adresse d'un site.", inputSchema: { type: 'object', properties: { query: str('Requête de recherche'), engine: str('bing, google ou duckduckgo (défaut : bing)') }, required: ['query'] } },
  { name: 'get_page_text', description: "Lit le texte visible de la page courante. Vérifie que la page a bien chargé : si le résultat signale PAGE EN ERREUR (404, introuvable, page vide), n'utilise pas ce contenu et réessaie avec search_web ou une autre URL.", inputSchema: { type: 'object', properties: {} } },
  { name: 'list_tabs', description: 'Liste les onglets ouverts avec leur id, titre et URL.', inputSchema: { type: 'object', properties: {} } },
  { name: 'open_tab', description: "Ouvre une adresse http ou https dans un NOUVEL onglet, sans modifier l’onglet courant. N'ouvre pas d'URL inventée : utilise search_web d'abord si tu n'es pas sûr de l'adresse. Après ouverture, vérifie avec get_page_text que la page a bien chargé avant d'utiliser son contenu.", inputSchema: { type: 'object', properties: { url: str('Adresse complète') }, required: ['url'] } },
  { name: 'take_screenshot', description: "Capture la page courante. Renvoie l'image : utile avant un clic par coordonnées.", inputSchema: { type: 'object', properties: {} } },
  { name: 'click_element', description: "Clique sur un élément visible (lien, bouton, champ) dont le texte, le placeholder ou le libellé contient la requête. Ex. « Rechercher » pour la barre de recherche.", inputSchema: { type: 'object', properties: { query: str('Texte à rechercher dans l’élément') }, required: ['query'] } },
  { name: 'click', description: "Clique aux coordonnées (x, y) de la dernière capture d'écran. Préférez click_element.", inputSchema: { type: 'object', properties: { x: num('Abscisse dans la capture'), y: num('Ordonnée dans la capture') }, required: ['x', 'y'] } },
  { name: 'type_text', description: "Saisit du texte dans l'élément qui a le focus. Cliquez d'abord dans le champ.", inputSchema: { type: 'object', properties: { text: str('Texte à saisir') }, required: ['text'] } },
  { name: 'press_key', description: 'Appuie sur une touche : Enter, Tab, Escape, Backspace, ArrowDown ou ArrowUp.', inputSchema: { type: 'object', properties: { key: str('Nom de la touche') }, required: ['key'] } },
  { name: 'scroll', description: 'Fait défiler la page verticalement. dy positif = vers le bas.', inputSchema: { type: 'object', properties: { dy: num('Distance en pixels') }, required: ['dy'] } },
  { name: 'navigate', description: "Ouvre une adresse web http ou https dans l'onglet courant.", inputSchema: { type: 'object', properties: { url: str('Adresse complète') }, required: ['url'] } },
  { name: 'ask_user', description: "Pose une question à l'utilisateur avec des choix courts et une réponse libre (« Autre… »). Utilise-le quand un choix dépend de ses préférences, ou en mode Question avant toute interaction avec la page. Sa réponse te revient comme résultat : agis ensuite selon elle, ne la devine jamais.", inputSchema: { type: 'object', properties: { question: str('Question claire à poser'), options: { type: 'array', items: { type: 'string' }, description: 'Choix courts proposés (6 max)' } }, required: ['question'] } }
];

// ---------- Vers l'hôte natif ----------

const link = net.createConnection(SOCK);
const pending = new Map(); // reqId -> resolve
let nextReq = 1;

link.on('error', () => {});
readline.createInterface({ input: link }).on('line', (line) => {
  let r;
  try { r = JSON.parse(line); } catch { return; }
  const done = pending.get(r.reqId);
  if (done) { pending.delete(r.reqId); done(r); }
});

function callHost(name, args, timeoutMs = CALL_TIMEOUT_MS) {
  return new Promise((resolve) => {
    if (link.destroyed || !link.writable) {
      resolve({ error: 'Hôte natif non connecté.' });
      return;
    }
    const reqId = nextReq++;
    const timer = setTimeout(() => {
      pending.delete(reqId);
      resolve({ error: 'Délai dépassé pour cette action navigateur.' });
    }, timeoutMs);
    pending.set(reqId, (r) => { clearTimeout(timer); resolve(r); });
    link.write(JSON.stringify({ reqId, name, args }) + '\n');
  });
}

// ---------- Protocole MCP (stdio, une ligne par message) ----------

function write(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleCall(id, params) {
  const known = TOOLS.some(t => t.name === params?.name);
  if (!known) {
    write({ jsonrpc: '2.0', id, error: { code: -32602, message: `Outil inconnu : ${params?.name}` } });
    return;
  }
  // Une question utilisateur (carte à choix) attend plus longtemps qu'une action.
  const timeoutMs = params?.name === 'ask_user' ? 300000 : CALL_TIMEOUT_MS;
  const r = await callHost(params.name, params.arguments ?? {}, timeoutMs);
  const content = [{ type: 'text', text: r.error ? `Erreur : ${r.error}` : (r.text || 'Fait.') }];
  if (!r.error && r.image) content.push({ type: 'image', data: r.image, mimeType: r.mime || 'image/png' });
  write({ jsonrpc: '2.0', id, result: { content, isError: Boolean(r.error) } });
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (method === undefined) return; // réponse à une de nos requêtes : rien à faire ici
  if (id === undefined) return;     // notification (ex. notifications/initialized)

  if (method === 'initialize') {
    write({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, version: '0.1.0' } } });
  } else if (method === 'tools/list') {
    write({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  } else if (method === 'tools/call') {
    handleCall(id, params);
  } else if (method === 'ping') {
    write({ jsonrpc: '2.0', id, result: {} });
  } else {
    write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Méthode non prise en charge : ${method}` } });
  }
});

process.stdin.on('end', () => { link.destroy(); process.exit(0); });
