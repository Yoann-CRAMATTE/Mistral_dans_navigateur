// Agent navigateur : Mistral regarde une capture de l'onglet et agit avec la souris et le clavier
// (protocole de débogage de Chrome). Chaque action est renvoyée à la sidebar, et l'utilisateur peut tout arrêter.
import { isSensitiveUrl } from '../shared/sensitive-sites.js';

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';
const MAX_STEPS = 20;
const DEBUGGER_VERSION = '1.3';

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'click',
      description: "Clique à la position (x, y) exprimée en pixels de la dernière capture d'écran.",
      parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'type_text',
      description: 'Saisit du texte dans l\'élément actuellement sélectionné (cliquez d\'abord dans le champ).',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'press_key',
      description: 'Appuie sur une touche : Enter, Tab, Escape, Backspace, ArrowDown ou ArrowUp.',
      parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'scroll',
      description: 'Fait défiler la page verticalement. dy positif = vers le bas.',
      parameters: { type: 'object', properties: { dy: { type: 'number' } }, required: ['dy'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'navigate',
      description: "Ouvre une adresse web (http ou https) dans l'onglet courant.",
      parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      description: "Termine la tâche et donne la réponse finale à l'utilisateur.",
      parameters: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] }
    }
  }
];

const KEYS = {
  Enter: { keyCode: 13, code: 'Enter', text: '\r' },
  Tab: { keyCode: 9, code: 'Tab' },
  Escape: { keyCode: 27, code: 'Escape' },
  Backspace: { keyCode: 8, code: 'Backspace' },
  ArrowDown: { keyCode: 40, code: 'ArrowDown' },
  ArrowUp: { keyCode: 38, code: 'ArrowUp' }
};

function cdp(tabId, method, params = {}) {
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) throw new Error("Aucun onglet actif.");
  return tab;
}

async function captureTab(tab) {
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);
  const [{ result: viewport }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({ w: window.innerWidth, h: window.innerHeight })
  });
  return { dataUrl, imgW: bitmap.width, imgH: bitmap.height, cssW: viewport.w, cssH: viewport.h };
}

// Coordonnées de la capture (pixels image) → pixels CSS de la page
function toCss(x, y, shot) {
  return { x: x * (shot.cssW / shot.imgW), y: y * (shot.cssH / shot.imgH) };
}

async function runAction(tab, shot, name, args) {
  switch (name) {
    case 'click': {
      const p = toCss(Number(args.x), Number(args.y), shot);
      await cdp(tab.id, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await cdp(tab.id, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      return `Clic en (${Math.round(args.x)}, ${Math.round(args.y)}).`;
    }
    case 'type_text': {
      // pas de saisie dans un champ de mot de passe
      const [{ result: isPassword }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => document.activeElement?.type === 'password'
      });
      if (isPassword) return 'Saisie refusée : champ de mot de passe.';
      await cdp(tab.id, 'Input.insertText', { text: String(args.text ?? '') });
      return `Texte saisi (${String(args.text ?? '').length} caractères).`;
    }
    case 'press_key': {
      const key = String(args.key ?? '');
      const k = KEYS[key];
      if (!k) return `Touche non prise en charge : ${key}.`;
      const base = { key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
      await cdp(tab.id, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: k.text });
      await cdp(tab.id, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
      return `Touche ${key} appuyée.`;
    }
    case 'scroll': {
      const dy = Number(args.dy) || 0;
      await cdp(tab.id, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel', x: shot.cssW / 2, y: shot.cssH / 2, deltaX: 0, deltaY: dy
      });
      return `Défilement de ${dy}.`;
    }
    case 'navigate': {
      const url = String(args.url ?? '');
      if (!/^https?:\/\//.test(url)) return 'Adresse refusée : seules les adresses http et https sont ouvertes.';
      if (isSensitiveUrl(url)) return 'Adresse refusée : site sensible.';
      await chrome.tabs.update(tab.id, { url });
      await new Promise(r => setTimeout(r, 2000));
      return `Ouverture de ${url}.`;
    }
    default:
      return `Outil inconnu : ${name}.`;
  }
}

async function callMistral(apiKey, model, messages) {
  const response = await fetch(`${MISTRAL_API_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, tools: TOOLS, tool_choice: 'auto', temperature: 0.2 })
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Mistral a répondu ${response.status}${body ? ` : ${body.slice(0, 200)}` : ''}`);
  }
  const data = await response.json();
  return data.choices?.[0]?.message;
}

/**
 * Lance une tâche navigateur.
 * @param {object} o  { task, apiKey, model, emit(text), shouldStop() }
 * @returns {Promise<string>} la réponse finale
 */
export async function runBrowserTask({ task, apiKey, model, emit, shouldStop }) {
  const tab = await activeTab();
  if (isSensitiveUrl(tab.url || '')) {
    return "Je n'agis pas sur ce site (liste des sites sensibles).";
  }

  await chrome.debugger.attach({ tabId: tab.id }, DEBUGGER_VERSION);
  const messages = [
    {
      role: 'system',
      content: [
        "Tu es Vibe, un agent qui agit dans le navigateur de l'utilisateur.",
        "À chaque étape tu reçois une capture de l'onglet actif. Tu agis avec les outils : click (coordonnées en pixels de la capture), type_text (après avoir cliqué dans le champ), press_key, scroll, navigate.",
        "Avance pas à pas, vérifie chaque capture, et appelle finish dès que la tâche est faite ou impossible. Ne fais jamais d'achat, de paiement, d'envoi de message ou de suppression sans que l'utilisateur l'ait demandé explicitement."
      ].join('\n')
    },
    { role: 'user', content: task }
  ];

  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      if (shouldStop()) return 'Tâche arrêtée par l\'utilisateur.';

      const shot = await captureTab(tab);
      // on ne garde que la dernière capture dans le contexte, pour limiter la taille
      for (const m of messages) {
        if (Array.isArray(m.content)) m.content = m.content.filter(p => p.type !== 'image_url');
      }
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: `Capture ${shot.imgW}×${shot.imgH} px, étape ${step}/${MAX_STEPS}.` },
          { type: 'image_url', image_url: shot.dataUrl }
        ]
      });

      const reply = await callMistral(apiKey, model, messages);
      if (!reply) throw new Error('Réponse vide de Mistral.');
      messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: reply.tool_calls ?? undefined });

      if (!reply.tool_calls?.length) {
        // pas d'outil : la réponse texte est la fin
        return reply.content || 'Terminé.';
      }

      for (const call of reply.tool_calls) {
        const name = call.function?.name;
        let args = {};
        try { args = JSON.parse(call.function?.arguments || '{}'); } catch { /* arguments invalides */ }

        if (name === 'finish') {
          emit(`Terminé : ${args.message ?? ''}`);
          return String(args.message ?? 'Terminé.');
        }
        emit(`Action : ${name} ${JSON.stringify(args)}`);
        const result = await runAction(tab, shot, name, args);
        emit(`→ ${result}`);
        messages.push({ role: 'tool', name, tool_call_id: call.id, content: result });
        if (shouldStop()) return 'Tâche arrêtée par l\'utilisateur.';
      }
    }
    return `Arrêt : ${MAX_STEPS} étapes atteintes sans conclusion.`;
  } finally {
    await chrome.debugger.detach({ tabId: tab.id }).catch(() => undefined);
  }
}
