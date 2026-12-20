/**
 * Vibe Browser - Multi-onglets (F10)
 * Logique pure, testable sous Node : le browser-agent y branche chrome.tabs.
 *
 * Une même tâche agent peut lire et agir sur plusieurs onglets, dans la limite
 * de MAX_TABS onglets distincts. Chaque onglet reste soumis à la détection des
 * sites sensibles (F4/F5) et aux stratégies admin (F13), indépendamment des autres.
 */

export const MAX_TABS = 5;

/**
 * Un onglet peut-il rejoint l'ensemble des onglets de la tâche ?
 * @param {Set<number>} tabIds - onglets déjà impliqués dans la tâche
 * @param {number} tabId - onglet cible
 * @returns {{allowed: boolean, reason?: string}}
 */
export function canAddTab(tabIds, tabId) {
  if (tabIds.has(tabId)) return { allowed: true };
  if (tabIds.size >= MAX_TABS) {
    return { allowed: false, reason: `Limite de ${MAX_TABS} onglets par tâche atteinte (F10)` };
  }
  return { allowed: true };
}
