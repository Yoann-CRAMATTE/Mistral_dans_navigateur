import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock, createToolContext } from './helpers/browser-mock.js';
import { runTool, runLiveTool, configureLiveTools, runBrowserTask } from '../src/background/browser-agent.js';
import { listSitePermissions } from '../src/shared/site-access.js';
import { stopAllWorkIndicators } from '../src/background/work-indicator.js';

afterEach(async () => {
  configureLiveTools();
  if (globalThis.chrome) await stopAllWorkIndicators();
  delete globalThis.chrome;
});

function contentReadCalls(calls) {
  return calls.scripting.filter((call) => (
    call.source.includes('document.body?.innerText') || call.source.includes('const needle = q.toLowerCase()')
  ));
}

describe('Agent navigateur - nouvel onglet et recherche depuis un site sensible', () => {
  it('ouvre Bing dans un nouvel onglet sans lire GitHub', async () => {
    const { calls } = installBrowserMock([
      { id: 1, url: 'https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur', active: true },
    ]);
    const ctx = createToolContext({ originalTask: 'Recherche un chapeau melon sur Bing' });

    const result = await runTool('open_tab', { url: 'https://www.bing.com/' }, ctx);

    assert.strictEqual(calls.create.length, 1);
    assert.strictEqual(calls.create[0].url, 'https://www.bing.com/');
    assert.ok(calls.scripting.every((call) => call.tabId !== 1));
    assert.strictEqual(contentReadCalls(calls).length, 0);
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
    assert.strictEqual(contentReadCalls(calls).length, 0);
    assert.match(result.text, /Ouverture/);
  });

  it('respecte un nouvel onglet par site même si le modèle choisit navigate', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://github.com/', active: true }]);
    const ctx = createToolContext({ originalTask: 'Ouvre un nouvel onglet pour chaque nouveau site' });

    await runTool('navigate', { url: 'https://one.example/' }, ctx);
    await runTool('navigate', { url: 'https://two.example/' }, ctx);

    assert.deepStrictEqual(calls.create.map((call) => call.url), ['https://one.example/', 'https://two.example/']);
    assert.strictEqual(calls.update.length, 0);
  });

  it('ne force pas un nouvel onglet quand la demande l’interdit', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://github.com/', active: true }]);
    const ctx = createToolContext({ originalTask: 'N’ouvre pas de nouvel onglet pour chaque site' });

    await runTool('navigate', { url: 'https://one.example/' }, ctx);

    assert.strictEqual(calls.create.length, 0);
    assert.strictEqual(calls.update.length, 1);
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

  it('joint les liens visibles avec leur href exact', async () => {
    installBrowserMock([{ id: 1, url: 'https://www.kleinanzeigen.de/s-samsung-qn90d/k0', active: true }]);
    const original = chrome.scripting.executeScript;
    chrome.scripting.executeScript = async (options) => {
      if (String(options.func).includes('document.body?.innerText')) {
        return [{
          result: {
            text: 'Annonces',
            links: [{ label: 'Samsung GQ65QN90D', href: 'https://www.kleinanzeigen.de/s-anzeige/samsung-gq65qn90d/3587950641-175-1144' }],
          },
        }];
      }
      return original(options);
    };
    const ctx = createToolContext({ originalTask: 'Liste les annonces de cette page' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.match(result.text, /^Annonces/);
    assert.match(result.text, /\[Liens visibles/);
    assert.match(result.text, /samsung-gq65qn90d\/3587950641-175-1144/);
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

describe('Agent navigateur - indicateurs visuels', () => {
  it('utilise le curseur orange de 48 px avant un clic sémantique', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/produit', active: true }]);
    const ctx = createToolContext({ originalTask: 'Voir les détails' });

    await runTool('click_element', { query: 'Voir les détails' }, ctx);

    const cursorCall = calls.scripting.find((call) => call.source.includes('__vibe_cursor'));
    assert.ok(cursorCall);
    assert.strictEqual(cursorCall.args[2], 48);
    assert.strictEqual(cursorCall.args[3], '#FA500F');
  });

  it('affiche la bordure pendant la tâche et la retire à la réponse finale', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://www.amazon.fr/produit', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? {
            content: '',
            tool_calls: [{ id: 'call-1', function: { name: 'get_page_text', arguments: '{}' } }],
          }
        : { content: 'Lecture terminée' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };

    try {
      const final = await runBrowserTask({
        task: 'Lis la page',
        apiKey: 'test',
        model: 'test',
        emit() {},
        shouldStop: () => false,
      });

      assert.strictEqual(final, 'Lecture terminée');
      const borderCalls = calls.scripting.filter((call) => call.source.includes('__vibe_work_border'));
      assert.ok(borderCalls.length >= 2);
      assert.match(borderCalls.at(-1).source, /remove\(\)/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Agent navigateur - cookies', () => {
  it('refuse les cookies avant de lire la page', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabels: ['Tout accepter', 'Tout refuser'],
    }]);
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async () => { throw new Error('Aucun arbitrage ne doit être nécessaire'); },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.text, 'Page ordinaire');
    const targetCall = calls.scripting.find((call) => call.source.includes('findConsentTarget'));
    assert.ok(targetCall);
    assert.strictEqual(targetCall.args[0], 'Tout refuser');
    assert.strictEqual(calls.cdp.length, 2);
  });

  it('stoppe avant la lecture si Tout accepter est refusé par l’utilisateur', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabels: ['Tout accepter'],
    }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'cookie');
    assert.strictEqual(contentReadCalls(calls).length, 0);
    assert.strictEqual(calls.cdp.length, 0);
  });

  it('n’accepte tout qu’après l’approbation explicite de l’utilisateur', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabels: ['Tout accepter'],
    }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: true };
      },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.text, 'Page ordinaire');
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'cookie');
    const targetCall = calls.scripting.find((call) => call.source.includes('findConsentTarget'));
    assert.ok(targetCall);
    assert.strictEqual(targetCall.args[0], 'Tout accepter');
    assert.strictEqual(calls.cdp.length, 2);
  });

  it('traite le refus dans une iframe avec un clic DOM ciblé', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentFrames: [
        { frameId: 0, labels: ['Tout accepter'] },
        { frameId: 7, labels: ['Tout refuser'] },
      ],
    }]);
    const ctx = createToolContext({ originalTask: 'Lis la page' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.text, 'Page ordinaire');
    const domCall = calls.scripting.find((call) => call.source.includes('clickConsentDom'));
    assert.ok(domCall);
    assert.deepStrictEqual(domCall.frameIds, [7]);
    assert.strictEqual(calls.cdp.length, 0);
  });

  it('bloque la lecture derrière une bannière initiale ambiguë comme OK', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabels: ['OK'],
    }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'cookie');
    assert.strictEqual(requests[0].summary, 'OK');
    assert.strictEqual(contentReadCalls(calls).length, 0);
  });

  it('bloque la lecture si la bannière reste visible après le refus', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabels: ['Tout refuser'],
      consentLabelsByStep: [['Tout refuser']],
    }], { persistentConsent: true });
    const ctx = createToolContext({ originalTask: 'Lis la page' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(contentReadCalls(calls).length, 0);
  });

  it('revérifie les cookies si la bannière apparaît après le premier scan', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      consentLabelsByStep: [[], ['Tout refuser']],
    }]);
    const ctx = createToolContext({ originalTask: 'Lis la page' });

    await runTool('get_page_text', {}, ctx);
    await runTool('get_page_text', {}, ctx);

    const targetCalls = calls.scripting.filter((call) => call.source.includes('findConsentTarget'));
    assert.strictEqual(targetCalls.length, 1);
    assert.strictEqual(targetCalls[0].args[0], 'Tout refuser');
  });
});

