/**
 * Accès aux sites : navigation ordinaire autorisée par défaut, autorisation
 * utilisateur par hostname exact, priorités admin et screening de contenu.
 *
 * Les règles « once » utilisent chrome.storage.session ; les règles « always »
 * utilisent chrome.storage.local. Les fonctions pures restent testables sous Node.
 */

import { parseHttpUrl } from './navigation.js';
import { SENSITIVE_SITES, SensitiveCategories } from './sensitive-sites.js';
import { getAdminPolicies, isUrlAllowedByPolicies } from './admin-policies.js';

const LOCAL_KEY = 'sitePermissions';
const SESSION_KEY = 'siteSessionPermissions';
const DECISIONS = new Set(['allow', 'ask', 'block']);

export function normalizeHostname(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  try {
    const parsed = new URL(input.includes('://') ? input : `https://${input}`);
    let hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (hostname.startsWith('www.')) hostname = hostname.slice(4);
    if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(hostname)) return null;
    return hostname;
  } catch {
    return null;
  }
}

function hostnameMatchesPattern(hostname, pattern) {
  const normalizedPattern = pattern.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!normalizedPattern) return false;
  if (!normalizedPattern.includes('.')) return hostname.split('.').includes(normalizedPattern);
  return hostname === normalizedPattern
    || hostname.startsWith(`${normalizedPattern}.`)
    || hostname.endsWith(`.${normalizedPattern}`)
    || hostname.includes(`.${normalizedPattern}.`);
}

export function getDefaultSiteRule(url) {
  const parsed = parseHttpUrl(url);
  if (!parsed) {
    return { state: 'blocked', source: 'default', reason: 'URL invalide ou schéma non web.', hostname: null };
  }
  const hostname = normalizeHostname(parsed.hostname);
  if (!hostname) {
    return { state: 'blocked', source: 'default', reason: 'Hostname invalide.', hostname: null };
  }

  let pathname = '';
  try { pathname = new URL(parsed.url).pathname.toLowerCase(); } catch { /* URL déjà validée */ }
  if (/\/(wp-admin|wp-login|admin|login|cpanel)(\/|\.php|$)/.test(pathname)) {
    return {
      state: 'ask', source: 'default', hostname, category: SensitiveCategories.ADMIN,
      pattern: 'admin-path', reason: 'Page d’administration ou de connexion : autorisation requise.',
    };
  }

  const site = SENSITIVE_SITES.find((candidate) => hostnameMatchesPattern(hostname, candidate.pattern));
  if (site) {
    return {
      state: 'ask', source: 'default', hostname, category: site.category, pattern: site.pattern,
      reason: `Le site appartient à la catégorie « ${site.category} » : autorisation requise.`,
    };
  }

  return { state: 'allow', source: 'default', hostname, reason: '' };
}

function findUserRule(rules, hostname) {
  return (rules || []).find((rule) => normalizeHostname(rule.hostname) === hostname) || null;
}

function fromUserRule(rule, hostname) {
  const state = rule.decision === 'allow' ? 'allow' : rule.decision === 'block' ? 'blocked' : 'ask';
  return {
    state,
    source: 'user',
    hostname,
    scope: rule.scope || 'always',
    reason: state === 'allow' ? '' : state === 'blocked' ? 'Site bloqué par ton choix.' : 'Autorisation utilisateur requise.',
  };
}

export function evaluateSiteAccess(url, { rules = [], adminPolicies = null, threat = null } = {}) {
  const parsed = parseHttpUrl(url);
  if (!parsed) {
    return { state: 'blocked', source: 'default', reason: 'URL invalide ou schéma non web.', hostname: null };
  }
  const hostname = normalizeHostname(parsed.hostname);
  if (!hostname) return { state: 'blocked', source: 'default', reason: 'Hostname invalide.', hostname: null };

  if (adminPolicies && !isUrlAllowedByPolicies(parsed.url, adminPolicies)) {
    return { state: 'blocked', source: 'admin', hostname, reason: 'Site bloqué par la stratégie administrateur.' };
  }

  // Un nouveau contenu menaçant redemande une autorisation même si le site était
  // précédemment autorisé : une ancienne permission ne valide pas un nouveau contenu.
  if (threat) {
    return {
      state: 'ask', source: 'content', hostname,
      reason: threat.reason || 'Contenu potentiellement malveillant détecté.',
    };
  }

  const userRule = findUserRule(rules, hostname);
  if (userRule) return fromUserRule(userRule, hostname);
  return getDefaultSiteRule(parsed.url);
}

async function readRules(area, key) {
  if (typeof chrome === 'undefined' || !chrome.storage?.[area]) return {};
  const result = await chrome.storage[area].get(key);
  return result?.[key] && typeof result[key] === 'object' ? result[key] : {};
}

async function writeRules(area, key, rules) {
  if (typeof chrome === 'undefined' || !chrome.storage?.[area]) return;
  await chrome.storage[area].set({ [key]: rules });
}

export async function listSitePermissions() {
  const local = await readRules('local', LOCAL_KEY);
  const session = await readRules('session', SESSION_KEY);
  return Object.values({ ...local, ...session });
}

export async function setSitePermission(hostname, decision, scope = 'always') {
  const normalized = normalizeHostname(hostname);
  if (!normalized) throw new Error(`Hostname invalide : ${hostname}`);
  if (!DECISIONS.has(decision)) throw new Error(`Décision invalide : ${decision}`);
  if (scope !== 'once' && scope !== 'always') throw new Error(`Portée invalide : ${scope}`);

  const rule = { hostname: normalized, decision, scope, updatedAt: Date.now() };
  if (scope === 'once') {
    const rules = await readRules('session', SESSION_KEY);
    rules[normalized] = rule;
    await writeRules('session', SESSION_KEY, rules);
  } else {
    const rules = await readRules('local', LOCAL_KEY);
    rules[normalized] = rule;
    await writeRules('local', LOCAL_KEY, rules);
    const sessionRules = await readRules('session', SESSION_KEY);
    delete sessionRules[normalized];
    await writeRules('session', SESSION_KEY, sessionRules);
  }
  return rule;
}

export async function removeSitePermission(hostname) {
  const normalized = normalizeHostname(hostname);
  if (!normalized) throw new Error(`Hostname invalide : ${hostname}`);
  for (const [area, key] of [['local', LOCAL_KEY], ['session', SESSION_KEY]]) {
    const rules = await readRules(area, key);
    delete rules[normalized];
    await writeRules(area, key, rules);
  }
}

export async function clearSitePermissions() {
  if (typeof chrome === 'undefined' || !chrome.storage) return;
  if (chrome.storage.local) await chrome.storage.local.remove(LOCAL_KEY);
  if (chrome.storage.session) await chrome.storage.session.remove(SESSION_KEY);
}

export async function getSiteAccessDecision(url, { threat = null } = {}) {
  const [rules, adminPolicies] = await Promise.all([listSitePermissions(), getAdminPolicies()]);
  return evaluateSiteAccess(url, { rules, adminPolicies, threat });
}
