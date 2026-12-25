import assert from 'node:assert';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';

// Le serveur MCP local est un script autonome (stdio) : on vérifie sa déclaration
// d'outils par lecture de source, sans l'exécuter.
const source = readFileSync(new URL('../native-host/browser-mcp.mjs', import.meta.url), 'utf8');

describe('Serveur MCP local - outil ask_user', () => {
  it('déclare ask_user dans la liste blanche des outils', () => {
    assert.match(source, /name: 'ask_user'/, 'ask_user déclaré dans TOOLS');
    assert.match(source, /question/, 'paramètre question présent');
  });

  it('accorde un délai long aux questions (carte utilisateur)', () => {
    assert.ok(source.includes('300000'), 'délai de 5 minutes présent pour les questions');
  });
});