describe('Agent navigateur - pop-ups parasites', () => {
  it('ferme une pop-in sûre avant de lire la page', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      popupLabels: ['Non merci'],
    }]);
    const ctx = createToolContext({ originalTask: 'Lis la page' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.text, 'Page ordinaire');
    assert.ok(calls.scripting.some((call) => call.source.includes('findPopupTarget')));
    assert.strictEqual(calls.cdp.length, 2);
  });

  it('demande un arbitrage pour une pop-up sans fermeture sûre', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      popupLabels: ['S’abonner'],
    }]);
    const requests = [];
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: false };
      },
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'popup');
    assert.strictEqual(contentReadCalls(calls).length, 0);
  });

  it('ferme une pop-up dans une iframe avec un clic DOM ciblé', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      popupFrames: [{
        frameId: 7,
        roots: [{
          id: 'r7',
          candidates: [{ key: 'c7', label: 'Fermer', text: 'Fermer', className: '', id: '', testId: '' }],
        }],
      }],
    }]);
    const ctx = createToolContext({ originalTask: 'Lis la page' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.text, 'Page ordinaire');
    const domCall = calls.scripting.find((call) => call.source.includes('clickPopupDom'));
    assert.ok(domCall);
    assert.deepStrictEqual(domCall.frameIds, [7]);
  });

  it('bloque la lecture si la pop-up reste visible après la fermeture', async () => {
    const { calls } = installBrowserMock([{
      id: 1,
      url: 'https://www.amazon.fr/produit',
      active: true,
      popupLabels: ['Fermer'],
    }], { persistentConsent: true });
    const ctx = createToolContext({
      originalTask: 'Lis la page',
      requestPermission: async () => ({ approved: false }),
    });

    const result = await runTool('get_page_text', {}, ctx);

    assert.strictEqual(result.requiresApproval, true);
    assert.strictEqual(contentReadCalls(calls).length, 0);
  });
});

