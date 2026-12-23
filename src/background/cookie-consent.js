// Détection et traitement des consentements et pop-ups dans la page courante.

import {
  chooseConsentAction,
  chooseConsentSaveAction,
  chooseConsentFinalizationAction,
  choosePopupCloseAction,
  getCookieToggleDecision,
} from '../shared/cookie-policy.js';

async function execute(tabId, func, args = [], frameId = null) {
  if (typeof chrome === 'undefined' || !chrome.scripting) return null;
  const target = { tabId };
  if (frameId !== null) target.frameIds = [frameId];
  try {
    const results = await chrome.scripting.executeScript({ target, func, args });
    return results?.[0]?.result ?? null;
  } catch {
    return null;
  }
}

async function executeAllFrames(tabId, func) {
  if (typeof chrome === 'undefined' || !chrome.scripting) return [];
  try {
    return await chrome.scripting.executeScript({ target: { tabId }, allFrames: true, func }) || [];
  } catch {
    return [];
  }
}

export function collectPopupCandidates(doc = document) {
  const view = doc.defaultView || window;
  const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const styleFor = (el) => view.getComputedStyle(el);
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = styleFor(el);
    return rect.width > 0 && rect.height > 0
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.visibility !== 'collapse'
      && Number(style.opacity) !== 0
      && el.getAttribute('aria-hidden') !== 'true';
  };
  const selector = [
    '[role="dialog"]',
    '[role="alertdialog"]',
    'dialog[open]',
    '[class*="modal" i]',
    '[class*="popup" i]',
    '[id*="modal" i]',
    '[id*="popup" i]',
    '[data-testid*="modal" i]',
    '[data-testid*="popup" i]',
  ].join(', ');
  const candidates = [...doc.querySelectorAll(selector)].filter((el) => (
    el !== doc.body && el !== doc.documentElement && visible(el)
  ));
  const roots = candidates.filter((el) => {
    if (candidates.some((other) => other !== el && other.contains(el))) return false;
    const semantic = el.matches('[role="dialog"], [role="alertdialog"], dialog[open]');
    if (semantic) return true;
    const style = styleFor(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') return false;
    const rect = el.getBoundingClientRect();
    const viewportArea = Math.max(1, view.innerWidth * view.innerHeight);
    return rect.width >= 180 && rect.height >= 70
      && rect.width * rect.height >= viewportArea * 0.01;
  });

  let nextId = 1;
  for (const el of doc.querySelectorAll('[data-vibe-popup-id]')) {
    const match = /^vibe-popup-(\d+)$/.exec(el.getAttribute('data-vibe-popup-id') || '');
    if (match) nextId = Math.max(nextId, Number(match[1]) + 1);
  }

  return {
    roots: roots.slice(0, 20).map((root) => {
      const id = root.getAttribute('data-vibe-popup-id') || `vibe-popup-${nextId++}`;
      root.setAttribute('data-vibe-popup-id', id);
      const elements = [...root.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"], [role="link"]')]
        .filter(visible)
        .slice(0, 40);
      const popupCandidates = elements.map((el, index) => {
        const key = el.getAttribute('data-vibe-popup-key') || `${id}-action-${index + 1}`;
        el.setAttribute('data-vibe-popup-key', key);
        const text = clean(el.innerText || el.textContent || el.value || '');
        const label = clean(el.getAttribute('aria-label') || el.innerText || el.value || el.title || text);
        return {
          key,
          label,
          text,
          className: clean(el.getAttribute('class')),
          id: clean(el.id),
          testId: clean(el.getAttribute('data-testid') || el.getAttribute('data-test-id') || el.getAttribute('data-cy')),
        };
      });
      return { id, domId: clean(root.id), candidates: popupCandidates };
    }),
  };
}

export function findPopupTarget(rootId, key, doc = document) {
  const root = [...doc.querySelectorAll('[data-vibe-popup-id]')]
    .find((el) => el.getAttribute('data-vibe-popup-id') === String(rootId || ''));
  if (!root) return { found: false };
  const el = [...root.querySelectorAll('[data-vibe-popup-key]')]
    .find((candidate) => candidate.getAttribute('data-vibe-popup-key') === String(key || ''));
  if (!el) return { found: false };
  const rect = el.getBoundingClientRect();
  const style = (doc.defaultView || window).getComputedStyle(el);
  if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden' || style.display === 'none') {
    return { found: false };
  }
  el.scrollIntoView({ block: 'center' });
  const targetRect = el.getBoundingClientRect();
  return {
    found: true,
    x: targetRect.left + targetRect.width / 2,
    y: targetRect.top + targetRect.height / 2,
    rootId: String(rootId),
    key: String(key),
    label: String(el.getAttribute('aria-label') || el.innerText || el.value || '').trim().slice(0, 160),
  };
}

