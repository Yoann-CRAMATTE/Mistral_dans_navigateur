/**
 * Vibe Browser - Catégories de sites nécessitant une autorisation (F4, S2, S4, S5)
 * La politique site-access les fait passer en « ask » ; les sites ordinaires,
 * dont GitHub, Amazon et Bing, sont autorisés par défaut.
 */

// ============================================
// Catégories de sites sensibles
// ============================================

export const SensitiveCategories = {
  BANKS: 'Banques',
  EMAILS: 'Webmails',
  PAYMENTS: 'Paiements',
  CODE_HOSTING: 'Hébergeurs de code',
  GOVERNMENT: 'Sites gouvernementaux',
  HEALTH: 'Santé',
  SOCIAL: 'Réseaux sociaux',
  ADMIN: 'Panels d\'administration',
  PASSWORD_MANAGERS: 'Password Managers',
  SECURITY: 'Security',
  HOSTING: 'Hosting'
};

// ============================================
// Liste complète des sites sensibles
// ============================================

export const SENSITIVE_SITES = [
  // === Banques (France) ===
  { pattern: 'bnpparibas', category: SensitiveCategories.BANKS },
  { pattern: 'societegenerale', category: SensitiveCategories.BANKS },
  { pattern: 'credit-agricole', category: SensitiveCategories.BANKS },
  { pattern: 'lcl', category: SensitiveCategories.BANKS },
  { pattern: 'bforbank', category: SensitiveCategories.BANKS },
  { pattern: 'hellobank', category: SensitiveCategories.BANKS },
  { pattern: 'fortuneo', category: SensitiveCategories.BANKS },
  { pattern: 'boursorama', category: SensitiveCategories.BANKS },
  { pattern: 'monabanq', category: SensitiveCategories.BANKS },
  { pattern: 'ca-cib', category: SensitiveCategories.BANKS },
  { pattern: 'creditmutuel', category: SensitiveCategories.BANKS },
  { pattern: 'cic', category: SensitiveCategories.BANKS },
  { pattern: 'hsbc', category: SensitiveCategories.BANKS },
  { pattern: 'barclays', category: SensitiveCategories.BANKS },
  { pattern: 'ing', category: SensitiveCategories.BANKS },
  { pattern: 'revolut', category: SensitiveCategories.BANKS },
  { pattern: 'n26', category: SensitiveCategories.BANKS },
  
  // === Banques internationales ===
  { pattern: 'paypal', category: SensitiveCategories.BANKS },
  { pattern: 'chase', category: SensitiveCategories.BANKS },
  { pattern: 'bankofamerica', category: SensitiveCategories.BANKS },
  { pattern: 'wellsfargo', category: SensitiveCategories.BANKS },
  { pattern: 'citibank', category: SensitiveCategories.BANKS },
  { pattern: 'jpmorgan', category: SensitiveCategories.BANKS },
  { pattern: 'goldmansachs', category: SensitiveCategories.BANKS },
  { pattern: 'morganstanley', category: SensitiveCategories.BANKS },
  { pattern: 'usbank', category: SensitiveCategories.BANKS },
  { pattern: 'pnc', category: SensitiveCategories.BANKS },
  { pattern: 'santander', category: SensitiveCategories.BANKS },
  { pattern: 'bbva', category: SensitiveCategories.BANKS },
  { pattern: 'deutsche-bank', category: SensitiveCategories.BANKS },
  { pattern: 'commerzbank', category: SensitiveCategories.BANKS },
  { pattern: 'ubs', category: SensitiveCategories.BANKS },
  { pattern: 'credit-suisse', category: SensitiveCategories.BANKS },
  
  // === Webmails ===
  { pattern: 'gmail', category: SensitiveCategories.EMAILS },
  { pattern: 'googlemail', category: SensitiveCategories.EMAILS },
  { pattern: 'outlook', category: SensitiveCategories.EMAILS },
  { pattern: 'hotmail', category: SensitiveCategories.EMAILS },
  { pattern: 'live', category: SensitiveCategories.EMAILS, note: 'includes live.com, hotmail.com' },
  { pattern: 'msn', category: SensitiveCategories.EMAILS },
  { pattern: 'yahoo', category: SensitiveCategories.EMAILS },
  { pattern: 'ymail', category: SensitiveCategories.EMAILS },
  { pattern: 'protonmail', category: SensitiveCategories.EMAILS },
  { pattern: 'proton.me', category: SensitiveCategories.EMAILS },
  { pattern: 'icloud', category: SensitiveCategories.EMAILS },
  { pattern: 'me.com', category: SensitiveCategories.EMAILS },
  { pattern: 'mail.', category: SensitiveCategories.EMAILS, note: 'generic mail services' },
  { pattern: 'zoho', category: SensitiveCategories.EMAILS },
  { pattern: 'aol', category: SensitiveCategories.EMAILS },
  { pattern: 'fastmail', category: SensitiveCategories.EMAILS },
  { pattern: 'tutanota', category: SensitiveCategories.EMAILS },
  { pattern: 'gmx', category: SensitiveCategories.EMAILS },
  { pattern: 'web.de', category: SensitiveCategories.EMAILS },
  
  // === Paiements ===
  { pattern: 'stripe', category: SensitiveCategories.PAYMENTS },
  { pattern: 'squareup', category: SensitiveCategories.PAYMENTS },
  { pattern: 'square', category: SensitiveCategories.PAYMENTS },
  { pattern: 'adyen', category: SensitiveCategories.PAYMENTS },
  { pattern: 'worldpay', category: SensitiveCategories.PAYMENTS },
  { pattern: '2checkout', category: SensitiveCategories.PAYMENTS },
  { pattern: 'authorize.net', category: SensitiveCategories.PAYMENTS },
  { pattern: 'braintree', category: SensitiveCategories.PAYMENTS },
  { pattern: 'skrill', category: SensitiveCategories.PAYMENTS },
  { pattern: 'klarna', category: SensitiveCategories.PAYMENTS },
  { pattern: 'afterpay', category: SensitiveCategories.PAYMENTS },
  { pattern: 'payoneer', category: SensitiveCategories.PAYMENTS },
  
  // === Hébergeurs de code ===
  { pattern: 'gitlab', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'bitbucket', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'azure', category: SensitiveCategories.CODE_HOSTING, note: 'Microsoft Azure' },
  { pattern: 'aws', category: SensitiveCategories.CODE_HOSTING, note: 'Amazon Web Services' },
  { pattern: 'amazonaws', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'google.cloud', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'heroku', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'vercel', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'netlify', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'digitalocean', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'linode', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'vultr', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'githubusercontent', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'gitlab.io', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'sourceforge', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'codeberg', category: SensitiveCategories.CODE_HOSTING },
  { pattern: 'gitea', category: SensitiveCategories.CODE_HOSTING },
  
  // === Gouvernement Français ===
  { pattern: 'adp', category: SensitiveCategories.GOVERNMENT, note: 'Assurance Retraite' },
  { pattern: 'ameli', category: SensitiveCategories.GOVERNMENT, note: 'Assurance Maladie' },
  { pattern: 'impots.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'dgfip', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'service-public', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'pole-emploi', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'caf', category: SensitiveCategories.GOVERNMENT, note: 'Caisse d\'Allocations Familiales' },
  { pattern: 'msa', category: SensitiveCategories.GOVERNMENT, note: 'Mutualité Sociale Agricole' },
  { pattern: 'ars', category: SensitiveCategories.GOVERNMENT, note: 'Agence Régionale de Santé' },
  { pattern: 'sante.fr', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'interieur.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'education.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'ecologie.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'economie.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'justice.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'defense.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'diplomatie.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'legifrance', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'data.gouv', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'geoportail.gouv', category: SensitiveCategories.GOVERNMENT },
  
  // === Gouvernement International ===
  { pattern: 'gov.uk', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'government.dk', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'government.nl', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'usa.gov', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'gov.au', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'gc.ca', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'europa.eu', category: SensitiveCategories.GOVERNMENT, note: 'European Union' },
  { pattern: 'europarl', category: SensitiveCategories.GOVERNMENT },
  { pattern: 'consilium.europa', category: SensitiveCategories.GOVERNMENT },
  
  // === Santé ===
  { pattern: 'doctolib', category: SensitiveCategories.HEALTH },
  { pattern: 'mondocteur', category: SensitiveCategories.HEALTH },
  { pattern: 'qare', category: SensitiveCategories.HEALTH },
  { pattern: 'medecindirect', category: SensitiveCategories.HEALTH },
  { pattern: 'parlons-sante', category: SensitiveCategories.HEALTH },
  { pattern: 'healthvine', category: SensitiveCategories.HEALTH },
  { pattern: 'alodokter', category: SensitiveCategories.HEALTH },
  { pattern: 'kRYS', category: SensitiveCategories.HEALTH, note: 'Ameli health services' },
  
  // === Réseaux sociaux ===
  { pattern: 'facebook', category: SensitiveCategories.SOCIAL },
  { pattern: 'fb', category: SensitiveCategories.SOCIAL },
  { pattern: 'instagram', category: SensitiveCategories.SOCIAL },
  { pattern: 'twitter', category: SensitiveCategories.SOCIAL },
  { pattern: 'x.com', category: SensitiveCategories.SOCIAL },
  { pattern: 'linkedin', category: SensitiveCategories.SOCIAL },
  { pattern: 'tiktok', category: SensitiveCategories.SOCIAL },
  { pattern: 'snapchat', category: SensitiveCategories.SOCIAL },
  { pattern: 'pinterest', category: SensitiveCategories.SOCIAL },
  { pattern: 'reddit', category: SensitiveCategories.SOCIAL },
  { pattern: 'tumblr', category: SensitiveCategories.SOCIAL },
  { pattern: 'mastodon', category: SensitiveCategories.SOCIAL },
  { pattern: 'threads', category: SensitiveCategories.SOCIAL },
  { pattern: 'bluesky', category: SensitiveCategories.SOCIAL },
  { pattern: 'discord', category: SensitiveCategories.SOCIAL },
  { pattern: 'slack', category: SensitiveCategories.SOCIAL },
  { pattern: 'whatsapp', category: SensitiveCategories.SOCIAL },
  { pattern: 'telegram', category: SensitiveCategories.SOCIAL },
  { pattern: 'signal', category: SensitiveCategories.SOCIAL },
  
  // === Administration ===
  { pattern: 'admin', category: SensitiveCategories.ADMIN, note: 'common admin pattern' },
  { pattern: 'login', category: SensitiveCategories.ADMIN, note: 'login pages' },
  { pattern: 'wp-admin', category: SensitiveCategories.ADMIN },
  { pattern: 'wp-login', category: SensitiveCategories.ADMIN },
  { pattern: 'administration', category: SensitiveCategories.ADMIN },
  { pattern: 'dashboard', category: SensitiveCategories.ADMIN, note: 'could be admin dashboard' },
  { pattern: 'cpanel', category: SensitiveCategories.ADMIN },
  { pattern: 'plesk', category: SensitiveCategories.ADMIN },
  { pattern: 'directadmin', category: SensitiveCategories.ADMIN },
  { pattern: 'webmin', category: SensitiveCategories.ADMIN },
  
  // === Autres services sensibles ===
  { pattern: '1password', category: 'Password Managers' },
  { pattern: 'lastpass', category: 'Password Managers' },
  { pattern: 'bitwarden', category: 'Password Managers' },
  { pattern: 'keepass', category: 'Password Managers' },
  { pattern: 'dashlane', category: 'Password Managers' },
  { pattern: 'nordpass', category: 'Password Managers' },
  { pattern: 'kaspersky', category: 'Security' },
  { pattern: 'norton', category: 'Security' },
  { pattern: 'mcafee', category: 'Security' },
  { pattern: 'avast', category: 'Security' },
  { pattern: 'avg', category: 'Security' },
  { pattern: 'malwarebytes', category: 'Security' },
  { pattern: '1and1', category: 'Hosting' },
  { pattern: 'ovh', category: 'Hosting' },
  { pattern: 'ovhcloud', category: 'Hosting' },
  { pattern: 'scaleway', category: 'Hosting' },
  { pattern: 'gandi', category: 'Hosting' },
  { pattern: 'namecheap', category: 'Hosting' },
  { pattern: 'godaddy', category: 'Hosting' },
  { pattern: 'cloudflare', category: 'Hosting' },
  { pattern: 'fastly', category: 'Hosting' },
  { pattern: 'akamai', category: 'Hosting' },
];

// ============================================
// Fonctions utilitaires
// ============================================

/**
 * Vérifie si une URL correspond à un site sensible
 * @param {string} url - L'URL à vérifier
 * @returns {boolean} - true si l'URL est sensible
 */
export function isSensitiveUrl(url) {
  try {
    const parsed = new URL(url);
    // Seuls http et https sont traités ; les autres schémas (ftp:, mailto:…) sont bloqués
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    // Pages d'administration et de connexion, reconnues au chemin
    if (/\/(wp-admin|wp-login|admin|login|cpanel)(\/|\.php|$)/.test(parsed.pathname.toLowerCase())) return true;
    const hostname = parsed.hostname.toLowerCase();
    
    for (const site of SENSITIVE_SITES) {
      // Vérifier si le hostname contient le pattern
      if (hostname.includes(site.pattern)) {
        console.log(`Site sensible détecté: ${hostname} (catégorie: ${site.category})`);
        return true;
      }
    }
    
    // URL valide mais absente de la liste : pas sensible (les URL malformées restent bloquées ci-dessous)
    return false;
  } catch (e) {
    // URL invalide -> traitée comme sensible
    console.log(`URL invalide ou malformée: ${url}`);
    return true;
  }
}

/**
 * Récupère les sites sensibles d'une catégorie spécifique
 * @param {string} category - La catégorie à filtrer
 * @returns {Array} - Liste des sites de cette catégorie
 */
export function getSitesByCategory(category) {
  return SENSITIVE_SITES.filter(site => site.category === category);
}

/**
 * Récupère toutes les catégories
 * @returns {Array} - Liste des catégories
 */
export function getAllCategories() {
  return Object.values(SensitiveCategories);
}

/**
 * Récupère tous les patterns sous forme de tableau simple (pour la compatibilité avec le code existant)
 * @returns {Array} - Liste des patterns
 */
export function getAllPatterns() {
  return SENSITIVE_SITES.map(site => site.pattern);
}

/**
 * Vérifie si une URL est dans une catégorie spécifique
 * @param {string} url - L'URL à vérifier
 * @param {string} category - La catégorie à vérifier
 * @returns {boolean} - true si l'URL est dans cette catégorie
 */
export function isInCategory(url, category) {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    
    const categorySites = getSitesByCategory(category);
    
    for (const site of categorySites) {
      if (hostname.includes(site.pattern)) {
        return true;
      }
    }
    
    return false;
  } catch (e) {
    return false;
  }
}

// ============================================
// Export par défaut pour la compatibilité
// ============================================

export default SENSITIVE_SITES;
