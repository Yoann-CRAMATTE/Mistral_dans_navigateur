/**
 * Tests unitaires pour les workflows (F11) et l'approbation (S7 révisée, S14)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

const {
  hashContent,
  workflowFingerprint,
  validateWorkflowSteps,
  createWorkflow,
  isWorkflowApproved,
  approveWorkflow,
  updateWorkflowSteps,
  validateWorkflowRun,
  matchWorkflowShortcut,
  WORKFLOW_KEYS,
} = await import('../src/shared/workflows.js');

const validSteps = () => [
  { type: 'navigate', url: 'https://example.com' },
  { type: 'click', selector: 'text=Se connecter' },
  { type: 'fill', selector: '@focus', value: 'Bonjour' },
  { type: 'scroll', value: 500 },
  { type: 'press_key', key: 'Enter' },
];

describe('Workflows - empreinte et validation (S6)', () => {
  it('empreinte déterministe et sensible aux modifications', () => {
    const steps = validSteps();
    assert.strictEqual(workflowFingerprint(steps), workflowFingerprint(validSteps()));
    const modified = [...steps, { type: 'scroll', value: 'top' }];
    assert.notStrictEqual(workflowFingerprint(steps), workflowFingerprint(modified));
    assert.strictEqual(hashContent('abc'), hashContent('abc'));
    assert.notStrictEqual(hashContent('abc'), hashContent('abd'));
  });

  it('accepte un workflow valide avec les formes étendues', () => {
    assert.deepStrictEqual(validateWorkflowSteps(validSteps()), { valid: true, reason: '' });
    assert.strictEqual(validateWorkflowSteps([{ type: 'press_key', key: 'Enter', risk: 'checkout' }]).valid, true);
  });

  it('rejette les workflows invalides', () => {
    assert.strictEqual(validateWorkflowSteps([]).valid, false);
    assert.strictEqual(validateWorkflowSteps(null).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'unknown' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'navigate', url: 'ftp://x' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'navigate', url: 'javascript:alert(1)' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'click' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'fill' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'press_key', key: 'F12' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'press_key', key: 'Enter', risk: 'inconnu' }]).valid, false);
    assert.strictEqual(validateWorkflowSteps([{ type: 'click', selector: 'x'.repeat(501) }]).valid, false);
    assert.strictEqual(validateWorkflowSteps(Array.from({ length: 51 }, () => ({ type: 'scroll', value: 1 }))).valid, false);
  });

  it('les touches rejouables sont celles du browser-agent', () => {
    assert.deepStrictEqual(WORKFLOW_KEYS, ['Enter', 'Tab', 'Escape', 'Backspace', 'ArrowDown', 'ArrowUp']);
  });
});

describe('Workflows - approbation (S7 révisée)', () => {
  it('un workflow créé est non approuvé', () => {
    const wf = createWorkflow({ name: 'Test', steps: validSteps(), now: 1000 });
    assert.strictEqual(wf.approvedFingerprint, null);
    assert.strictEqual(isWorkflowApproved(wf), false);
    assert.strictEqual(wf.version, 1);
    assert.strictEqual(wf.id, 'wf-1000');
  });

  it('approuver puis exécuter est autorisé', () => {
    const wf = approveWorkflow(createWorkflow({ name: 'Test', steps: validSteps() }));
    assert.strictEqual(isWorkflowApproved(wf), true);
    assert.deepStrictEqual(validateWorkflowRun(wf), { allowed: true, reason: '' });
  });

  it('toute modification invalide l\'approbation et incrémente la version', () => {
    let wf = approveWorkflow(createWorkflow({ name: 'Test', steps: validSteps() }));
    wf = updateWorkflowSteps(wf, [{ type: 'scroll', value: 'bottom' }]);
    assert.strictEqual(wf.version, 2);
    assert.strictEqual(isWorkflowApproved(wf), false);
    assert.strictEqual(validateWorkflowRun(wf).allowed, false);
    assert.match(validateWorkflowRun(wf).reason, /non approuvé/);
  });

  it('workflow introuvable : exécution refusée', () => {
    assert.strictEqual(validateWorkflowRun(null).allowed, false);
  });

  it('lecture seule : les steps de modification sont interdits', () => {
    const wf = approveWorkflow(createWorkflow({ name: 'Lecture', steps: validSteps(), readOnly: true }));
    const r = validateWorkflowRun(wf);
    assert.strictEqual(r.allowed, false);
    assert.match(r.reason, /lecture seule/);
    const soft = approveWorkflow(createWorkflow({ name: 'Lecture', steps: [{ type: 'scroll', value: 100 }], readOnly: true }));
    assert.strictEqual(validateWorkflowRun(soft).allowed, true);
  });

  it('verrou admin : exécution automatique interdite (F13)', () => {
    const wf = approveWorkflow(createWorkflow({ name: 'Test', steps: validSteps() }));
    const r = validateWorkflowRun(wf, { adminLockAuto: true });
    assert.strictEqual(r.allowed, false);
    assert.match(r.reason, /administrateur/);
  });

  it('createWorkflow refuse des steps invalides', () => {
    assert.throws(() => createWorkflow({ name: 'Bad', steps: [{ type: 'nope' }] }));
  });
});

describe('Workflows - raccourcis /nom (F11)', () => {
  const workflows = [
    { name: 'Rapport hebdo', steps: [] },
    { name: 'Menage', steps: [] },
  ];

  it('retrouve un workflow par nom, insensible à la casse', () => {
    assert.strictEqual(matchWorkflowShortcut('/rapport hebdo', workflows).name, 'Rapport hebdo');
    assert.strictEqual(matchWorkflowShortcut('/MENAGE', workflows).name, 'Menage');
  });

  it('ignore les messages sans slash ou les noms inconnus', () => {
    assert.strictEqual(matchWorkflowShortcut('bonjour', workflows), null);
    assert.strictEqual(matchWorkflowShortcut('/', workflows), null);
    assert.strictEqual(matchWorkflowShortcut('/inconnu', workflows), null);
    assert.strictEqual(matchWorkflowShortcut(null, workflows), null);
  });
});
