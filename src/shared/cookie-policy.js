// Politique de consentement : refuser, limiter à l’essentiel, sinon demander.

const LABEL_PATTERNS = [
  ['reject', /tout refuser|refuser tout|refuser les cookies|refuse all|reject all|decline all|refuse cookies|continuer sans accepter|continue without accepting|^refuser$|^refuse$|^decline$/i],
  ['essential', /essentiel|essential|strictly necessary|nécessaire|necessary only/i],
  ['settings', /paramètres|personnaliser|gérer (les|mes) choix|manage preferences|cookie settings|preferences/i],
  ['save', /enregistrer|save (my )?(choices|preferences)|confirm choices|valider (mes )?choix/i],
  ['accept-all', /tout accepter|accepter tout|accept all|allow all|agree all|accepter et fermer|^accepter$|^accept$/i],
];

const OPTIONAL_TOGGLE_PATTERN = /marketing|publicit|advert|analytics|mesure d.audience|statistic|personnalis|tracking|réseaux sociaux|social media/i;
const ESSENTIAL_TOGGLE_PATTERN = /essentiel|nécessaire|necessary|required|always active/i;

export function classifyConsentLabel(value) {
  const label = String(value || '').trim();
  if (!label) return 'ignore';
  for (const [classification, pattern] of LABEL_PATTERNS) {
    if (pattern.test(label)) return classification;
  }
  return 'ignore';
}

function classifiedLabels(labels) {
  return (Array.isArray(labels) ? labels : [])
    .filter((label) => typeof label === 'string' && label.trim())
    .map((label) => ({ label: label.trim(), classification: classifyConsentLabel(label) }));
}

function askForAcceptAll(candidate) {
  return {
    kind: 'ask',
    action: 'ask',
    label: candidate?.label || '',
    reason: 'Le site ne propose pas de refus ou de choix essentiel clair : ton arbitrage est requis avant toute acceptation.',
  };
}

export function chooseConsentAction(labels) {
  const candidates = classifiedLabels(labels);
  for (const action of ['reject', 'essential']) {
    const candidate = candidates.find((entry) => entry.classification === action);
    if (candidate) return { kind: 'click', action, label: candidate.label };
  }
  const settings = candidates.find((entry) => entry.classification === 'settings');
  if (settings) return { kind: 'settings', action: 'settings', label: settings.label };
  const acceptAll = candidates.find((entry) => entry.classification === 'accept-all');
  if (acceptAll) return askForAcceptAll(acceptAll);
  return { kind: 'none', action: 'none', label: '' };
}

export function chooseConsentSaveAction(labels) {
  const candidates = classifiedLabels(labels);
  const save = candidates.find((entry) => entry.classification === 'save');
  if (save) return { kind: 'click', action: 'save', label: save.label };
  const acceptAll = candidates.find((entry) => entry.classification === 'accept-all');
  if (acceptAll) return askForAcceptAll(acceptAll);
  return { kind: 'none', action: 'none', label: '' };
}

export function getCookieToggleDecision({ label = '', checked = false } = {}) {
  const normalized = String(label);
  if (!checked || ESSENTIAL_TOGGLE_PATTERN.test(normalized)) return 'keep';
  return OPTIONAL_TOGGLE_PATTERN.test(normalized) ? 'disable' : 'keep';
}
