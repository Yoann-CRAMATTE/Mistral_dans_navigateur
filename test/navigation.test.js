import { describe, it } from 'node:test';
import assert from 'node:assert';

const { parseHttpUrl, buildSearchUrl } = await import('../src/shared/navigation.js');

describe('Navigation - URL HTTP et recherche web', () => {
  it('accepte une URL HTTP(S) et expose son hostname', () => {
    assert.deepStrictEqual(parseHttpUrl('https://www.amazon.fr/s?k=tv'), {
      url: 'https://www.amazon.fr/s?k=tv',
      hostname: 'www.amazon.fr',
    });
  });

  it('refuse les URL invalides et les schémas non web', () => {
    assert.strictEqual(parseHttpUrl('not a url'), null);
    assert.strictEqual(parseHttpUrl('ftp://example.com/file'), null);
    assert.strictEqual(parseHttpUrl('javascript:alert(1)'), null);
    assert.strictEqual(parseHttpUrl(''), null);
  });

  it('construit une recherche Bing avec encodage literal', () => {
    assert.strictEqual(
      buildSearchUrl('chapeau melon', 'bing'),
      'https://www.bing.com/search?q=chapeau+melon'
    );
    assert.strictEqual(
      buildSearchUrl('TV LED 57 cm & accessoires', 'bing'),
      'https://www.bing.com/search?q=TV+LED+57+cm+%26+accessoires'
    );
  });

  it('prend aussi en charge Google et DuckDuckGo', () => {
    assert.strictEqual(buildSearchUrl('pneu 205 55 R16', 'google'), 'https://www.google.com/search?q=pneu+205+55+R16');
    assert.strictEqual(buildSearchUrl('pneu 205 55 R16', 'duckduckgo'), 'https://duckduckgo.com/?q=pneu+205+55+R16');
  });

  it('refuse une recherche vide ou un moteur inconnu', () => {
    assert.throws(() => buildSearchUrl('', 'bing'), /recherche/i);
    assert.throws(() => buildSearchUrl('test', 'unknown'), /moteur/i);
  });
});
