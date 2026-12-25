/**
 * Contexte de page automatique : la fenêtre active est jointe à chaque message,
 * dans les deux modes. Ce module formate ce contexte en bloc texte pour les
 * deux moteurs (API et local). Le modèle l'utilise quand c'est pertinent et
 * l'ignore sinon (questions portant sur l'application elle-même).
 */

/**
 * Formate le contexte de page en bloc texte.
 * Retourne une chaîne vide si le contexte n'a rien d'exploitable
 * (pas de texte ni de sélection) — dans ce cas l'envoi se fait sans bloc.
 */
export function formatPageContext(context) {
  if (!context || typeof context !== 'object') return '';
  const text = String(context.text || '').trim();
  const selection = String(context.selection || '').trim();
  if (!text && !selection) return '';

  const title = String(context.title || '').trim() || 'Page active';
  const url = String(context.url || '').trim();
  const lines = [`--- Page active : ${title}${url ? ` (${url})` : ''} ---`];
  if (text) lines.push(text);
  if (selection) lines.push(`[Sélection de l'utilisateur : « ${selection} »]`);
  return lines.join('\n');
}
