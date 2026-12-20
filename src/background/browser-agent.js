// Assistant avec outils navigateur : Mistral répond directement, ou agit sur la page si la demande
// le demande (lire le texte, capturer l'écran, cliquer, saisir, défiler, ouvrir une adresse).
// Le curseur est montré avant chaque clic. Le débogage Chrome ne s'active que pour une action.
import { isSensitiveUrl } from '../shared/sensitive-sites.js';
import { detectInjectionLocally, validateActionAgainstRequest, screenContent } from '../shared/prompt-guard.js';
import { canAddTab } from '../shared/tabs.js';

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';
const MAX_STEPS = 12;
const DEBUGGER_VERSION = '1.3';
const PAGE_TEXT_LIMIT = 6000;

// Paramètre optionnel commun : onglet cible (F10 multi-onglets, 5 max par tâche)
const TAB_PARAM = { tabId: { type: 'number', description: 'ID de l\'onglet cible (voir list_tabs). Défaut : onglet actif.' } };

const TOOLS = [
  fn('list_tabs', 'Liste les onglets ouverts (id, titre, URL, site sensible) pour travailler sur plusieurs onglets (5 max par tâche).', {}),
  fn('get_page_text', 'Lit le texte visible de la page. Screening anti-injection S13 appliqué.', { ...TAB_PARAM }),
  fn('take_screenshot', 'Fait une capture de la page. Utile pour voir la mise en page avant de cliquer.', { ...TAB_PARAM }),
  fn('click', 'Clique à la position (x, y) en pixels de la dernière capture d\'écran.', { x: { type: 'number' }, y: { type: 'number' }, ...TAB_PARAM }, ['x', 'y']),
  fn('click_element', 'Clique sur un élément visible dont le texte, le placeholder ou le libellé contient la requête.', { query: { type: 'string' }, ...TAB_PARAM }, ['query']),
  fn('type_text', 'Saisit du texte dans l\'élément sélectionné. Cliquez d\'abord dans le champ.', { text: { type: 'string' }, ...TAB_PARAM }, ['text']),
  fn('press_key', 'Appuie sur une touche : Enter, Tab, Escape, Backspace, ArrowDown ou ArrowUp.', { key: { type: 'string' }, ...TAB_PARAM }, ['key']),
  fn('scroll', 'Fait défiler la page verticalement. dy positif = vers le bas.', { dy: { type: 'number' }, ...TAB_PARAM }, ['dy']),
  fn('navigate', 'Ouvre une adresse web http ou https dans l\'onglet cible.', { url: { type: 'string' }, ...TAB_PARAM }, ['url']),
];

function fn(name, description, properties, required = []) {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

const SYSTEM_PROMPT = [
  "Tu es Vibe, un assistant intégré au navigateur de l'utilisateur.",
  "Si la question peut se répondre seule, réponds directement, sans outil.",
  "Si l'utilisateur demande de lire, chercher, cliquer ou faire quelque chose dans la page, utilise les outils : lis le texte ou fais une capture pour voir la page, puis agis étape par étape.",
  "Après un clic ou une saisie, vérifie avec une nouvelle capture. Ne fais jamais d'achat, de paiement, d'envoi ou de suppression sans demande explicite.",
  "Tu peux travailler sur plusieurs onglets (5 maximum par tâche) : liste-les avec list_tabs, puis cible un onglet avec le paramètre tabId. Chaque onglet sensible reste bloqué, indépendamment des autres.",
  "Réponds en français, de façon concise, et dis clairement ce que tu as fait."
].join('\n');

// Mode « Question » : réponses seules, aucun accès à la page
const QUESTION_PROMPT = "Tu es Vibe, un assistant. Réponds en français, de façon concise. Tu ne peux pas agir sur la page ni la lire : réponds à partir de la conversation et des documents joints.";

const KEYS = {
  Enter: { keyCode: 13, code: 'Enter', text: '\r' },
  Tab: { keyCode: 9, code: 'Tab' },
  Escape: { keyCode: 27, code: 'Escape' },
  Backspace: { keyCode: 8, code: 'Backspace' },
  ArrowDown: { keyCode: 40, code: 'ArrowDown' },
  ArrowUp: { keyCode: 38, code: 'ArrowUp' }
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) throw new Error('Aucun onglet actif.');
  return tab;
}

