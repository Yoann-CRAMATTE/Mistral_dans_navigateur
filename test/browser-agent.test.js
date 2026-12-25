import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

import { installBrowserMock, createToolContext } from './helpers/browser-mock.js';
import { runTool, runLiveTool, configureLiveTools, runBrowserTask, parsePlan, detectBrokenPage, SYSTEM_PROMPT, QUESTION_PROMPT } from '../src/background/browser-agent.js';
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

describe('Agent navigateur - plan numéroté et exécution séquentielle', () => {
  it('parsePlan extrait les étapes numérotées (formats « 1. » et « 1) »)', () => {
    assert.deepStrictEqual(
      parsePlan('Plan :\n1. Ouvrir le site A\n2. Lire le texte\n3) Comparer les prix'),
      ['Ouvrir le site A', 'Lire le texte', 'Comparer les prix'],
    );
    assert.deepStrictEqual(parsePlan('  1.  Première étape  \n2. Deuxième'), ['Première étape', 'Deuxième']);
  });

  it('parsePlan ignore les textes sans liste numérotée ou à une seule étape', () => {
    assert.deepStrictEqual(parsePlan('Bonjour, je vais vous aider.'), []);
    assert.deepStrictEqual(parsePlan('1. Seule étape'), []);
    assert.deepStrictEqual(parsePlan(''), []);
    assert.deepStrictEqual(parsePlan(null), []);
  });

  it('émet le plan puis coche chaque étape après l’action correspondante, dans l’ordre', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? {
            content: 'Plan :\n1. Ouvrir le site A\n2. Ouvrir le site B',
            tool_calls: [
              { id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } },
              { id: 'c2', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://b.example/' }) } },
            ],
          }
        : { content: 'Comparaison terminée.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };

    const plans = [];
    const steps = [];
    try {
      const final = await runBrowserTask({
        task: 'Compare A et B',
        apiKey: 'test',
        model: 'test',
        emit() {},
        shouldStop: () => false,
        onPlan: (items) => { plans.push(items); calls.events.push('plan'); },
        onPlanStep: (index) => { steps.push(index); calls.events.push(`step:${index}`); },
      });

      assert.strictEqual(final, 'Comparaison terminée.');
      assert.deepStrictEqual(plans, [['Ouvrir le site A', 'Ouvrir le site B']]);
      assert.deepStrictEqual(steps, [1, 2]);
      // Séquentialité verrouillée : chaque action termine avant la suivante, et le tick suit l’action
      assert.deepStrictEqual(calls.events, [
        'plan',
        'create:https://a.example/',
        'step:1',
        'create:https://b.example/',
        'step:2',
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('ne coche pas au-delà du nombre d’étapes du plan', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? {
            content: 'Plan :\n1. Ouvrir A\n2. Ouvrir B',
            tool_calls: [
              { id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } },
              { id: 'c2', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://b.example/' }) } },
              { id: 'c3', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://c.example/' }) } },
            ],
          }
        : { content: 'Terminé.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };

    const steps = [];
    try {
      await runBrowserTask({
        task: 'Trois onglets',
        apiKey: 'test',
        model: 'test',
        emit() {},
        shouldStop: () => false,
        onPlan: () => {},
        onPlanStep: (index) => steps.push(index),
      });
      assert.deepStrictEqual(steps, [1, 2], 'pas de tick au-delà du plan');
      assert.strictEqual(calls.create.length, 3, 'les 3 actions ont bien été exécutées');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('le prompt système impose le plan numéroté et les actions séquentielles', () => {
    assert.match(SYSTEM_PROMPT, /plan numéroté/i);
    assert.match(SYSTEM_PROMPT, /une par une/i);
    assert.match(SYSTEM_PROMPT, /jamais plusieurs actions en parallèle/i);
  });
});

describe('Agent navigateur - ouverture automatique et groupe d’onglets', () => {
  it('le prompt système impose l’ouverture automatique des onglets multi-sources', () => {
    assert.match(SYSTEM_PROMPT, /ouvre toi-même les onglets/i);
    assert.match(SYSTEM_PROMPT, /sans demander de confirmation/i);
  });

  it('regroupe les onglets ouverts par l’agent dans un groupe nommé « Vibe : … »', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? {
            content: 'Plan :\n1. Ouvrir A\n2. Ouvrir B',
            tool_calls: [
              { id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } },
              { id: 'c2', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://b.example/' }) } },
            ],
          }
        : { content: 'Terminé.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };

    try {
      await runBrowserTask({
        task: 'Compare A et B',
        apiKey: 'test',
        model: 'test',
        emit() {},
        shouldStop: () => false,
      });

      const group = calls.tabGroups.find((c) => c.method === 'group');
      const update = calls.tabGroups.find((c) => c.method === 'update');
      assert.ok(group, 'groupe créé');
      assert.deepStrictEqual(group.tabIds, [101, 102], 'les deux onglets ouverts par l’agent');
      assert.ok(update, 'groupe renommé');
      assert.strictEqual(update.groupId, 77);
      assert.strictEqual(update.title, 'Vibe : Compare A et B');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('ne crée pas de groupe pour un seul onglet ouvert', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? { content: '', tool_calls: [{ id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } }] }
        : { content: 'Terminé.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };

    try {
      await runBrowserTask({
        task: 'Ouvre A',
        apiKey: 'test',
        model: 'test',
        emit() {},
        shouldStop: () => false,
      });
      assert.strictEqual(calls.tabGroups.length, 0, 'pas de groupe pour un seul onglet');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('le manifest déclare la permission tabGroups', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    assert.ok(manifest.permissions.includes('tabGroups'), 'permission tabGroups présente');
  });
});

describe('Agent navigateur - boucle de contrôle', () => {
  it('detectBrokenPage repère les pages d’erreur et les pages vides', () => {
    assert.strictEqual(detectBrokenPage('Introuvable\nL’URL demandée est introuvable sur ce serveur.').broken, true);
    assert.strictEqual(detectBrokenPage('OUPS ! Mauvaise route. On vous remet dans le bon sens ?').broken, true);
    assert.strictEqual(detectBrokenPage('Error 404 Not Found').broken, true);
    assert.strictEqual(detectBrokenPage('').broken, true, 'page vide');
    assert.strictEqual(detectBrokenPage('(page sans texte)').broken, true);
    assert.strictEqual(detectBrokenPage('Court').broken, false, 'texte court mais réel : pas un motif d’erreur');
  });

  it('detectBrokenPage laisse passer une page normale, même avec « 404 » loin dans l’article', () => {
    const article = 'Guide des pneus '.repeat(60) + ' 404 est un code HTTP connu. ' + 'Fin de l’article. '.repeat(20);
    assert.strictEqual(detectBrokenPage(article).broken, false, 'le motif hors des 800 premiers caractères est ignoré');
    assert.strictEqual(detectBrokenPage('Liste des pneus 205/55 R16 avec prix et disponibilités pour chaque marque. '.repeat(3)).broken, false);
  });

  it('get_page_text signale une page en erreur au lieu de transmettre son contenu', async () => {
    installBrowserMock([{
      id: 1,
      url: 'https://shop.example/produit',
      active: true,
      pageText: 'Introuvable\nL’URL demandée est introuvable sur ce serveur.',
    }]);
    const ctx = createToolContext({ originalTask: 'Vérifie le prix du pneu' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.match(result.text, /PAGE EN ERREUR/, 'avertissement explicite pour le modèle');
    assert.match(result.text, /ne pas utiliser|N'utilise pas/i);
    assert.strictEqual(result.error, true);
    assert.doesNotMatch(result.text, /L’URL demandée est introuvable sur ce serveur\.$/, 'le contenu brut n’est pas transmis tel quel');
  });

  it('get_page_text transmet normalement une page saine', async () => {
    installBrowserMock([{
      id: 1,
      url: 'https://shop.example/produit',
      active: true,
      pageText: 'Pneu Xlent 4Season AS457 en 175/65 R14 : 42,47 €. Stock disponible. Livraison sous 3 jours. Garantie 2 ans.',
    }]);
    const ctx = createToolContext({ originalTask: 'Vérifie le prix du pneu' });

    const result = await runTool('get_page_text', {}, ctx);

    assert.doesNotMatch(result.text, /PAGE EN ERREUR/);
    assert.match(result.text, /42,47 €/);
  });

  it('le prompt système impose la boucle de contrôle et l’interdiction d’inventer', () => {
    assert.match(SYSTEM_PROMPT, /boucle de contrôle/i);
    assert.match(SYSTEM_PROMPT, /n'invente jamais/i);
    assert.match(SYSTEM_PROMPT, /page active/i, 'lire la page active d’abord');
    assert.match(SYSTEM_PROMPT, /PAGE EN ERREUR/, 'exploiter le signal de l’outil');
  });
});

describe('Agent navigateur - mode Question', () => {
  it('le prompt Question autorise la lecture et exige ask_user avant d’agir', () => {
    assert.ok(QUESTION_PROMPT, 'QUESTION_PROMPT exporté');
    assert.match(QUESTION_PROMPT, /page active|contexte de (la )?page/i, 'mentionne le contexte de page fourni');
    assert.match(QUESTION_PROMPT, /ignore/i, 'invité à ignorer le contexte si non pertinent');
    assert.match(QUESTION_PROMPT, /ask_user/, 'exige l’outil ask_user avant toute interaction');
    assert.match(QUESTION_PROMPT, /avant/i, 'conditionne l’action à la réponse de l’utilisateur');
    assert.doesNotMatch(QUESTION_PROMPT, /ne peux pas agir/i, 'n’interdit plus toute action');
  });

  it('fournit les outils à l’API en mode Question (lecture + ask_user)', async () => {
    installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    const bodies = [];
    globalThis.fetch = async (url, options) => {
      bodies.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'Réponse sans outil' } }] }) };
    };
    try {
      const final = await runBrowserTask({
        task: 'Que voit-on sur cette page ?',
        apiKey: 'test',
        model: 'test',
        mode: 'question',
        emit() {},
        shouldStop: () => false,
      });
      assert.strictEqual(final, 'Réponse sans outil');
      assert.strictEqual(bodies.length, 1);
      assert.ok(Array.isArray(bodies[0].tools), 'outils fournis en mode Question');
      assert.ok(bodies[0].tools.some((t) => t.function?.name === 'ask_user'), 'ask_user fourni');
      assert.match(bodies[0].messages[0].content, /ask_user/, 'prompt Question utilisé');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Agent navigateur - ask_user', () => {
  it('pose la question via requestPermission et retourne la réponse', async () => {
    const requests = [];
    const ctx = createToolContext({
      requestPermission: async (request) => {
        requests.push(request);
        return { approved: true, answer: 'Bleu' };
      },
    });
    const result = await runTool('ask_user', { question: 'Quelle couleur ?', options: ['Rouge', 'Bleu'] }, ctx);
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].kind, 'question');
    assert.strictEqual(requests[0].question, 'Quelle couleur ?');
    assert.deepStrictEqual(requests[0].options, ['Rouge', 'Bleu']);
    assert.match(result.text, /Bleu/);
    assert.match(result.text, /Quelle couleur/);
  });

  it('ignore les options vides et borne la liste à 6 choix', async () => {
    const requests = [];
    const ctx = createToolContext({
      requestPermission: async (request) => { requests.push(request); return { approved: true, answer: 'x' }; },
    });
    await runTool('ask_user', { question: 'Q ?', options: ['a', '', '  ', 'b', 'c', 'd', 'e', 'f', 'g'] }, ctx);
    assert.deepStrictEqual(requests[0].options, ['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('refuse une question vide sans appeler requestPermission', async () => {
    let called = 0;
    const ctx = createToolContext({ requestPermission: async () => { called += 1; return { approved: true }; } });
    const result = await runTool('ask_user', { question: '   ' }, ctx);
    assert.strictEqual(called, 0);
    assert.match(result.text, /question/i);
  });

  it('sans gestionnaire de permission, rapporte la question dans le texte', async () => {
    const ctx = createToolContext();
    const result = await runTool('ask_user', { question: 'Quelle couleur ?' }, ctx);
    assert.match(result.text, /Quelle couleur/);
  });

  it('sans réponse de l’utilisateur, ne suppose pas et le signale', async () => {
    const ctx = createToolContext({ requestPermission: async () => ({ approved: false, reason: 'timeout' }) });
    const result = await runTool('ask_user', { question: 'Quelle couleur ?' }, ctx);
    assert.match(result.text, /n'a pas répondu/i);
  });

  it('déclare l’outil ask_user dans les outils API', async () => {
    const { TOOLS } = await import('../src/background/browser-agent.js');
    const tool = TOOLS.find((t) => t.function?.name === 'ask_user');
    assert.ok(tool, 'ask_user déclaré');
    assert.deepStrictEqual(tool.function.parameters.required, ['question']);
    assert.ok(tool.function.parameters.properties.options, 'options déclarées');
  });

  it('le prompt système invite à demander les choix utilisateur via ask_user', () => {
    assert.match(SYSTEM_PROMPT, /ask_user/);
  });
});

describe('Agent navigateur - groupe d’onglets par conversation', () => {
  function mockFetchTwoOpens() {
    let apiCall = 0;
    globalThis.fetch = async () => {
      apiCall += 1;
      const message = apiCall === 1
        ? { content: '', tool_calls: [
            { id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } },
            { id: 'c2', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://b.example/' }) } },
          ] }
        : { content: 'Terminé.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };
  }

  it('colore le groupe dès la première ouverture, onglet de départ inclus', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    mockFetchTwoOpens();
    try {
      await runBrowserTask({
        task: 'Compare A et B',
        apiKey: 'test',
        model: 'test',
        tabGroup: { key: 'conv-1', color: 'yellow', groupId: null },
        sourceTabId: 1,
        emit() {},
        shouldStop: () => false,
      });
      const groups = calls.tabGroups.filter((c) => c.method === 'group');
      assert.ok(groups.length >= 1, 'groupe créé');
      assert.deepStrictEqual(groups[0].tabIds, [101, 1], 'dès la première ouverture : onglet ouvert + onglet de départ');
      const last = groups[groups.length - 1];
      assert.deepStrictEqual(last.tabIds, [101, 102, 1], 'le second onglet rejoint le même groupe');
      const updates = calls.tabGroups.filter((c) => c.method === 'update');
      const update = updates[updates.length - 1];
      assert.strictEqual(update.color, 'yellow', 'couleur de la conversation');
      assert.strictEqual(update.title, 'Vibe : Compare A et B');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('colore les onglets pendant la tâche, avant la réponse finale', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    let apiCall = 0;
    let groupDuringTask = null;
    globalThis.fetch = async () => {
      apiCall += 1;
      if (apiCall === 2) {
        // Les outils du premier tour ont déjà tourné : le groupe doit déjà exister
        groupDuringTask = calls.tabGroups.find((c) => c.method === 'group') ?? null;
      }
      const message = apiCall === 1
        ? { content: '', tool_calls: [{ id: 'c1', function: { name: 'open_tab', arguments: JSON.stringify({ url: 'https://a.example/' }) } }] }
        : { content: 'Terminé.' };
      return { ok: true, json: async () => ({ choices: [{ message }] }) };
    };
    try {
      await runBrowserTask({
        task: 'Ouvre A',
        apiKey: 'test',
        model: 'test',
        tabGroup: { key: 'conv-2', color: 'orange', groupId: null },
        sourceTabId: 1,
        emit() {},
        shouldStop: () => false,
      });
      assert.ok(groupDuringTask, 'groupe créé pendant la tâche, avant la fin');
      assert.deepStrictEqual(groupDuringTask.tabIds, [101, 1], 'dès la première ouverture');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('réutilise le groupe de la conversation d’un tour à l’autre et rappelle onGroupId', async () => {
    const { calls } = installBrowserMock([{ id: 1, url: 'https://example.com/', active: true }]);
    const originalFetch = globalThis.fetch;
    const remembered = [];
    const runOnce = async (tabGroup) => {
      mockFetchTwoOpens();
      const before = calls.tabGroups.length;
      await runBrowserTask({
        task: 'Compare A et B',
        apiKey: 'test',
        model: 'test',
        tabGroup,
        sourceTabId: 1,
        onGroupId: (id) => remembered.push(id),
        emit() {},
        shouldStop: () => false,
      });
      return calls.tabGroups.slice(before);
    };
    try {
      const firstTurn = await runOnce({ key: 'conv-1', color: 'orange', groupId: null });
      assert.ok(remembered.length >= 1 && remembered.every((id) => id === 77), 'premier groupe créé (77) et mémorisé à chaque groupement');
      assert.ok(firstTurn.some((c) => c.method === 'group' && c.groupId === undefined), 'création au premier tour');

      const secondTurn = await runOnce({ key: 'conv-1', color: 'orange', groupId: 77 });
      const secondGroups = secondTurn.filter((c) => c.method === 'group');
      assert.ok(secondGroups.length >= 1, 'groupement au second tour');
      assert.ok(secondGroups.every((c) => c.groupId === 77), 'tous les appels réutilisent le groupe 77');
      assert.ok(remembered.every((id) => id === 77), 'onGroupId rappelle toujours 77');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
