import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

describe('Build store (clé API seule)', () => {
  it('le drapeau STORE_BUILD est false par défaut dans le dépôt', async () => {
    const { STORE_BUILD } = await import('../src/shared/build-flag.js');
    assert.strictEqual(STORE_BUILD, false);
  });

  it('le service worker force le moteur api quand STORE_BUILD est actif', () => {
    const sw = readFileSync(new URL('../src/background/service-worker.js', import.meta.url), 'utf8');
    assert.match(sw, /import \{ STORE_BUILD \} from '\.\.\/shared\/build-flag\.js';/);
    assert.match(sw, /const engine = STORE_BUILD \? 'api' : storedEngine;/);
  });

  it('le script de paquet store active le drapeau et retire nativeMessaging', () => {
    const script = readFileSync(new URL('../scripts/package-store.mjs', import.meta.url), 'utf8');
    assert.match(script, /STORE_BUILD = true/);
    assert.match(script, /p !== 'nativeMessaging'/);
    assert.match(script, /value="local"/);
  });

  it('le manifeste du dépôt garde nativeMessaging (moteur local dev)', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    assert.ok(manifest.permissions.includes('nativeMessaging'));
  });
});