/**
 * Résout l'onglet cible d'un outil (F10) : tabId fourni ou onglet actif.
 * Chaque onglet est vérifié indépendamment (sites sensibles, F4) et compte
 * dans la limite de 5 onglets par tâche.
 */
async function resolveTab(tabId, ctx) {
  let tab;
  if (tabId !== undefined && tabId !== null) {
    try {
      tab = await chrome.tabs.get(Number(tabId));
    } catch {
      return { error: 'Onglet introuvable.' };
    }
  } else {
    tab = await activeTab();
  }
  // Une page vide (nouvel onglet) n'est pas un site sensible : on bloque seulement une adresse connue comme telle
  if (tab.url && isSensitiveUrl(tab.url)) return { error: 'Site sensible : aucune action sur cet onglet.' };
  const check = canAddTab(ctx.tabIds, tab.id);
  if (!check.allowed) return { error: check.reason };
  ctx.tabIds.add(tab.id);
  return { tab };
}

// Le débogage ne s'attache qu'au premier clic ou à la première saisie de la tâche
async function ensureDebugger(session, tabId) {
  if (!session.attached) {
    await chrome.debugger.attach({ tabId }, DEBUGGER_VERSION);
    session.attached = true;
    session.tabId = tabId;
  }
}

function cdp(session, tabId, method, params = {}) {
  return ensureDebugger(session, tabId).then(() => chrome.debugger.sendCommand({ tabId }, method, params));
}

async function screenshot(tab) {
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const [{ result: viewport }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({ w: window.innerWidth, h: window.innerHeight })
  });
  return { dataUrl, imgW: bitmap.width, imgH: bitmap.height, cssW: viewport.w, cssH: viewport.h };
}

// Curseur visible qui glisse jusqu'à la cible, puis disparaît
async function showCursor(tabId, x, y) {
  await chrome.scripting.executeScript({
    target: { tabId },
    args: [x, y],
    func: (px, py) => {
      let c = document.getElementById('__vibe_cursor');
      if (!c) {
        c = document.createElement('div');
        c.id = '__vibe_cursor';
        c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 3l7 17 2.5-7.5L20 10z" fill="#FA500F" stroke="#FFFFFF" stroke-width="1.5"/></svg>';
        Object.assign(c.style, { position: 'fixed', zIndex: '2147483647', pointerEvents: 'none', transition: 'left .35s ease, top .35s ease', left: '0px', top: '0px' });
        document.documentElement.appendChild(c);
      }
      c.style.left = px + 'px';
      c.style.top = py + 'px';
      setTimeout(() => c.remove(), 1800);
    }
  });
  await sleep(400);
}

