import assert from 'node:assert';
import { describe, it } from 'node:test';

import { formatPageContext } from '../src/shared/page-context.js';

describe('formatPageContext', () => {
  it('formate titre, url, texte et sélection', () => {
    const block = formatPageContext({
      title: 'Ma page',
      url: 'https://ex.fr/article',
      text: 'Contenu de la page',
      selection: 'un passage choisi',
    });
    assert.match(block, /--- Page active : Ma page \(https:\/\/ex\.fr\/article\) ---/);
    assert.match(block, /Contenu de la page/);
    assert.match(block, /Sélection de l'utilisateur : « un passage choisi »/);
  });

  it('omet la sélection quand elle est vide', () => {
    const block = formatPageContext({ title: 'P', url: 'u', text: 'T', selection: '' });
    assert.doesNotMatch(block, /Sélection/);
  });

  it("retourne une chaîne vide sans contenu exploitable", () => {
    assert.strictEqual(formatPageContext(null), '');
    assert.strictEqual(formatPageContext(undefined), '');
    assert.strictEqual(formatPageContext({}), '');
    assert.strictEqual(formatPageContext({ title: 'Seul un titre' }), '');
    assert.strictEqual(formatPageContext({ text: '  ' }), '');
  });

  it('tolère un titre ou une url absents', () => {
    const block = formatPageContext({ text: 'Juste du texte' });
    assert.match(block, /--- Page active/);
    assert.match(block, /Juste du texte/);
  });
});
