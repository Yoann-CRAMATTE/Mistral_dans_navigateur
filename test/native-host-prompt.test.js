import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

// Le serveur MCP et l'hôte natif sont des processus : on vérifie leur source
// (descriptions d'outils et contexte injecté à la session Vibe locale).

const MCP = readFileSync(new URL('../native-host/browser-mcp.mjs', import.meta.url), 'utf8');
const HOST = readFileSync(new URL('../native-host/vibe-host.mjs', import.meta.url), 'utf8');

describe('Moteur local - outils MCP avec boucle de contrôle', () => {
  it('expose search_web pour trouver de vraies URLs au lieu de les deviner', () => {
    assert.match(MCP, /name: 'search_web'/, 'outil search_web déclaré');
    assert.match(MCP, /search_web[\s\S]{0,400}deviner/i, 'description qui interdit de deviner les URLs');
  });

  it('documente la vérification de page dans les descriptions d’outils', () => {
    assert.match(MCP, /get_page_text[\s\S]{0,500}PAGE EN ERREUR/i, 'get_page_text mentionne le signal d’erreur');
    assert.match(MCP, /open_tab[\s\S]{0,600}vérifie/i, 'open_tab impose de vérifier que la page a chargé');
  });
});

describe('Moteur local - contexte injecté à la session Vibe', () => {
  it('impose la boucle de contrôle dans le CONTEXT de l’hôte natif', () => {
    assert.match(HOST, /Boucle de contrôle/i);
    assert.match(HOST, /N'invente jamais/i);
    assert.match(HOST, /search_web/, 'le contexte liste search_web parmi les outils');
    assert.match(HOST, /page active/i, 'lire la page active d’abord');
    assert.match(HOST, /réellement satisfaite/i, 'vérifier la demande avant la réponse finale');
  });
});