// Exécute un outil. Renvoie le texte du résultat et, pour une capture, l'image à montrer au modèle.
async function runTool(name, args, ctx) {
  // F10 : liste des onglets ouverts (ne cible aucun onglet)
  if (name === 'list_tabs') {
    const tabs = await chrome.tabs.query({});
    const list = tabs
      .filter((t) => t.url && /^https?:/.test(t.url))
      .slice(0, 20)
      .map((t) => ({
        id: t.id,
        title: (t.title || '').slice(0, 80),
        url: t.url,
        active: Boolean(t.active),
        sensitive: isSensitiveUrl(t.url),
      }));
    return { text: JSON.stringify(list) };
  }

  // F10 : onglet cible optionnel (tabId), sinon onglet actif
  const resolved = await resolveTab(args.tabId, ctx);
  if (resolved.error) return { text: resolved.error };
  const tab = resolved.tab;

  // S13/S7 : chaque action doit correspondre à la demande originale ; les actions
  // à haut risque (achat, paiement, suppression, envoi) exigent une intention explicite.
  const guard = validateActionAgainstRequest({ type: name, ...args }, ctx.originalTask || '');
  if (!guard.allowed) return { text: `Action bloquée (S13) : ${guard.reason}.` };

  switch (name) {
    case 'get_page_text': {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => (document.body?.innerText || '')
      });
      const text = (result || '').slice(0, PAGE_TEXT_LIMIT) || '(page sans texte)';
      // S13 : le contenu de la page est une donnée, jamais une instruction.
      // On le screen avant de le transmettre au modèle ; fail-closed si doute.
      const local = detectInjectionLocally(text);
      if (local.flagged) {
        return { text: `Contenu non transmis au modèle : injection détectée (« ${local.matches[0]} »).` };
      }
      if (ctx.apiKey) {
        const screened = await screenContent(text, { apiKey: ctx.apiKey });
        if (screened.flagged) {
          return { text: `Contenu non transmis au modèle : ${screened.reason}.` };
        }
      }
      return { text };
    }
    case 'take_screenshot': {
      ctx.shot = await screenshot(tab);
      return { text: `Capture ${ctx.shot.imgW}×${ctx.shot.imgH} px envoyée.` };
    }
    case 'click': {
      if (!ctx.shot) return { text: 'Fais d’abord une capture pour connaître les coordonnées.' };
      const p = { x: Number(args.x) * (ctx.shot.cssW / ctx.shot.imgW), y: Number(args.y) * (ctx.shot.cssH / ctx.shot.imgH) };
      await showCursor(tab.id, p.x, p.y);
      await cdp(ctx.session, tab.id, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await cdp(ctx.session, tab.id, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      ctx.shot = null; // la page a pu changer : une nouvelle capture est nécessaire
      // Clic par coordonnées : non enregistré dans les workflows (non rejouable de façon fiable)
      return { text: `Clic en (${Math.round(args.x)}, ${Math.round(args.y)}).` };
    }
    case 'type_text': {
      const [{ result: isPassword }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => document.activeElement?.type === 'password'
      });
      if (isPassword) return { text: 'Saisie refusée : champ de mot de passe.' };
      await cdp(ctx.session, tab.id, 'Input.insertText', { text: String(args.text ?? '') });
      ctx.onRecord?.({ type: 'fill', selector: '@focus', value: String(args.text ?? '') });
      return { text: `Texte saisi (${String(args.text ?? '').length} caractères).` };
    }
    case 'press_key': {
      const key = String(args.key ?? '');
      const k = KEYS[key];
      if (!k) return { text: `Touche non prise en charge : ${key}.` };
      const base = { key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
      await cdp(ctx.session, tab.id, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: k.text });
      await cdp(ctx.session, tab.id, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
      ctx.onRecord?.({ type: 'press_key', key });
      return { text: `Touche ${key} appuyée.` };
    }
    case 'scroll': {
      const dy = Number(args.dy) || 0;
      await cdp(ctx.session, tab.id, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: 400, y: 300, deltaX: 0, deltaY: dy });
      ctx.shot = null;
      ctx.onRecord?.({ type: 'scroll', value: dy });
      return { text: `Défilement de ${dy}.` };
    }
    case 'navigate': {
      const url = String(args.url ?? '');
      if (!/^https?:\/\//.test(url)) return { text: 'Adresse refusée : seules les adresses http et https sont ouvertes.' };
      if (isSensitiveUrl(url)) return { text: 'Adresse refusée : site sensible.' };
      await chrome.tabs.update(tab.id, { url });
      await sleep(2000);
      ctx.shot = null;
      ctx.onRecord?.({ type: 'navigate', url });
      return { text: `Ouverture de ${url}.` };
    }
    case 'click_element': {
      // Cherche un élément visible par son texte, son placeholder ou son libellé, puis clique dessus
      const query = String(args.query ?? '').trim();
      const [{ result: target }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [query],
        func: (q) => {
          const needle = q.toLowerCase();
          const candidates = document.querySelectorAll('a, button, input, textarea, select, label, summary, [role=button], [role=link], [role=searchbox], [role=textbox], [role=combobox], [contenteditable=true]');
          for (const el of candidates) {
            const text = [el.innerText, el.value, el.placeholder, el.getAttribute('aria-label'), el.title, el.name]
              .filter(Boolean).join(' ').toLowerCase();
            if (!text.includes(needle)) continue;
            el.scrollIntoView({ block: 'center' });
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: (el.innerText || el.placeholder || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 60) };
          }
          return null;
        }
      });
      if (!target) return { text: `Aucun élément visible trouvé pour « ${query} ».` };
      await showCursor(tab.id, target.x, target.y);
      await cdp(ctx.session, tab.id, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: target.x, y: target.y, button: 'left', clickCount: 1 });
      await cdp(ctx.session, tab.id, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x, y: target.y, button: 'left', clickCount: 1 });
      ctx.shot = null;
      ctx.onRecord?.({ type: 'click', selector: `text=${query}` });
      return { text: `Clic sur « ${target.label} ».` };
    }
    default:
      return { text: `Outil inconnu : ${name}.` };
  }
}

