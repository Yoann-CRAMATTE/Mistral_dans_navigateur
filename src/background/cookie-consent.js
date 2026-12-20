// Détection et traitement des bannières de consentement dans la page courante.

import {
  chooseConsentAction,
  chooseConsentSaveAction,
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

export async function handleCookieConsent(tabId, { onClick, onToggle, requestApproval } = {}) {
  const initial = await readCandidates(tabId);
  if (initial.labels.length === 0 && initial.toggles.length === 0) return { kind: 'none' };

  const decision = chooseConsentAction(initial.labels);
  if (decision.kind === 'click') {
    return clickLabel(tabId, decision.label, decision.action, onClick, initial.labelFrames.get(decision.label) ?? 0);
  }
  if (decision.kind === 'ask') {
    return askApproval(decision, tabId, onClick, requestApproval, initial.labelFrames.get(decision.label) ?? 0);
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
