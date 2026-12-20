import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock, createToolContext } from './helpers/browser-mock.js';
import { runTool, runLiveTool, configureLiveTools } from '../src/background/browser-agent.js';
import { listSitePermissions } from '../src/shared/site-access.js';

afterEach(() => {
  configureLiveTools();
  delete globalThis.chrome;
});

describe('Agent navigateur - nouvel onglet et recherche depuis un site sensible', () => {
  it('ouvre Bing dans un nouvel onglet sans lire GitHub', async () => {
    const { calls } = installBrowserMock([
      { id: 1, url: 'https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur', active: true },
    ]);
    const ctx = createToolContext({ originalTask: 'Recherche un chapeau melon sur Bing' });

    const result = await runTool('open_tab', { url: 'https://www.bing.com/' }, ctx);

    assert.strictEqual(calls.create.length, 1);
    assert.strictEqual(calls.create[0].url, 'https://www.bing.com/');
    assert.strictEqual(calls.scripting.length, 0);
    assert.match(result.text, /onglet/i);
  });

  it('recherche « chapeau melon » sur Bing à la demande', async () => {
    const { calls } = installBrowserMock([
      { id: 1, url: 'https://github.com/', active: true },
    ]);
    const ctx = createToolContext({ originalTask: 'Recherche chapeau melon' });

    await runTool('search_web', { query: 'chapeau melon', engine: 'bing' }, ctx);

    assert.strictEqual(calls.create.length, 1);
    assert.strictEqual(calls.create[0].url, 'https://www.bing.com/search?q=chapeau+melon');
  });

  it('laisse naviguer vers Bing depuis un onglet bancaire sans lire la banque', async () => {
    const { calls } = installBrowserMock([
      { id: 1, url: 'https://www.bnpparibas.net/', active: true },
    ]);
    const ctx = createToolContext({ originalTask: 'Va sur Bing' });

    const result = await runTool('navigate', { url: 'https://www.bing.com/' }, ctx);

    assert.strictEqual(calls.update.length, 1);
    assert.strictEqual(calls.update[0].url, 'https://www.bing.com/');
    assert.strictEqual(calls.scripting.length, 0);
    assert.match(result.text, /Ouverture/);
  });
});

describe('Agent navigateur - autorisation par site', () => {
  it('demande puis mémorise l’accès à un site sensible avant de le lire', async () => {
    installBrowserMock([{ id: 1, url: 'https://www.bnpparibas.net/', active: true }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Lis le solde',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: true, scope: 'once' };
      },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'site');
    assert.strictEqual(requests[0].hostname, 'bnpparibas.net');
    assert.strictEqual(result.text, 'Page ordinaire');
    const rules = await listSitePermissions();
    assert.strictEqual(rules[0].hostname, 'bnpparibas.net');
    assert.strictEqual(rules[0].scope, 'once');
  });

  it('laisse lire Amazon sans panneau d’autorisation', async () => {
    installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/s?k=tv', active: true }]);
    const ctx = createToolContext({
      originalTask: 'Compare les téléviseurs',
      requestPermission: async () => { throw new Error('Aucun panneau ne doit être demandé'); },
    });

    const result = await runTool('get_page_text', {}, ctx);
    assert.strictEqual(result.text, 'Page ordinaire');
  });
});

describe('Agent navigateur - panier et commande', () => {
  it('ajoute au panier sans confirmation supplémentaire quand tu le demandes', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/produit', active: true }]);
    const ctx = createToolContext({
      originalTask: 'Ajoute ce modèle au panier',
      requestPermission: async () => { throw new Error('Le panier ne doit pas demander de confirmation finale'); },
    });

    await runTool('click_element', { query: 'Ajouter au panier' }, ctx);
    assert.strictEqual(calls.cdp.length, 2);
  });

  it('stoppe avant Commander et demande une confirmation séparée même si la demande initiale la mentionnait', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/panier', active: true }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Ajoute au panier et commande',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runTool('click_element', { query: 'Commander' }, ctx);

    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'action');
    assert.strictEqual(requests[0].risk, 'checkout');
    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(calls.cdp.length, 0);
  });

  it('enregistre le risque d’une touche de finalisation dans le workflow', async () => {
    installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/panier', active: true }]);
    const steps = [];
    const ctx = createToolContext({
      originalTask: 'Commande ce téléviseur',
      requestPermission: async () => ({ approved: true }),
      onRecord: (step) => steps.push(step),
    });

    await runTool('press_key', { key: 'Enter' }, ctx);

    assert.strictEqual(steps.length, 1);
    assert.strictEqual(steps[0].type, 'press_key');
    assert.strictEqual(steps[0].risk, 'checkout');
  });

  it('revérifie le libellé réel avant de cliquer sur un bouton de paiement', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/panier',
      active: true,
      targetLabel: 'Continuer vers le paiement',
    }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Ajoute ce modèle au panier',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runTool('click_element', { query: 'Continuer' }, ctx);

    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].risk, 'checkout');
    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(calls.cdp.length, 0);
  });

  it('exécute la commande seulement après approbation de cette action précise', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/panier', active: true }]);
    const ctx = createToolContext({
      originalTask: 'Commande ce téléviseur',
      requestPermission: async () => ({ approved: true }),
    });

    await runTool('click_element', { query: 'Commander' }, ctx);
    assert.strictEqual(calls.cdp.length, 2);
  });
});

describe('Agent navigateur - contexte du moteur local', () => {
  it('relaye la demande originale et la confirmation au panneau sans modifier le client MCP', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/panier', active: true }]);
    const requests = [];
    configureLiveTools({
      originalTask: 'Ajoute au panier et commande',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runLiveTool('click_element', { query: 'Commander' });

    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'action');
    assert.strictEqual(requests[0].risk, 'checkout');
    assert.strictEqual(calls.cdp.length, 0);
    assert.match(result.text, /confirmation refusée/i);
  });
});
