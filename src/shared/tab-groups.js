/** Groupes d'onglets colorés par conversation : logique pure, testable sous Node. */

// Ordre des couleurs attribuées aux discussions successives.
export const TAB_GROUP_COLORS = ['orange', 'yellow', 'red', 'green', 'blue', 'pink', 'purple', 'cyan', 'grey'];

/** Première couleur de la palette non encore utilisée (tourne si tout est pris). */
export function pickColor(usedColors = []) {
  const used = new Set(usedColors);
  const free = TAB_GROUP_COLORS.find((color) => !used.has(color));
  return free ?? TAB_GROUP_COLORS[usedColors.length % TAB_GROUP_COLORS.length];
}

/** Titre du groupe : « Vibe : <sujet tronqué à 40 caractères> ». */
export function groupTitle(task) {
  const label = String(task || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return label ? `Vibe : ${label}` : 'Vibe';
}

/**
 * Affectation conversation -> { color, groupId } dans une map persistée.
 * Crée l'affectation avec la prochaine couleur libre si absente, sans muter la map d'entrée.
 */
export function ensureAssignment(map, key) {
  const safeMap = map && typeof map === 'object' ? map : {};
  const existing = safeMap[key];
  if (existing && existing.color) return { map: safeMap, assignment: existing, created: false };
  const color = pickColor(Object.values(safeMap).map((entry) => entry?.color).filter(Boolean));
  const assignment = { color, groupId: null };
  return { map: { ...safeMap, [key]: assignment }, assignment, created: true };
}
