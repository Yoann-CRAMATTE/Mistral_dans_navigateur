// Moteur local (prototype) : envoie le chat à l'hôte natif, qui relaie vers Mistral Vibe.
// Pas de clé API : c'est le compte Mistral connecté à Vibe qui répond.
const HOST_NAME = 'com.europasoft.vibe_browser';

let port = null;
let current = null; // { onChunk, onDone, onError, full } pour le message en cours

function ensurePort() {
  if (port) return port;
  port = chrome.runtime.connectNative(HOST_NAME);
  port.onMessage.addListener((m) => {
    if (!current) return;
    if (m.type === 'chunk') {
      current.full += m.text;
      current.onChunk(m.text);
    } else if (m.type === 'done') {
      const done = current;
      current = null;
      done.onDone(done.full);
    } else if (m.type === 'error') {
      const failed = current;
      current = null;
      failed?.onError(new Error(m.error));
    }
  });
  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message ?? 'Hôte natif arrêté';
    port = null;
    const failed = current;
    current = null;
    failed?.onError(new Error(`Moteur local indisponible : ${reason}`));
  });
  return port;
}

/** Envoie un message et reçoit ses morceaux. */
export function sendLocal(text, { onChunk, onDone, onError }) {
  if (current) {
    onError(new Error('Une réponse est déjà en cours.'));
    return;
  }
  current = { onChunk, onDone, onError, full: '' };
  try {
    ensurePort().postMessage({ type: 'prompt', text });
  } catch (e) {
    current = null;
    onError(e instanceof Error ? e : new Error(String(e)));
  }
}

/** Repart d'une discussion vide côté Vibe. */
export function resetLocal() {
  if (port) port.postMessage({ type: 'reset' });
}
