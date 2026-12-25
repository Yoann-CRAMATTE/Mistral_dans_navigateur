/**
 * Vérification de la connexion à l'API Mistral.
 *
 * La clé API reste le seul moyen d'authentification offert aux applications
 * tierces par Mistral (décembre 2026) : il n'existe pas d'OAuth public pour
 * « se connecter avec son compte Mistral ». Une feature request upstream suit
 * le sujet (mistralai/mistral-vibe#1806) — voir README/Cahier des charges,
 * section « Veille OAuth ».
 */

const MISTRAL_API_URL = 'https://api.mistral.ai/v1';

/**
 * Vérifie une clé API auprès de Mistral.
 * @returns {Promise<{status: 'missing'|'ok'|'invalid'|'error', count?: number, models?: string[], httpStatus?: number, error?: string}>}
 */
export async function checkConnection(apiKey, fetchImpl = globalThis.fetch) {
  if (!apiKey) return { status: 'missing' };
  try {
    const response = await fetchImpl(`${MISTRAL_API_URL}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });
    if (!response.ok) return { status: 'invalid', httpStatus: response.status };
    const data = await response.json().catch(() => ({}));
    const models = Array.isArray(data?.data)
      ? data.data.map((model) => model?.id).filter(Boolean)
      : [];
    return { status: 'ok', count: models.length, models };
  } catch (error) {
    return { status: 'error', error: error?.message || String(error) };
  }
}

/** Masque une clé API pour l'affichage : seuls les 4 derniers caractères restent visibles. */
export function maskApiKey(apiKey) {
  if (!apiKey) return '';
  return `•••• ${String(apiKey).slice(-4)}`;
}
