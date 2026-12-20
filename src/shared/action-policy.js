/**
 * Politique d’autorisation des actions (S7 révisée).
 *
 * La navigation, la lecture et la recherche sont ordinaires. L’ajout au panier
 * est autorisé lorsqu’il est demandé. Les actions engageantes — dont la
 * commande finale — exigent une approbation séparée au moment de l’action,
 * même si la demande initiale les mentionnait déjà.
 */

const CHECKOUT_PATTERN = /(checkout|passer\s+(à\s+)?la\s+caisse|valider\s+(ma\s+|la\s+)?commande|confirmer\s+(ma\s+|la\s+)?commande|finaliser\s+(ma\s+|la\s+)?commande|commander|paye|paie|payer|paiement|place\s+order|buy\s+now|purchase\s+now|confirm\s+order|complete\s+purchase|acheter|acheter\s+maintenant)/i;
const CART_PATTERN = /(ajouter\s+(au|à)\s+panier|add\s+to\s+(cart|basket))/i;
const TASK_CART_PATTERN = /(panier|cart|basket)/i;
const TASK_CHECKOUT_IMPERATIVE = /(?:^|[.!?]\s*|\b(?:et|puis|alors)\s+)commande\b/i;
const ENGAGING_PATTERN = /(supprim\w*|delete\w*|remove\w*|efface\w*|erase\w*|envoi\w*|envoy\w*|send\w*|transfer\w*|virement|subscribe|abonn\w*|désabonn\w*)/i;
const SENSITIVE_PATTERN = /(password|passwd|pwd|credit\s*card|carte\s+bancaire|card-number|cardnumber|cvv|cvc|security\s+code|secret|token)/i;
const AMBIGUOUS_CLICK_PATTERN = /^\s*(ok|oui|yes|continuer|continue|suivant|next|valider|confirmer|confirm|proceed)\s*[.!]?\s*$/i;

export function classifyTaskIntent(task) {
  const text = String(task || '');
  if (CHECKOUT_PATTERN.test(text) || TASK_CHECKOUT_IMPERATIVE.test(text) || (TASK_CART_PATTERN.test(text) && /\bcommande\b/i.test(text))) return 'checkout';
  if (TASK_CART_PATTERN.test(text)) return 'cart';
  return 'general';
}

function actionText(tool, args) {
  if (tool === 'click_element') return String(args.query || '');
  if (tool === 'type_text' || tool === 'fill') {
    return `${args.selector || ''} ${args.text ?? args.value ?? ''}`;
  }
  if (tool === 'click') return String(args.label || args.query || args.selector || '');
  if (tool === 'press_key') return String(args.key || '');
  // Ouvrir une page ou effectuer une recherche reste une navigation, même si
  // l’URL contient le mot « commande » ou « checkout ».
  return '';
}

export function classifyActionTarget(tool, args = {}) {
  // Les nouveaux workflows conservent le risque constaté au moment de
  // l'enregistrement (utile pour Enter ou un clic sans libellé). Une valeur
  // « low » déclarée ne peut jamais abaisser le risque détecté ci-dessous.
  if (['checkout', 'engaging', 'sensitive'].includes(args.risk)) return args.risk;
  const text = actionText(tool, args);
  if (SENSITIVE_PATTERN.test(text)) return 'sensitive';
  if (CHECKOUT_PATTERN.test(text)) return 'checkout';
  if (CART_PATTERN.test(text)) return 'cart';
  if (ENGAGING_PATTERN.test(text)) return 'engaging';
  return 'low';
}

function approval(risk, reason, summary) {
  return { allowed: false, requiresApproval: true, risk, reason, summary };
}

export function evaluateActionPolicy(tool, args = {}, task = '', { approved = false } = {}) {
  const targetRisk = classifyActionTarget(tool, args);
  const taskIntent = classifyTaskIntent(task);
  const summary = actionText(tool, args).slice(0, 160) || tool;

  if (targetRisk === 'sensitive') {
    return {
      allowed: false,
      requiresApproval: false,
      risk: 'sensitive',
      reason: 'Les mots de passe, cartes bancaires et données sensibles ne sont jamais saisis automatiquement.',
      summary,
    };
  }

  if (targetRisk === 'checkout') {
    return approved
      ? { allowed: true, requiresApproval: false, risk: targetRisk, reason: '', summary }
      : approval(targetRisk, 'Cette action finalise une commande ou un paiement : une confirmation séparée est requise au moment de l’action.', summary);
  }

  if (targetRisk === 'engaging') {
    return approved
      ? { allowed: true, requiresApproval: false, risk: targetRisk, reason: '', summary }
      : approval(targetRisk, 'Cette action est engageante ou irréversible : une confirmation séparée est requise.', summary);
  }

  if (targetRisk === 'cart' && taskIntent === 'general' && !approved) {
    return approval('cart', 'Cette action ajoute un article au panier alors que ta demande ne le mentionnait pas.', summary);
  }

  // Un clic par coordonnées, une touche ou un libellé ambigu (« OK »,
  // « Continuer ») n’identifie pas assez la cible pendant une commande.
  const ambiguousClick = tool === 'click_element' && AMBIGUOUS_CLICK_PATTERN.test(actionText(tool, args));
  if ((tool === 'click' || tool === 'press_key' || ambiguousClick) && taskIntent === 'checkout' && !approved) {
    return approval('checkout', 'Cette action à cible ambiguë intervient pendant une commande : confirmation séparée requise.', summary);
  }

  return { allowed: true, requiresApproval: false, risk: targetRisk, reason: '', summary };
}

/** Compatibilité workflows/planification : le panier seul n’est pas à haut risque. */
export function isHighRiskAction(action = {}) {
  const tool = action.tool || action.type;
  const args = action.args || action;
  const risk = classifyActionTarget(tool, args);
  return risk === 'checkout' || risk === 'engaging' || risk === 'sensitive';
}