export function clickPopupDom(rootId, key, doc = document) {
  const root = [...doc.querySelectorAll('[data-vibe-popup-id]')]
    .find((el) => el.getAttribute('data-vibe-popup-id') === String(rootId || ''));
  if (!root) return { found: false };
  const el = [...root.querySelectorAll('[data-vibe-popup-key]')]
    .find((candidate) => candidate.getAttribute('data-vibe-popup-key') === String(key || ''));
  if (!el) return { found: false };
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return { found: false };
  const label = String(el.getAttribute('aria-label') || el.innerText || el.value || '').trim().slice(0, 160);
  el.click();
  return { found: true, rootId: String(rootId), key: String(key), label };
}

export async function clickPopupDomInFrame(tabId, frameId, rootId, key) {
  const result = await execute(tabId, clickPopupDom, [rootId, key], frameId);
  return result || { found: false };
}

function collectConsentCandidates() {
  const rootSelector = '#onetrust-consent-sdk, #didomi-popup, .qc-cmp2-container, [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i]';
  const textOf = (el) => {
    if (!el) return '';
    return [el.innerText, el.value, el.getAttribute('aria-label'), el.title]
      .filter(Boolean).join(' ').trim().replace(/\s+/g, ' ').slice(0, 160);
  };
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const rootFor = (el) => {
    const explicit = el.closest(rootSelector);
    if (explicit) return explicit;
    let node = el.parentElement;
    for (let depth = 0; node && depth < 5; depth += 1, node = node.parentElement) {
      const text = (node.innerText || '').toLowerCase();
      if ((text.includes('cookie') || text.includes('consent') || text.includes('traceur')) && text.length < 12000) {
        return node;
      }
    }
    return null;
  };

  const labels = [];
  const toggles = [];
  const buttons = document.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]');
  for (const el of buttons) {
    if (!visible(el)) continue;
    const root = rootFor(el);
    if (!root) continue;
    root.setAttribute('data-vibe-consent', 'true');
    const label = textOf(el);
    if (label && !labels.includes(label)) labels.push(label);
  }
  const inputs = document.querySelectorAll('input[type="checkbox"], [role="switch"]');
  for (const el of inputs) {
    if (!visible(el)) continue;
    const root = rootFor(el);
    if (!root) continue;
    root.setAttribute('data-vibe-consent', 'true');
    const label = textOf(el) || textOf(el.closest('label')) || el.name || el.id;
    const checked = el.type === 'checkbox' ? el.checked : el.getAttribute('aria-checked') === 'true';
    toggles.push({ label: String(label || '').trim().slice(0, 160), checked });
  }
  return { labels: labels.slice(0, 60), toggles: toggles.slice(0, 40) };
}

