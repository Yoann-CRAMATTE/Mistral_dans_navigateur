// Politique de consentement : refuser, limiter à l’essentiel, sinon demander.

const LABEL_PATTERNS = [
  ['reject', /tout refuser|refuser tout|refuser les cookies|refuse all|reject all|decline all|refuse cookies|continuer sans accepter|continue without accepting|^refuser$|^refuse$|^decline$/i],
  ['essential', /essentiel|essential|strictly necessary|nécessaire|necessary only/i],
  ['accept-all', /tout accepter|accepter tout|accept all|allow all|agree all|accepter et fermer|^accepter$|^accept$/i],
  ['settings', /paramètres|personnaliser|gérer (les|mes) choix|manage preferences|cookie settings|preferences/i],
  ['save', /enregistrer|save (my )?(choices|preferences)|confirm choices|valider (mes )?choix|^valider$|^validate$|^appliquer$|^apply$|^ok$/i],
  ['close', /^(fermer|close|fermer la fenêtre|close dialog|j['’]ai compris|got it|understood)$/i],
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

export function chooseConsentFinalizationAction(labels) {
  const candidates = classifiedLabels(labels);
  const candidate = candidates.find((entry) => entry.classification === 'save')
    || candidates.find((entry) => entry.classification === 'close');
  return candidate
    ? { kind: 'click', action: candidate.classification, label: candidate.label }
    : { kind: 'none', action: 'none', label: '' };
}

export function getCookieToggleDecision({ label = '', checked = false } = {}) {
  const normalized = String(label);
  if (!checked || ESSENTIAL_TOGGLE_PATTERN.test(normalized)) return 'keep';
  return OPTIONAL_TOGGLE_PATTERN.test(normalized) ? 'disable' : 'keep';
}

const POPUP_SAFE_PATTERN = /^(fermer|close|fermer la fenetre|close dialog|non merci|no thanks|no thank you|plus tard|maybe later|not now|refuser|refuse|refuser tout|tout refuser|reject all|refuse all|decline|bloquer|block|continuer sans accepter|continue without accepting)$/i;
const POPUP_ASK_PATTERN = /tout accepter|accepter tout|accept all|allow all|agree all|accepter|accept|autoriser|allow|s'abonner|abonner|subscribe|conditions|terms|confidentialite|privacy|majeur|major|adult|^oui\b|^yes\b|^ok$|got it|understood|j'ai compris|fermer et/i;
const POPUP_DANGEROUS_PATTERN = /supprimer|delete|effacer|remove|desinscrire|unsubscribe|close account|fermer (mon |le )?compte/i;
const POPUP_CLOSE_ICON_PATTERN = /(?:^|[\s_-])(close|dismiss)(?:$|[\s_-])/i;
const POPUP_CLOSE_GLYPH_PATTERN = /^[\s\u00d7\u2715\u2716]+$/;

function normalizePopupLabel(value) {
  return String(value || '')
    .replace(/[’‘]/g, "'")
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function popupCandidateLabel(candidate) {
  return normalizePopupLabel(candidate?.label || candidate?.text || '');
}

function classifyPopupCandidate(candidate) {
  const label = popupCandidateLabel(candidate);
  const metadata = normalizePopupLabel([candidate?.className, candidate?.id, candidate?.testId].filter(Boolean).join(' '));
  if (POPUP_DANGEROUS_PATTERN.test(label) || POPUP_DANGEROUS_PATTERN.test(metadata)) return 'ask';
  if (POPUP_SAFE_PATTERN.test(label)) return 'click';
  if (POPUP_ASK_PATTERN.test(label)) return 'ask';
  const closeGlyph = POPUP_CLOSE_GLYPH_PATTERN.test(label);
  if (closeGlyph || (!label && POPUP_CLOSE_ICON_PATTERN.test(metadata))) return 'click';
  return 'ask';
}

export function choosePopupCloseAction(candidates) {
  const entries = (Array.isArray(candidates) ? candidates : []).filter(Boolean);
  if (entries.length === 0) return { kind: 'none' };
  const classified = entries.map((candidate) => ({ candidate, classification: classifyPopupCandidate(candidate) }));
  const safe = classified.find((entry) => entry.classification === 'click');
  if (safe) return { kind: 'click', candidate: safe.candidate };
  const ambiguous = classified[0];
  return {
    kind: 'ask',
    candidate: ambiguous.candidate,
    reason: `L’action « ${popupCandidateLabel(ambiguous.candidate) || 'sans libellé'} » n’est pas une fermeture sûre : ton arbitrage est requis.`,
  };
}