describe('Agent navigateur - recherche multi-sources', () => {
  it('ouvre et lit les sources séquentiellement puis retourne leurs textes', async () => {
    const oneUrl = 'https://one.example/search?q=pneu%20205%2055%20R16';
    const twoUrl = 'https://two.example/search?q=pneu%20205%2055%20R16';
    const { calls } = installBrowserMock([{ id: 1, url: 'https://github.com/', active: true }], {
      pageTextByUrl: { [oneUrl]: 'Texte un', [twoUrl]: 'Texte deux' },
    });
    const ctx = createToolContext({ originalTask: 'Compare les pneus' });

    const result = await runTool('research_sources', {
      query: 'pneu 205 55 R16',
      sources: [
        { name: 'Un', searchUrl: 'https://one.example/search?q={{query}}' },
        { name: 'Deux', searchUrl: 'https://two.example/search?q={{query}}' },
      ],
    }, ctx);

    assert.doesNotMatch(result.text, /Outil inconnu/);
    assert.deepStrictEqual(calls.create.map((call) => call.url), [oneUrl, twoUrl]);
    assert.deepStrictEqual(
      calls.events.filter((event) => event.startsWith('create:') || event.startsWith('text:')),
      [`create:${oneUrl}`, `text:${oneUrl}`, `create:${twoUrl}`, `text:${twoUrl}`],
    );
    const results = JSON.parse(result.text);
    assert.deepStrictEqual(results.map((entry) => entry.name), ['Un', 'Deux']);
    assert.deepStrictEqual(results.map((entry) => entry.text), ['Texte un', 'Texte deux']);
    assert.deepStrictEqual(results.map((entry) => entry.tabId), [101, 102]);
  });

  it('refuse les URLs incomplètes, non web et les listes de plus de cinq sources', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://github.com/', active: true }]);
    const ctx = createToolContext({ originalTask: 'Compare' });

    const missing = await runTool('research_sources', {
      query: 'pneu',
      sources: [{ name: 'Un', searchUrl: 'https://one.example/search' }],
    }, ctx);
    assert.match(missing.text, /query/i);

    const invalid = await runTool('research_sources', {
      query: 'pneu',
      sources: [{ name: 'Un', searchUrl: 'javascript:alert({{query}})' }],
    }, ctx);
    assert.match(invalid.text, /http/i);

    const tooMany = await runTool('research_sources', {
      query: 'pneu',
      sources: Array.from({ length: 6 }, (_, index) => ({
        name: `Source ${index}`,
        searchUrl: `https://example${index}.com/search?q={{query}}`,
      })),
    }, ctx);
    assert.match(tooMany.text, /5/);
    assert.strictEqual(calls.create.length, 0);
  });

  it('traite les cookies sur chaque nouvel onglet avant sa lecture', async () => {
    const url = 'https://one.example/search?q=pneu';
    const { calls } = installBrowserMock([{ id: 1, url: 'https://github.com/', active: true }], {
      pageTextByUrl: { [url]: 'Texte un' },
      consentByUrl: { [url]: ['Tout refuser'] },
    });
    const ctx = createToolContext({ originalTask: 'Compare' });

    const result = await runTool('research_sources', {
      query: 'pneu',
      sources: [{ name: 'Un', searchUrl: 'https://one.example/search?q={{query}}' }],
    }, ctx);

    const targetCall = calls.scripting.find((call) => call.source.includes('findConsentTarget'));
    assert.ok(targetCall);
    assert.strictEqual(targetCall.args[0], 'Tout refuser');
    assert.strictEqual(calls.cdp.length, 2);
    assert.strictEqual(JSON.parse(result.text)[0].text, 'Texte un');
  });
});