function findConsentTarget(label) {
  const textOf = (el) => {
    if (!el) return '';
    return [el.innerText, el.value, el.getAttribute('aria-label'), el.title]
      .filter(Boolean).join(' ').trim().replace(/\s+/g, ' ').slice(0, 160);
  };
  const needle = String(label || '').trim().toLowerCase();
  const candidates = document.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]');
  for (const el of candidates) {
    if (!el.closest('[data-vibe-consent="true"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const text = textOf(el);
    if (text.toLowerCase() !== needle) continue;
    el.scrollIntoView({ block: 'center' });
    const targetRect = el.getBoundingClientRect();
    return {
      found: true,
      x: targetRect.left + targetRect.width / 2,
      y: targetRect.top + targetRect.height / 2,
      label: text,
    };
  }
  return { found: false };
}

function clickConsentDom(label) {
  const textOf = (el) => {
    if (!el) return '';
    return [el.innerText, el.value, el.getAttribute('aria-label'), el.title]
      .filter(Boolean).join(' ').trim().replace(/\s+/g, ' ').slice(0, 160);
  };
  const needle = String(label || '').trim().toLowerCase();
  const candidates = document.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]');
  for (const el of candidates) {
    if (!el.closest('[data-vibe-consent="true"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const text = textOf(el);
    if (text.toLowerCase() !== needle) continue;
    el.click();
    return { found: true, label: text };
  }
  return { found: false };
}

function setConsentToggle(toggle) {
  const textOf = (el) => {
    if (!el) return '';
    return [el.innerText, el.value, el.getAttribute('aria-label'), el.title]
      .filter(Boolean).join(' ').trim().replace(/\s+/g, ' ').slice(0, 160);
  };
  const needle = String(toggle.label || '').trim().toLowerCase();
  const inputs = document.querySelectorAll('input[type="checkbox"], [role="switch"]');
  for (const el of inputs) {
    if (!el.closest('[data-vibe-consent="true"]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const label = textOf(el) || textOf(el.closest('label')) || el.name || el.id;
    if (String(label).trim().toLowerCase() !== needle) continue;
    const checked = el.type === 'checkbox' ? el.checked : el.getAttribute('aria-checked') === 'true';
    if (checked !== toggle.checked) el.click();
    const nextChecked = el.type === 'checkbox' ? el.checked : el.getAttribute('aria-checked') === 'true';
    return { found: true, label: toggle.label, checked: nextChecked };
  }
  return { found: false };
}

export async function clickConsentDomInFrame(tabId, frameId, label) {
  const result = await execute(tabId, clickConsentDom, [label], frameId);
  return result || { found: false };
}

async function readCandidates(tabId) {
  const frames = await executeAllFrames(tabId, collectConsentCandidates);
  const labels = [];
  const toggles = [];
  const labelFrames = new Map();
  for (const frame of frames) {
    const frameId = frame.frameId ?? 0;
    const result = frame.result || {};
    for (const label of Array.isArray(result.labels) ? result.labels : []) {
      if (labelFrames.has(label)) continue;
      labelFrames.set(label, frameId);
      labels.push(label);
    }
    for (const toggle of Array.isArray(result.toggles) ? result.toggles : []) {
      toggles.push({ ...toggle, frameId });
    }
  }
  return { labels, toggles, labelFrames };
}

function consentSignature(candidates) {
  return JSON.stringify([candidates.labels, candidates.toggles]);
}

async function readSettingsWhenReady(tabId, initial) {
  let current = await readCandidates(tabId);
  for (let attempt = 0; attempt < 4 && consentSignature(current) === consentSignature(initial); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    current = await readCandidates(tabId);
  }
  return current;
}

async function clickLabel(tabId, label, action, onClick, frameId = 0) {
  if (typeof onClick !== 'function') {
    return { kind: 'error', error: `Aucun gestionnaire de clic pour « ${label} ».` };
  }
  const target = await execute(tabId, findConsentTarget, [label], frameId);
  if (!target?.found) {
    return { kind: 'error', error: `Bouton de consentement introuvable : « ${label} ».` };
  }
  await onClick({ ...target, action, frameId });
  return { kind: action, action, label: target.label || label };
}

async function askApproval(decision, tabId, onClick, requestApproval, frameId = 0) {
  if (typeof requestApproval !== 'function') {
    return { ...decision, requiresApproval: true };
  }
  const response = await requestApproval(decision);
  if (!response?.approved) {
    return {
      kind: 'denied',
      action: 'ask',
      label: decision.label,
      reason: decision.reason,
      requiresApproval: true,
    };
  }
  const clicked = await clickLabel(tabId, decision.label, 'accept-all', onClick, frameId);
  return clicked.kind === 'error' ? clicked : { ...clicked, kind: 'accepted-all-approved' };
}

async function selectCookieConsentAction(tabId, { onClick, onToggle, requestApproval } = {}) {
  const initial = await readCandidates(tabId);
  if (initial.labels.length === 0 && initial.toggles.length === 0) return { kind: 'none' };

  const decision = chooseConsentAction(initial.labels);
  if (decision.kind === 'click') {
    return clickLabel(tabId, decision.label, decision.action, onClick, initial.labelFrames.get(decision.label) ?? 0);
  }
  if (decision.kind === 'ask') {
    return askApproval(decision, tabId, onClick, requestApproval, initial.labelFrames.get(decision.label) ?? 0);
  }
  if (decision.kind === 'none') {
    const ambiguous = {
      kind: 'ask',
      action: 'ask',
      label: initial.labels[0] || '',
      reason: 'La bannière de cookies ne propose pas de choix sûr reconnu. Ton arbitrage est requis avant de lire la page.',
    };
    return askApproval(
      ambiguous,
      tabId,
      onClick,
      requestApproval,
      initial.labelFrames.get(ambiguous.label) ?? 0,
    );
  }
  if (decision.kind !== 'settings') return { kind: 'none' };

  const opened = await clickLabel(
    tabId,
    decision.label,
    'settings',
    onClick,
    initial.labelFrames.get(decision.label) ?? 0,
  );
  if (opened.kind === 'error') return opened;

  const settings = await readSettingsWhenReady(tabId, initial);
  const toggles = settings.toggles.length > 0 ? settings.toggles : initial.toggles;
  for (const toggle of toggles) {
    if (getCookieToggleDecision(toggle) !== 'disable') continue;
    const changed = await execute(tabId, setConsentToggle, [{ ...toggle, checked: false }], toggle.frameId ?? 0);
    if (!changed?.found) {
      return { kind: 'error', error: `Option de consentement introuvable : « ${toggle.label} ».` };
    }
    await onToggle?.(toggle);
  }

  const save = chooseConsentSaveAction(settings.labels);
  if (save.kind === 'click') {
    const saved = await clickLabel(tabId, save.label, 'save', onClick, settings.labelFrames.get(save.label) ?? 0);
    return saved.kind === 'error' ? saved : { kind: 'essential', action: 'essential', label: saved.label };
  }
  if (save.kind === 'ask') {
    return askApproval(save, tabId, onClick, requestApproval, settings.labelFrames.get(save.label) ?? 0);
  }
  return {
    kind: 'ask',
    action: 'ask',
    label: '',
    reason: 'Les paramètres de cookies sont ouverts, mais aucun bouton sûr permet d’enregistrer les choix.',
    requiresApproval: true,
  };
}

async function finalizeCookieConsent(tabId, outcome, onClick) {
  if (!['reject', 'essential', 'accepted-all-approved'].includes(outcome.kind)) return outcome;

  const attempted = new Set();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const current = await readCandidates(tabId);
    if (current.labels.length === 0 && current.toggles.length === 0) {
      return { ...outcome, closed: true };
    }

    const remainingLabels = current.labels.filter((label) => {
      const frameId = current.labelFrames.get(label) ?? 0;
      return !attempted.has(`${frameId}:${label}`);
    });
    const action = chooseConsentFinalizationAction(remainingLabels);
    const frameId = current.labelFrames.get(action.label) ?? 0;
    const key = `${frameId}:${action.label}`;
    if (action.kind === 'click' && !attempted.has(key)) {
      const clicked = await clickLabel(tabId, action.label, action.action, onClick, frameId);
      if (clicked.kind === 'error') return clicked;
      attempted.add(key);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return {
    kind: 'ask',
    action: 'ask',
    label: '',
    reason: 'Le choix de cookies a été appliqué, mais la bannière reste visible. Ferme-la manuellement puis réessaie.',
    requiresApproval: true,
  };
}

export async function handleCookieConsent(tabId, options = {}) {
  const outcome = await selectCookieConsentAction(tabId, options);
  return finalizeCookieConsent(tabId, outcome, options.onClick);
}

async function readPopupRoots(tabId) {
  const frames = await executeAllFrames(tabId, collectPopupCandidates);
  const roots = [];
  for (const frame of frames) {
    const frameId = frame.frameId ?? 0;
    for (const root of Array.isArray(frame.result?.roots) ? frame.result.roots : []) {
      roots.push({ ...root, frameId });
    }
  }
  return roots;
}

async function clickPopupCandidate(tabId, root, candidate, onClick, action) {
  if (typeof onClick !== 'function') {
    return { kind: 'error', error: `Aucun gestionnaire de clic pour la pop-up « ${candidate.label || candidate.key} ».` };
  }
  const target = await execute(tabId, findPopupTarget, [root.id, candidate.key], root.frameId);
  if (!target?.found) {
    return { kind: 'error', error: `Action de pop-up introuvable : « ${candidate.label || candidate.key} ».` };
  }
  await onClick({
    ...target,
    domain: 'popup',
    action,
    rootId: root.id,
    key: candidate.key,
    frameId: root.frameId,
    label: target.label || candidate.label || candidate.key,
  });
  return { kind: action, action };
}

export async function handlePagePopups(tabId, { onClick, requestApproval } = {}) {
  const attempted = new Set();
  let lastAction = 'none';

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const roots = await readPopupRoots(tabId);
    if (roots.length === 0) return { kind: lastAction, closed: true };

    for (const root of roots) {
      const candidates = Array.isArray(root.candidates) ? root.candidates : [];
      const decision = choosePopupCloseAction(candidates);
      if (decision.kind === 'none') {
        return {
          kind: 'ask',
          action: 'ask',
          label: 'Pop-up sans action reconnue',
          reason: 'Une pop-up reste visible sans bouton de fermeture reconnu. Ferme-la manuellement puis réessaie.',
          requiresApproval: true,
          closed: false,
        };
      }

      const candidate = decision.candidate;
      const attemptKey = `${root.frameId}:${root.id}:${candidate.key}`;
      if (attempted.has(attemptKey)) continue;

      if (decision.kind === 'click') {
        const result = await clickPopupCandidate(tabId, root, candidate, onClick, 'popup-close');
        if (result.kind === 'error') return result;
        attempted.add(attemptKey);
        lastAction = 'click';
        break;
      }

      attempted.add(attemptKey);
      const request = {
        kind: 'popup',
        action: 'ask',
        label: candidate.label || candidate.text || candidate.key,
        reason: decision.reason,
        rootId: root.id,
        key: candidate.key,
        frameId: root.frameId,
        requiresApproval: true,
      };
      if (typeof requestApproval !== 'function') return { ...request, closed: false };
      const response = await requestApproval(request);
      if (!response?.approved) return { ...request, kind: 'denied', closed: false };
      const result = await clickPopupCandidate(tabId, root, candidate, onClick, 'popup-approved');
      if (result.kind === 'error') return result;
      lastAction = 'approved';
      break;
    }

    if (attempt < 7) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  return {
    kind: 'ask',
    action: 'ask',
    label: 'Pop-up persistante',
    reason: 'La pop-up reste visible après les fermetures sûres tentées. Ferme-la manuellement puis réessaie.',
    requiresApproval: true,
    closed: false,
  };
}
