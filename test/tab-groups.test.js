import { describe, it } from 'node:test';
import assert from 'node:assert';

const { TAB_GROUP_COLORS, pickColor, groupTitle, ensureAssignment } = await import('../src/shared/tab-groups.js');

describe('Groupes d’onglets par conversation', () => {
  it('la palette commence par orange, jaune, rouge', () => {
    assert.deepStrictEqual(TAB_GROUP_COLORS.slice(0, 3), ['orange', 'yellow', 'red']);
  });

  it('pickColor prend la première couleur libre puis tourne', () => {
    assert.strictEqual(pickColor([]), 'orange');
    assert.strictEqual(pickColor(['orange']), 'yellow');
    assert.strictEqual(pickColor(['orange', 'yellow']), 'red');
    const all = [...TAB_GROUP_COLORS];
    assert.strictEqual(pickColor(all), TAB_GROUP_COLORS[all.length % TAB_GROUP_COLORS.length]);
  });

  it('groupTitle tronque le sujet à 40 caractères et plie les espaces', () => {
    assert.strictEqual(groupTitle('Compare   A et\nB'), 'Vibe : Compare A et B');
    assert.strictEqual(groupTitle(''), 'Vibe');
    assert.strictEqual(groupTitle('x'.repeat(80)).length, 'Vibe : '.length + 40);
  });

  it('ensureAssignment crée une affectation avec la prochaine couleur libre', () => {
    const first = ensureAssignment({}, 'conv-1');
    assert.strictEqual(first.created, true);
    assert.strictEqual(first.assignment.color, 'orange');
    assert.strictEqual(first.assignment.groupId, null);

    const second = ensureAssignment(first.map, 'conv-2');
    assert.strictEqual(second.created, true);
    assert.strictEqual(second.assignment.color, 'yellow');

    const again = ensureAssignment(second.map, 'conv-1');
    assert.strictEqual(again.created, false);
    assert.strictEqual(again.assignment.color, 'orange', 'même couleur retrouvée');
    assert.deepStrictEqual(Object.keys(again.map).sort(), ['conv-1', 'conv-2']);
  });

  it('ensureAssignment conserve le groupId mémorisé', () => {
    const map = { 'conv-1': { color: 'orange', groupId: 77 } };
    const result = ensureAssignment(map, 'conv-1');
    assert.strictEqual(result.created, false);
    assert.strictEqual(result.assignment.groupId, 77);
  });
});
