/**
 * Tests unitaires pour les tâches planifiées (F12, S14, NF7)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

const {
  INTERVALS,
  JOURNAL_MAX,
  intervalToMinutes,
  createSchedule,
  alarmName,
  scheduleIdFromAlarm,
  journalEntry,
  addJournalEntry,
} = await import('../src/shared/scheduler.js');

describe('F12 - intervalles et création', () => {
  it('convertit les intervalles en minutes', () => {
    assert.strictEqual(intervalToMinutes('daily'), 1440);
    assert.strictEqual(intervalToMinutes('weekly'), 10080);
    assert.strictEqual(intervalToMinutes('monthly'), 43200);
    assert.strictEqual(intervalToMinutes('hourly'), null);
    assert.strictEqual(intervalToMinutes(''), null);
  });

  it('crée une planification valide', () => {
    const s = createSchedule({ workflowId: 'wf-1', interval: 'daily', now: 1000 });
    assert.strictEqual(s.id, 'sch-1000');
    assert.strictEqual(s.workflowId, 'wf-1');
    assert.strictEqual(s.periodInMinutes, 1440);
    assert.strictEqual(s.enabled, true);
    assert.strictEqual(s.nextRun, 1000 + 1440 * 60000);
    assert.strictEqual(s.lastRun, null);
  });

  it('refuse un intervalle invalide ou un workflow manquant', () => {
    assert.throws(() => createSchedule({ workflowId: 'wf-1', interval: 'yearly' }));
    assert.throws(() => createSchedule({ workflowId: '', interval: 'daily' }));
  });

  it('les intervalles couvrent bien quotidien/hebdo/mensuel (CDC)', () => {
    assert.deepStrictEqual(Object.keys(INTERVALS).sort(), ['daily', 'monthly', 'weekly']);
  });
});

describe('F12 - alarmes chrome.alarms', () => {
  it('nomme et résout les alarmes', () => {
    assert.strictEqual(alarmName('sch-1'), 'wf-schedule-sch-1');
    assert.strictEqual(scheduleIdFromAlarm('wf-schedule-sch-1'), 'sch-1');
    assert.strictEqual(scheduleIdFromAlarm('autre-alarme'), null);
    assert.strictEqual(scheduleIdFromAlarm(null), null);
  });
});

describe('F12 - journal borné (NF7)', () => {
  it('crée une entrée datée', () => {
    const e = journalEntry('sch-1', 'wf-1', 'error', 'Site sensible', 1234);
    assert.deepStrictEqual(e, { scheduleId: 'sch-1', workflowId: 'wf-1', timestamp: 1234, status: 'error', error: 'Site sensible' });
  });

  it('ajoute en tête et borne à 100 entrées', () => {
    let journal = [];
    for (let i = 0; i < 120; i++) {
      journal = addJournalEntry(journal, journalEntry('sch-1', 'wf-1', 'success', null, i));
    }
    assert.strictEqual(journal.length, JOURNAL_MAX);
    assert.strictEqual(journal.length, 100);
    // Plus récent en tête
    assert.strictEqual(journal[0].timestamp, 119);
    assert.strictEqual(journal[journal.length - 1].timestamp, 20);
  });
});
