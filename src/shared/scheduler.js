/**
 * Vibe Browser - Tâches planifiées (F12, S14, NF7)
 * Logique pure, testable sous Node : le service worker y branche chrome.alarms.
 *
 * Contraintes documentées :
 *   - exécution uniquement lorsque le navigateur est ouvert (limite MV3, NF7) ;
 *   - seuls des workflows APPROUVÉS peuvent être planifiés (S14) ;
 *   - les workflows à haut risque (achat, paiement, suppression, envoi) ne
 *     peuvent pas être planifiés : personne ne peut confirmer à l'exécution (S7) ;
 *   - journal local borné à 100 entrées (NF7).
 */

// Intervalles en minutes (chrome.alarms periodInMinutes)
export const INTERVALS = {
  daily: 1440,    // 24 h
  weekly: 10080,  // 7 j
  monthly: 43200, // 30 j
};

export const JOURNAL_MAX = 100;

/**
 * Convertit un intervalle en minutes.
 * @param {string} interval - 'daily' | 'weekly' | 'monthly'
 * @returns {number|null}
 */
export function intervalToMinutes(interval) {
  return INTERVALS[interval] || null;
}

/**
 * Crée une planification. Lève une erreur si l(intervalle ou le workflow est invalide.
 * @param {{id?: string, workflowId: string, interval: string, now?: number}} options
 */
export function createSchedule({ id, workflowId, interval, now = Date.now() }) {
  const minutes = intervalToMinutes(interval);
  if (!minutes) throw new Error(`Intervalle invalide : ${interval}`);
  if (!workflowId) throw new Error('Workflow requis');
  return {
    id: id || `sch-${now}`,
    workflowId,
    interval,
    periodInMinutes: minutes,
    enabled: true,
    createdAt: now,
    lastRun: null,
    nextRun: now + minutes * 60000,
  };
}

/** Nom de l'alarme chrome.alarms associée à une planification. */
export function alarmName(scheduleId) {
  return `wf-schedule-${scheduleId}`;
}

/** Extrait l'id de planification d'un nom d'alarme (null si sans rapport). */
export function scheduleIdFromAlarm(name) {
  if (typeof name !== 'string' || !name.startsWith('wf-schedule-')) return null;
  return name.slice('wf-schedule-'.length);
}

/**
 * Crée une entrée de journal.
 * @param {string} scheduleId
 * @param {string} workflowId
 * @param {'success'|'error'} status
 * @param {string|null} error
 * @param {number} now
 */
export function journalEntry(scheduleId, workflowId, status, error = null, now = Date.now()) {
  return { scheduleId, workflowId, timestamp: now, status, error };
}

/**
 * Ajoute une entrée en tête de journal, borné à JOURNAL_MAX (NF7).
 * Le journal est trié du plus récent au plus ancien.
 */
export function addJournalEntry(entries, entry, max = JOURNAL_MAX) {
  return [entry, ...(entries || [])].slice(0, max);
}