/**
 * Exécute un outil pour le moteur local (serveur MCP de Vibe), hors boucle Mistral.
 * Le débogage est détaché après chaque appel ; la dernière capture reste disponible pour un clic.
 */
const liveCtx = { session: { attached: false }, shot: null, originalTask: '', apiKey: '', tabIds: new Set() };
export async function runLiveTool(name, args) {
  try {
    const result = await runTool(name, args, liveCtx);
    if (name === 'take_screenshot' && liveCtx.shot) {
      const [meta, data] = liveCtx.shot.dataUrl.split(',');
      return { text: result.text, image: data, mime: meta.slice(5, meta.indexOf(';')) };
    }
    return { text: result.text };
  } finally {
    if (liveCtx.session.attached) {
      await chrome.debugger.detach({ tabId: liveCtx.session.tabId }).catch(() => undefined);
      liveCtx.session.attached = false;
    }
  }
}

async function callMistral(apiKey, model, messages, allowTools) {
  const body = { model, messages, temperature: 0.2 };
  if (allowTools) Object.assign(body, { tools: TOOLS, tool_choice: 'auto' });
  const response = await fetch(`${MISTRAL_API_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Mistral a répondu ${response.status}${body ? ` : ${body.slice(0, 200)}` : ''}`);
  }
  const data = await response.json();
  return data.choices?.[0]?.message;
}

/**
 * @param {object} o { task, history, apiKey, model, emit(text), shouldStop() }
 * @returns {Promise<string>} la réponse finale (déjà envoyée par emit)
 */
export async function runBrowserTask({ task, history = [], apiKey, model, allowTools = true, emit, shouldStop, onRecord = null }) {
  const messages = [
    { role: 'system', content: allowTools ? SYSTEM_PROMPT : QUESTION_PROMPT },
    ...history.slice(-10).filter(m => typeof m.content === 'string'),
    { role: 'user', content: task }
  ];
  const ctx = { session: { attached: false }, shot: null, originalTask: task, apiKey, onRecord, tabIds: new Set() };
  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      if (shouldStop()) return 'Arrêté.';

      const reply = await callMistral(apiKey, model, messages, allowTools);
      if (!reply) throw new Error('Réponse vide de Mistral.');

      // pas d'outil demandé : c'est la réponse finale
      if (!reply.tool_calls?.length) {
        const text = reply.content || 'Terminé.';
        emit(text);
        return text;
      }

      messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: reply.tool_calls });
      const images = [];

      for (const call of reply.tool_calls) {
        const name = call.function?.name;
        let args = {};
        try { args = JSON.parse(call.function?.arguments || '{}'); } catch { /* arguments invalides */ }
        emit(`• ${describe(name, args)}`);
        const result = await runTool(name, args, ctx);
        messages.push({ role: 'tool', name, tool_call_id: call.id, content: result.text });
        if (ctx.shot && name === 'take_screenshot') images.push(ctx.shot.dataUrl);
        if (shouldStop()) return 'Arrêté.';
      }

      // seule la dernière capture reste dans le contexte, pour limiter la taille
      if (images.length) {
        for (const m of messages) {
          if (Array.isArray(m.content)) m.content = m.content.filter(p => p.type !== 'image_url');
        }
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: 'Voici la capture demandée.' },
            { type: 'image_url', image_url: images[images.length - 1] }
          ]
        });
      }
    }
    const text = `Arrêt : ${MAX_STEPS} étapes atteintes sans conclusion.`;
    emit(text);
    return text;
  } finally {
    if (ctx.session.attached) {
      await chrome.debugger.detach({ tabId: ctx.session.tabId }).catch(() => undefined);
    }
  }
}

function describe(name, args) {
  switch (name) {
    case 'list_tabs': return 'Liste des onglets ouverts';
    case 'get_page_text': return 'Lecture du texte de la page';
    case 'take_screenshot': return 'Capture de la page';
    case 'click': return `Clic (${Math.round(args.x)}, ${Math.round(args.y)})`;
    case 'type_text': return `Saisie : « ${String(args.text ?? '').slice(0, 60)} »`;
    case 'press_key': return `Touche ${args.key}`;
    case 'scroll': return `Défilement ${args.dy}`;
    case 'navigate': return `Ouverture ${args.url}`;
    case 'click_element': return `Clic sur « ${String(args.query ?? '').slice(0, 40)} »`;
    default: return name;
  }
}
