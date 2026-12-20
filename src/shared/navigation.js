/** Helpers de navigation et de recherche web, sans dépendance à Chrome. */

export function parseHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return { url: parsed.href, hostname: parsed.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

const SEARCH_ENGINES = {
  bing: (query) => `https://www.bing.com/search?q=${query}`,
  google: (query) => `https://www.google.com/search?q=${query}`,
  duckduckgo: (query) => `https://duckduckgo.com/?q=${query}`,
};

export function buildSearchUrl(query, engine = 'bing') {
  const normalizedEngine = String(engine || 'bing').toLowerCase();
  const build = SEARCH_ENGINES[normalizedEngine];
  if (!build) throw new Error(`Moteur de recherche inconnu : ${normalizedEngine}`);
  const normalizedQuery = String(query || '').trim();
  if (!normalizedQuery) throw new Error('La recherche ne peut pas être vide');
  if (normalizedQuery.length > 500) throw new Error('La recherche est limitée à 500 caractères');
  const encodedQuery = new URLSearchParams({ q: normalizedQuery }).toString().replace(/^q=/, '');
  return build(encodedQuery);
}
