// Utilitaire de test : simule uniquement les API Chrome externes.
// Les modules de politique et les outils navigateur restent les vrais modules.

function createStorageArea(store) {
  return {
    async get(keys) {
      if (keys === null || keys === undefined) return { ...store };
      if (typeof keys === 'string') return { [keys]: store[keys] };
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.filter((key) => store[key] !== undefined).map((key) => [key, store[key]]));
      }
      return { ...keys, ...store };
    },
    async set(values) {
      Object.assign(store, values);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
    },
  };
}

export function installBrowserMock(initialTabs = []) {
  const tabs = initialTabs.map((tab) => ({ ...tab }));
  const stores = { local: {}, session: {} };
  const calls = { create: [], update: [], cdp: [], scripting: [] };

  globalThis.chrome = {
    storage: {
      local: createStorageArea(stores.local),
      session: createStorageArea(stores.session),
    },
    tabs: {
      async query(query = {}) {
        return query.active ? tabs.filter((tab) => tab.active) : [...tabs];
      },
      async get(tabId) {
        const tab = tabs.find((candidate) => candidate.id === Number(tabId));
        if (!tab) throw new Error('Onglet introuvable');
        return { ...tab };
      },
      async create(options) {
        calls.create.push({ ...options });
        const tab = { id: 100 + calls.create.length, title: '', active: true, ...options };
        tabs.forEach((candidate) => { candidate.active = false; });
        tabs.push(tab);
        return { ...tab };
      },
      async update(tabId, options) {
        calls.update.push({ tabId: Number(tabId), ...options });
        const tab = tabs.find((candidate) => candidate.id === Number(tabId));
        if (!tab) throw new Error('Onglet introuvable');
        Object.assign(tab, options);
        return { ...tab };
      },
    },
    scripting: {
      async executeScript({ target, func, args = [] }) {
        calls.scripting.push({ tabId: target.tabId, source: func.toString(), args });
        const source = func.toString();
        if (source.includes('document.body?.innerText')) return [{ result: 'Page ordinaire' }];
        if (source.includes('const needle = q.toLowerCase()')) {
          const tab = tabs.find((candidate) => candidate.id === Number(target.tabId));
          return [{ result: { x: 20, y: 20, label: tab?.targetLabel || String(args[0] || 'Élément') } }];
        }
        if (source.includes('document.activeElement?.type')) return [{ result: false }];
        return [{ result: undefined }];
      },
    },
    debugger: {
      async attach() {},
      async detach() {},
      async sendCommand(target, method, params) {
        calls.cdp.push({ tabId: target.tabId, method, params });
        return {};
      },
    },
  };

  return { tabs, stores, calls };
}

export function createToolContext(overrides = {}) {
  return {
    session: { attached: false },
    shot: null,
    originalTask: '',
    apiKey: '',
    tabIds: new Set(),
    onRecord: null,
    requestPermission: null,
    ...overrides,
  };
}
