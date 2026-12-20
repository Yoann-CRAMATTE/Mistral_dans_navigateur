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

export function installBrowserMock(initialTabs = [], { pageTextByUrl = {}, consentByUrl = {} } = {}) {
  const tabs = initialTabs.map((tab) => ({ ...tab }));
  const stores = { local: {}, session: {} };
  const calls = { create: [], update: [], cdp: [], scripting: [], events: [] };
  const consentReads = new Map();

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
        calls.events.push(`create:${options.url}`);
        const tab = {
          id: 100 + calls.create.length,
          title: '',
          active: true,
          ...options,
          consentLabels: consentByUrl[options.url] || options.consentLabels || [],
        };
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
      async executeScript({ target, func, args = [], allFrames = false }) {
        calls.scripting.push({ tabId: target.tabId, frameIds: target.frameIds, allFrames, source: func.toString(), args });
        const source = func.toString();
        const tab = tabs.find((candidate) => candidate.id === Number(target.tabId));
        if (source.includes('collectConsentCandidates') && tab?.consentFrames) {
          return tab.consentFrames.map((frame) => ({
            frameId: frame.frameId,
            result: { labels: frame.labels || [], toggles: frame.toggles || [] },
          }));
        }
        if (source.includes('collectConsentCandidates')) {
          const readIndex = consentReads.get(tab?.id) || 0;
          consentReads.set(tab?.id, readIndex + 1);
          return [{
            result: {
              labels: tab?.consentLabelsByStep?.[readIndex] ?? tab?.consentLabels ?? [],
              toggles: tab?.consentTogglesByStep?.[readIndex] ?? tab?.consentToggles ?? [],
            },
          }];
        }
        if (source.includes('findConsentTarget')) {
          return [{ result: { found: true, x: 20, y: 20, label: String(args[0] || '') } }];
        }
        if (source.includes('clickConsentDom')) {
          return [{ result: { found: true, label: String(args[0] || '') } }];
        }
        if (source.includes('setConsentToggle')) {
          return [{ result: { found: true, label: args[0]?.label, checked: args[0]?.checked } }];
        }
        if (source.includes('document.body?.innerText')) {
          calls.events.push(`text:${tab?.url || ''}`);
          return [{ result: tab?.pageText ?? pageTextByUrl[tab?.url] ?? 'Page ordinaire' }];
        }
        if (source.includes('const needle = q.toLowerCase()')) {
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
