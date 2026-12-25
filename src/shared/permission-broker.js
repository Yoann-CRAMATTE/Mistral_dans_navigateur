/** Met en attente les décisions utilisateur sans laisser le modèle s’auto-approuver. */

export function createPermissionBroker({ timeoutMs = 60000 } = {}) {
  let nextId = 1;
  const pending = new Map();

  return {
    request(port, request, timeoutOverride) {
      return new Promise((resolve) => {
        const id = String(nextId++);
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve({ approved: false, reason: 'timeout' });
        }, timeoutOverride ?? timeoutMs);
        pending.set(id, { port, resolve, timer });
        port.postMessage({ type: 'PERMISSION_REQUEST', id, request });
      });
    },

    resolve(message) {
      const id = String(message?.id ?? '');
      const entry = pending.get(id);
      if (!entry) return false;
      clearTimeout(entry.timer);
      pending.delete(id);
      const result = {
        approved: message.approved === true,
        scope: message.scope === 'always' ? 'always' : 'once',
        reason: message.reason || '',
      };
      if (message.answer !== undefined) result.answer = String(message.answer);
      entry.resolve(result);
      return true;
    },

    disconnect(port) {
      for (const [id, entry] of pending.entries()) {
        if (entry.port !== port) continue;
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.resolve({ approved: false, reason: 'disconnect' });
      }
    },

    get pendingCount() {
      return pending.size;
    },
  };
}
