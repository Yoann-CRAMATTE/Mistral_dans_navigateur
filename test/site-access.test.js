import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert';

import { installBrowserMock } from './helpers/browser-mock.js';

const {
  normalizeHostname,
  getDefaultSiteRule,
  evaluateSiteAccess,
  setSitePermission,
  listSitePermissions,
  removeSitePermission,
  getSiteAccessDecision,
} = await import('../src/shared/site-access.js');

afterEach(() => {
  delete globalThis.chrome;
});

describe('Accès aux sites - sites ordinaires par défaut', () => {
  it('autorise GitHub, Amazon, Bing et les sites inconnus ordinaires', () => {
    for (const url of [
      'https://github.com/Yoann-CRAMATTE/Mistral_dans_navigateur',
      'https://www.amazon.fr/s?k=televiseur',
      'https://www.bing.com/search?q=chapeau+melon',
      'https://fournisseur-pneus.example/compare',
    ]) {
      assert.strictEqual(getDefaultSiteRule(url).state, 'allow', url);
    }
  });

  it('demande une autorisation pour les catégories encore sensibles', () => {
    const decision = getDefaultSiteRule('https://www.bnpparibas.net/');
    assert.strictEqual(decision.state, 'ask');
    assert.strictEqual(decision.category, 'Banques');
    assert.ok(decision.pattern);
  });

  it('reste fail-closed pour une URL invalide ou non web', () => {
    assert.strictEqual(getDefaultSiteRule('not a url').state, 'blocked');
    assert.strictEqual(getDefaultSiteRule('ftp://example.com').state, 'blocked');
  });
});

describe('Accès aux sites - règles utilisateur et admin', () => {
  it('normalise le hostname sans autoriser les suffixes trompeurs', () => {
    assert.strictEqual(normalizeHostname('https://www.GitHub.com/admin'), 'github.com');
    assert.strictEqual(normalizeHostname('github.com'), 'github.com');
    assert.strictEqual(normalizeHostname('not a hostname'), null);
  });

  it('une autorisation utilisateur lève une demande par défaut', () => {
    const decision = evaluateSiteAccess('https://www.bnpparibas.net/', {
      rules: [{ hostname: 'bnpparibas.net', decision: 'allow', scope: 'always' }],
    });
    assert.strictEqual(decision.state, 'allow');
    assert.strictEqual(decision.source, 'user');
  });

  it('un blocage utilisateur s’applique à un site ordinaire', () => {
    const decision = evaluateSiteAccess('https://www.amazon.fr/', {
      rules: [{ hostname: 'amazon.fr', decision: 'block', scope: 'always' }],
    });
    assert.strictEqual(decision.state, 'blocked');
    assert.strictEqual(decision.source, 'user');
  });

  it('ne confond pas un hostname exact avec un suffixe', () => {
    const decision = evaluateSiteAccess('https://notgithub.com/', {
      rules: [{ hostname: 'github.com', decision: 'block', scope: 'always' }],
    });
    assert.strictEqual(decision.state, 'allow');
  });

  it('la règle admin reste prioritaire sur l’autorisation utilisateur', () => {
    const decision = evaluateSiteAccess('https://github.com/', {
      rules: [{ hostname: 'github.com', decision: 'allow', scope: 'always' }],
      adminPolicies: { blockedSites: ['github.com'], allowedSites: [] },
    });
    assert.strictEqual(decision.state, 'blocked');
    assert.strictEqual(decision.source, 'admin');
  });

  it('un contenu menaçant demande une nouvelle autorisation même si le site était autorisé', () => {
    const decision = evaluateSiteAccess('https://www.amazon.fr/', {
      rules: [{ hostname: 'amazon.fr', decision: 'allow', scope: 'always' }],
      threat: { reason: 'injection détectée' },
    });
    assert.strictEqual(decision.state, 'ask');
    assert.strictEqual(decision.source, 'content');
  });
});

describe('Accès aux sites - persistance une fois / toujours', () => {
  it('stocke une autorisation temporaire en session et une permanente en local', async () => {
    const { stores } = installBrowserMock([]);
    await setSitePermission('https://www.GitHub.com/', 'allow', 'once');
    await setSitePermission('amazon.fr', 'block', 'always');

    assert.ok(stores.session.siteSessionPermissions['github.com']);
    assert.ok(stores.local.sitePermissions['amazon.fr']);
    const rules = await listSitePermissions();
    assert.strictEqual(rules.find((rule) => rule.hostname === 'github.com').scope, 'once');
    assert.strictEqual(rules.find((rule) => rule.hostname === 'amazon.fr').scope, 'always');
  });

  it('une règle permanente remplace une règle temporaire et la suppression retire les deux', async () => {
    const { stores } = installBrowserMock([]);
    await setSitePermission('github.com', 'allow', 'once');
    await setSitePermission('github.com', 'allow', 'always');
    assert.strictEqual(stores.session.siteSessionPermissions['github.com'], undefined);

    await setSitePermission('github.com', 'allow', 'once');
    await removeSitePermission('github.com');
    assert.deepStrictEqual(await listSitePermissions(), []);
  });

  it('la décision async combine stockage et règles par défaut', async () => {
    installBrowserMock([]);
    await setSitePermission('bnpparibas.net', 'allow', 'always');
    const decision = await getSiteAccessDecision('https://www.bnpparibas.net/');
    assert.strictEqual(decision.state, 'allow');
    assert.strictEqual(decision.source, 'user');
  });

  it('refuse un hostname ou une décision invalide', async () => {
    installBrowserMock([]);
    await assert.rejects(() => setSitePermission('not a hostname', 'allow'), /hostname/i);
    await assert.rejects(() => setSitePermission('github.com', 'invalid'), /décision/i);
  });
});
